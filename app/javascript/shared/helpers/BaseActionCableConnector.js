import { createConsumer } from '@rails/actioncable';

const PRESENCE_INTERVAL = 20000;
const RECONNECT_BASE_DELAY = 2000;
const RECONNECT_MAX_DELAY = 60000;
const RECONNECT_LONG_DELAY = 300000;
const RECONNECT_JITTER = 0.25;
const MAX_BACKOFF_ATTEMPTS = 6;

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

  constructor(
    app,
    pubsubToken,
    websocketHost = '',
    presenceInterval = PRESENCE_INTERVAL,
    consumerFactory = createConsumer
  ) {
    const websocketURL = websocketHost ? `${websocketHost}/cable` : undefined;

    this.consumer = consumerFactory(websocketURL);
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
    this.isAValidEvent = () => true;

    window.addEventListener('online', this.handleOnline);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.triggerPresenceInterval = () => {
      this.presenceTimer = setTimeout(() => {
        this.subscription.updatePresence();
        this.triggerPresenceInterval();
      }, presenceInterval);
    };
    this.triggerPresenceInterval();
  }

  // The cable is back. Reset the backoff and let the app catch up once.
  handleConnected = () => {
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    if (this.reconnectBlocked) return;
    const wasDisconnected = BaseActionCableConnector.isDisconnected;
    BaseActionCableConnector.isDisconnected = false;
    if (wasDisconnected) this.onReconnect();
  };

  handleDisconnected = () => {
    BaseActionCableConnector.isDisconnected = true;
    this.onDisconnected();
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
    const { connection } = this.consumer;
    if (!connection.isOpen()) reopenConnection(connection);
  };

  handleOnline = () => this.reconnectNow();

  handleVisibilityChange = () => {
    if (!document.hidden) this.reconnectNow();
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
    this.clearReconnectTimer();
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = null;
    window.removeEventListener('online', this.handleOnline);
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    );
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
