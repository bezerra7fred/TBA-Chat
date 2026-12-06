import { createConsumer } from '@rails/actioncable';

const PRESENCE_INTERVAL = 20000;
const RECONNECT_BASE_DELAY = 2000;
const RECONNECT_MAX_DELAY = 60000;
const RECONNECT_LONG_DELAY = 30000;
const RECONNECT_JITTER = 0.25;
const MAX_BACKOFF_ATTEMPTS = 6;
// ActionCable pings every 3 s. Four missed pings mean the socket is half-open
// and will never deliver a `disconnected` event on its own. Keep this below the
// 15 s watchdog so the first visible tick can detect a socket dead since the
// previous tick.
const STALE_CONNECTION_MS = 12000;
// How long the banner stays quiet while a repair the user never saw runs.
const WATCHDOG_INTERVAL_MS = 15000;
// A forced repair closes and reopens the socket. Only the close caused by that
// repair is silent, and only inside this window: a real drop right after it is
// still reported.
const REPAIR_CLOSE_WINDOW_MS = 1500;
// If a visible socket was repaired and stayed down, stop hiding the outage.
const REPAIR_REPORT_MS = 4000;

const reopenConnection = connection => {
  // Do not close a socket that is already open or handshaking.
  if (connection.isActive?.()) return;
  if (typeof connection.reopen === 'function') {
    connection.reopen();
  } else {
    connection.open?.();
  }
};

class BaseActionCableConnector {
  static isDisconnected = false;

  // The connector that owns the app socket. The UI asks it for the real state
  // after the tab returns, because a socket can die while hidden without
  // delivering a `disconnected` event.
  static activeConnector = null;

  // Real socket state for the banner, not the last event it saw. Both the
  // connection and the subscription must look alive.
  static isConnected() {
    if (BaseActionCableConnector.isDisconnected) return false;
    const connector = BaseActionCableConnector.activeConnector;
    const connection = connector?.consumer?.connection;
    if (!connection || typeof connection.isOpen !== 'function') return true;
    if (!connection.isOpen()) return false;
    return Boolean(connector.subscription);
  }

  // A repair that started from our own stale check, or a drop that happened
  // while the tab was hidden, must not paint any banner.
  static isSilentRepairInFlight() {
    return Boolean(BaseActionCableConnector.activeConnector?.silentRepair);
  }

  constructor(
    app,
    pubsubToken,
    websocketHost = '',
    presenceInterval = PRESENCE_INTERVAL,
    consumerFactory = createConsumer
  ) {
    const websocketURL = websocketHost ? `${websocketHost}/cable` : undefined;

    this.consumer = consumerFactory(websocketURL);
    BaseActionCableConnector.activeConnector = this;
    this.subscription = this.consumer.subscriptions.create(
      {
        channel: 'RoomChannel',
        pubsub_token: pubsubToken,
        account_id: app.$store.getters.getCurrentAccountId,
        user_id: app.$store.getters.getCurrentUserID,
      },
      {
        updatePresence() {
          this.perform('update_presence');
        },
        received: this.onReceived,
        connected: this.handleConnected,
        disconnected: this.handleDisconnected,
      }
    );
    this.app = app;
    this.events = {};
    this.trackConnectionActivity();
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.reconnectBlocked = false;
    this.presenceTimer = null;
    this.connectionWatchdog = null;
    this.hiddenAt = null;
    this.lastConnectedAt = null;
    this.repairReportTimer = null;
    // Real proof of life: any frame or ping the socket delivered. A fallback
    // that ages on its own (monitor start or last connect) cannot prove a dead
    // socket and used to force a repair on every return to the tab.
    this.lastActivityAt = null;
    this.silentRepair = false;
    this.suppressDisconnectUntil = 0;
    // A reconnect is silent unless the user actually watched the drop.
    this.disconnectWasVisible = false;
    this.isAValidEvent = () => true;

    window.addEventListener('online', this.handleOnline);
    window.addEventListener('pageshow', this.handlePageShow);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('freeze', this.handlePageFreeze);
    document.addEventListener('resume', this.handlePageResume);

    this.triggerPresenceInterval = () => {
      this.presenceTimer = setTimeout(() => {
        this.subscription.updatePresence();
        this.triggerPresenceInterval();
      }, presenceInterval);
    };
    this.triggerPresenceInterval();

    // A socket can die silently while the tab is visible too (a proxy can keep
    // the WebSocket open after the server is gone). Only an open-but-silent
    // socket needs this forced repair; a closed socket already follows the
    // reconnect backoff, and healthy sockets keep receiving pings.
    this.connectionWatchdog = setInterval(() => {
      if (this.reconnectBlocked) return;
      if (this.consumer.connection.isOpen() && this.isConnectionStale()) {
        this.forceReconnect();
      }
    }, WATCHDOG_INTERVAL_MS);
  }

