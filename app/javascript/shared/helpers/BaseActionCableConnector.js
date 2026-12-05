import { createConsumer } from '@rails/actioncable';

const PRESENCE_INTERVAL = 20000;
const RECONNECT_BASE_DELAY = 2000;
const RECONNECT_MAX_DELAY = 60000;
const RECONNECT_LONG_DELAY = 30000;
const RECONNECT_JITTER = 0.25;
const MAX_BACKOFF_ATTEMPTS = 6;
// ActionCable pings every 3 s. Anything older than this means the socket is
// half-open and will never deliver a `disconnected` event on its own.
const STALE_CONNECTION_MS = 15000;
// A short tab switch should not tear down a healthy socket.
const HIDDEN_REOPEN_MS = 10000;
const WATCHDOG_INTERVAL_MS = 15000;
// A forced repair closes and reopens the socket. Only the close caused by that
// repair is silent, and only inside this window: a real drop right after it is
// still reported.
const REPAIR_CLOSE_WINDOW_MS = 1500;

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
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.reconnectBlocked = false;
    this.presenceTimer = null;
    this.connectionWatchdog = null;
    this.hiddenAt = null;
    this.lastConnectedAt = null;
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

    // Background tabs throttle timers, but the socket can still die silently.
    // Keep a watchdog that reopens a stale socket without waiting for focus.
    this.connectionWatchdog = setInterval(() => {
      if (this.reconnectBlocked || !document.hidden) return;
      if (this.isConnectionStale()) this.forceReconnect();
    }, WATCHDOG_INTERVAL_MS);
  }

  // The cable is back. Reset the backoff and let the app catch up once.
  handleConnected = () => {
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.suppressDisconnectUntil = 0;
    this.lastConnectedAt = Date.now();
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
    this.disconnectWasVisible = !silent;
    if (!silent) this.onDisconnected();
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
    if (!connection.isOpen()) reopenConnection(connection);
  };

  // A stale socket reports readyState=open but receives nothing. Only a full
  // reopen (close + open) repairs it; calling open() would be a no-op.
  isConnectionStale = () => {
    const { connection } = this.consumer;
    if (!connection.isOpen()) return true;

    // @rails/actioncable 6.1 records every server ping in its monitor.
    const monitor = connection.monitor;
    const lastSeen =
      monitor?.pingedAt || monitor?.startedAt || this.lastConnectedAt;
    if (!lastSeen) return false;
    return Date.now() - lastSeen > STALE_CONNECTION_MS;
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
    if (typeof connection.reopen === 'function') {
      connection.reopen();
    } else {
      reopenConnection(connection);
    }
  };

  handleOnline = () => this.reconnectNow();

  handleVisibilityChange = () => {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      return;
    }

    const hiddenFor = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = null;

    // After a long hide, a half-open socket may still look open. Reopen it so
    // the server sends a fresh welcome and the app can catch up immediately.
    if (hiddenFor >= HIDDEN_REOPEN_MS || this.isConnectionStale()) {
      this.forceReconnect();
      return;
    }
    this.reconnectNow();
  };

  handlePageFreeze = () => {
    this.hiddenAt = this.hiddenAt || Date.now();
  };

  handlePageResume = () => {
    if (document.hidden) return;
    const hiddenFor = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = null;
    if (hiddenFor >= HIDDEN_REOPEN_MS || this.isConnectionStale()) {
      this.forceReconnect();
    }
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
    if (this.isAValidEvent(data)) {
      if (this.events[event] && typeof this.events[event] === 'function') {
        this.events[event](data);
      }
    }
  };
}

export default BaseActionCableConnector;
