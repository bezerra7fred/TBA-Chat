import BaseActionCableConnector from '../BaseActionCableConnector';

const appMock = {
  $store: {
    getters: {
      getCurrentAccountId: 1,
      getCurrentUserID: 2,
    },
  },
};

const buildConsumer = () => {
  const callbacks = {};
  const connection = {
    isOpen: vi.fn(() => false),
    isActive: vi.fn(() => false),
    reopen: vi.fn(),
  };
  const subscription = { perform: vi.fn(), updatePresence: vi.fn() };
  const consumer = {
    subscriptions: {
      create: vi.fn((_, subscriptionCallbacks) => {
        Object.assign(callbacks, subscriptionCallbacks);
        return subscription;
      }),
    },
    connection,
    disconnect: vi.fn(),
  };
  return { callbacks, connection, subscription, consumer };
};

describe('BaseActionCableConnector', () => {
  let connector;
  let cable;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    BaseActionCableConnector.isDisconnected = false;
    cable = buildConsumer();
    connector = new BaseActionCableConnector(
      appMock,
      'pubsub-token',
      '',
      20000,
      () => cable.consumer
    );
  });

  afterEach(() => {
    connector.disconnect();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('registers the reconnect callbacks and starts with no timer', () => {
    expect(cable.consumer.subscriptions.create).toHaveBeenCalled();
    expect(cable.callbacks.connected).toEqual(expect.any(Function));
    expect(cable.callbacks.disconnected).toEqual(expect.any(Function));
    expect(connector.reconnectTimer).toBeNull();
  });

  it('retries with exponential backoff, then drops to a long wait', () => {
    cable.callbacks.disconnected();

    const delays = [2000, 4000, 8000, 16000, 32000, 60000];
    delays.forEach(delay => {
      vi.advanceTimersByTime(delay);
    });
    expect(cable.connection.reopen).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(299000);
    expect(cable.connection.reopen).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(2000);
    expect(cable.connection.reopen).toHaveBeenCalledTimes(7);
  });

  it('resets the backoff and notifies once when the cable comes back', () => {
    connector.onReconnect = vi.fn();
    BaseActionCableConnector.isDisconnected = true;

    cable.callbacks.connected();
    cable.callbacks.connected();

    expect(connector.onReconnect).toHaveBeenCalledTimes(1);
    expect(connector.reconnectAttempts).toBe(0);
    expect(connector.reconnectTimer).toBeNull();
    expect(BaseActionCableConnector.isDisconnected).toBe(false);
  });

  it('reconnects immediately on online and when the tab becomes visible', () => {
    window.dispatchEvent(new Event('online'));
    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(cable.connection.reopen).toHaveBeenCalledTimes(2);
  });

  it('clears its timers and listeners on disconnect', () => {
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    const removeDocument = vi.spyOn(document, 'removeEventListener');

    cable.callbacks.disconnected();
    expect(connector.reconnectTimer).not.toBeNull();

    connector.disconnect();

    expect(connector.reconnectTimer).toBeNull();
    expect(cable.consumer.disconnect).toHaveBeenCalled();
    expect(removeWindow).toHaveBeenCalledWith('online', connector.handleOnline);
    expect(removeDocument).toHaveBeenCalledWith(
      'visibilitychange',
      connector.handleVisibilityChange
    );
  });

  it('blocks any reconnection after the session expires', () => {
    connector.blockReconnect();

    expect(cable.consumer.disconnect).toHaveBeenCalled();
    cable.callbacks.disconnected();
    vi.advanceTimersByTime(60000);

    expect(cable.connection.reopen).not.toHaveBeenCalled();
  });
});