  // The cable is back. Reset the backoff and let the app catch up once.
  handleConnected = () => {
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.suppressDisconnectUntil = 0;
    this.lastConnectedAt = Date.now();
    this.lastActivityAt = Date.now();
    this.silentRepair = false;
    this.clearRepairReport();
    // The user only saw the outage if we announced the drop to the UI.
    const wasSilent = !this.disconnectWasVisible;
    this.disconnectWasVisible = false;
    if (this.reconnectBlocked) return;
    const wasDisconnected = BaseActionCableConnector.isDisconnected;
    BaseActionCableConnector.isDisconnected = false;
    // A resume after a hidden tab reconnects on purpose, and a drop the user
    // did not see reconnects silently: the catch-up still runs. Only a drop
    // while the window was visible keeps the banner.
    if (wasDisconnected) this.onReconnect(wasSilent);
  };

  handleDisconnected = () => {
    BaseActionCableConnector.isDisconnected = true;
    // Our own repair, or a drop the browser only reported after the window was
    // hidden/restored, must not paint the offline banner. The first such
    // notification is silenced; if the socket stays down, the next one is a
    // real failure the user can see and gets the banner.
    const silent = document.hidden || Date.now() < this.suppressDisconnectUntil;
    this.suppressDisconnectUntil = 0;
    this.silentRepair = silent;
    this.disconnectWasVisible = !silent;
    if (!silent) {
      this.clearRepairReport();
      this.onDisconnected();
    }
    this.scheduleReconnect();
  };

  scheduleReconnect = () => {
    if (this.reconnectBlocked || this.reconnectTimer) return;

    const attempt = this.reconnectAttempts;
    this.reconnectAttempts += 1;

    const exponential = Math.min(
      RECONNECT_BASE_DELAY * 2 ** attempt,
      RECONNECT_MAX_DELAY
    );
    // After the fast attempts, keep a slow heartbeat instead of hammering.
    const baseDelay =
      attempt >= MAX_BACKOFF_ATTEMPTS ? RECONNECT_LONG_DELAY : exponential;
    const jitter = Math.round(baseDelay * RECONNECT_JITTER * Math.random());

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.retryConnection();
    }, baseDelay + jitter);
  };

  retryConnection = () => {
    if (this.reconnectBlocked) return;
    const { connection } = this.consumer;
    if (connection.isOpen()) {
      this.handleConnected();
      return;
    }

    reopenConnection(connection);
    this.scheduleReconnect();
  };

  // Tab visible or network back: skip the remaining backoff and try once now.
  reconnectNow = () => {
    if (this.reconnectBlocked) return;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    if (this.isConnectionStale()) {
      this.forceReconnect();
      return;
    }
    const { connection } = this.consumer;
    if (!connection.isOpen()) {
      // Our own reopen closes the socket: that drop is ours, not the user's.
      this.suppressDisconnectUntil = Date.now() + REPAIR_CLOSE_WINDOW_MS;
      this.silentRepair = true;
      this.scheduleRepairReport();
      reopenConnection(connection);
    }
  };

  // A stale socket reports readyState=open but receives nothing. Only a full
  // reopen (close + open) repairs it; calling open() would be a no-op.
  isConnectionStale = () => {
    const { connection } = this.consumer;
    if (!connection.isOpen()) return true;

    // Only a real received frame or server ping proves the socket is alive.
    const monitor = connection.monitor;
    const lastActivity = Math.max(
      this.lastActivityAt || 0,
      monitor?.pingedAt || 0
    );
    if (!lastActivity) return false;
    return Date.now() - lastActivity > STALE_CONNECTION_MS;
  };

  // Keep a real activity stamp: every frame the subscription receives and
  // every ping the server sends counts, so a healthy socket never looks dead
  // after a long idle or a tab switch.
  trackConnectionActivity = () => {
    const { connection } = this.consumer || {};
    const monitor = connection?.monitor;
    if (!monitor || monitor.tbaActivityTracked) return;

    const recordPing = monitor.recordPing?.bind(monitor);
    if (recordPing) {
      monitor.recordPing = () => {
        this.lastActivityAt = Date.now();
        recordPing();
      };
    }
    monitor.tbaActivityTracked = true;
  };

  // Returning to the tab must not tear down a socket that is open and still
  // receiving frames; only a closed or truly silent socket is repaired.
  repairIfNeeded = () => {
    if (this.reconnectBlocked) return;
    const { connection } = this.consumer;
    if (!connection.isOpen()) {
      this.reconnectNow();
      return;
    }
    if (this.isConnectionStale()) this.forceReconnect();
  };

  forceReconnect = () => {
    if (this.reconnectBlocked) return;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    const { connection } = this.consumer;
    // Hide the disconnect this repair causes, even when the browser already
    // killed a socket that still reports closed: the user did not see the drop.
    // If the reopen fails for good, the next disconnect reports it normally.
    this.suppressDisconnectUntil = Date.now() + REPAIR_CLOSE_WINDOW_MS;
    this.silentRepair = true;
    this.scheduleRepairReport();
    if (typeof connection.reopen === 'function') {
      connection.reopen();
    } else {
      reopenConnection(connection);
    }
  };

  // A repair on a visible tab cannot stay silent forever: if the socket is
  // still down after the report window, tell the banner about a real outage.
  scheduleRepairReport = () => {
    this.clearRepairReport();
    if (document.hidden) return;

    this.repairReportTimer = setTimeout(() => {
      this.repairReportTimer = null;
      if (this.reconnectBlocked || this.consumer.connection.isOpen()) return;

      this.silentRepair = false;
      this.disconnectWasVisible = true;
      BaseActionCableConnector.isDisconnected = true;
      this.onDisconnected();
    }, REPAIR_REPORT_MS);
  };

  clearRepairReport = () => {
    if (this.repairReportTimer) {
      clearTimeout(this.repairReportTimer);
      this.repairReportTimer = null;
    }
  };

  handleOnline = () => this.reconnectNow();

  handleVisibilityChange = () => {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      return;
    }

    this.hiddenAt = null;
    this.repairIfNeeded();
  };

  handlePageFreeze = () => {
    this.hiddenAt = this.hiddenAt || Date.now();
  };

  handlePageResume = () => {
    if (document.hidden) return;
    this.hiddenAt = null;
    this.repairIfNeeded();
  };

  handlePageShow = event => {
    // Returning from the back/forward cache keeps the old, dead socket.
    if (event.persisted) this.forceReconnect();
  };

  clearReconnectTimer = () => {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  };

  // eslint-disable-next-line class-methods-use-this
  onReconnect = () => {};

  // eslint-disable-next-line class-methods-use-this
  onDisconnected = () => {};

  disconnect() {
    if (BaseActionCableConnector.activeConnector === this) {
      BaseActionCableConnector.activeConnector = null;
    }
    this.clearReconnectTimer();
    this.clearRepairReport();
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    if (this.connectionWatchdog) clearInterval(this.connectionWatchdog);
    this.presenceTimer = null;
    this.connectionWatchdog = null;
    this.hiddenAt = null;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('pageshow', this.handlePageShow);
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    );
    document.removeEventListener('freeze', this.handlePageFreeze);
    document.removeEventListener('resume', this.handlePageResume);
    this.consumer.disconnect();
  }

  // Session expired in another tab: stop the cable and refuse to reopen it.
  blockReconnect() {
    this.reconnectBlocked = true;
    this.disconnect();
  }

  onReceived = ({ event, data } = {}) => {
    this.lastActivityAt = Date.now();
    if (this.isAValidEvent(data)) {
      if (this.events[event] && typeof this.events[event] === 'function') {
        this.events[event](data);
      }
    }
  };
}

export default BaseActionCableConnector;
