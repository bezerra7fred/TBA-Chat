import BaseActionCableConnector from '../BaseActionCableConnector';

const appMock = {
  $store: {
    getters: {
      getCurrentAccountId: 1,
      getCurrentUserID: 2,
    },
  },
};

const setHidden = hidden => {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
};

const buildConsumer = () => {
  const callbacks = {};
  const connection = {
    isOpen: vi.fn(() => false),
    isActive: vi.fn(() => false),
    reopen: vi.fn(),
    monitor: { pingedAt: null },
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
    setHidden(false);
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

    vi.advanceTimersByTime(29000);
    expect(cable.connection.reopen).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(1000);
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
    expect(connector.connectionWatchdog).toBeNull();
    expect(cable.consumer.disconnect).toHaveBeenCalled();
    expect(removeWindow).toHaveBeenCalledWith('online', connector.handleOnline);
    expect(removeWindow).toHaveBeenCalledWith(
      'pageshow',
      connector.handlePageShow
    );
    expect(removeDocument).toHaveBeenCalledWith(
      'visibilitychange',
      connector.handleVisibilityChange
    );
    expect(removeDocument).toHaveBeenCalledWith(
      'freeze',
      connector.handlePageFreeze
    );
    expect(removeDocument).toHaveBeenCalledWith(
      'resume',
      connector.handlePageResume
    );
  });

  it('keeps an open socket untouched when returning after a long hide', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now();

    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    // The server keeps pinging while the tab is hidden.
    for (let index = 0; index < 3; index += 1) {
      vi.advanceTimersByTime(10000);
      cable.connection.monitor.pingedAt = Date.now();
    }
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(cable.connection.reopen).not.toHaveBeenCalled();
  });

  it('repairs an open socket that stopped receiving frames', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;

    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);
  });

  it('treats every received frame as proof of life', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = null;

    connector.onReceived({ event: 'presence.update', data: {} });

    expect(connector.lastActivityAt).toEqual(expect.any(Number));
    expect(connector.isConnectionStale()).toBe(false);

    vi.advanceTimersByTime(16000);
    expect(connector.isConnectionStale()).toBe(true);
  });

  it('reports a silent repair in flight until the cable is back', () => {
    expect(BaseActionCableConnector.isSilentRepairInFlight()).toBe(false);

    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;
    connector.forceReconnect();

    expect(BaseActionCableConnector.isSilentRepairInFlight()).toBe(true);

    cable.callbacks.connected();
    expect(BaseActionCableConnector.isSilentRepairInFlight()).toBe(false);
  });

  it('detects a half-open socket while the tab is visible', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;
    setHidden(false);

    vi.advanceTimersByTime(15000);

    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);
  });

  it('reports a visible repair that stays down after the window', () => {
    connector.onDisconnected = vi.fn();
    cable.connection.isOpen.mockReturnValue(true);

    connector.forceReconnect();
    expect(connector.silentRepair).toBe(true);

    cable.connection.isOpen.mockReturnValue(false);
    vi.advanceTimersByTime(4000);

    expect(connector.onDisconnected).toHaveBeenCalledTimes(1);
    expect(connector.silentRepair).toBe(false);
  });

  it('reopens a stale socket from the watchdog while the tab stays hidden', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;

    setHidden(true);
    vi.advanceTimersByTime(15000);

    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);
  });

  it('keeps a healthy hidden socket untouched', () => {
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() + 60000;

    setHidden(true);
    vi.advanceTimersByTime(15000);

    expect(cable.connection.reopen).not.toHaveBeenCalled();
  });

  it('does not flash the offline banner for a forced reconnect', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;

    connector.forceReconnect();
    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onDisconnected).not.toHaveBeenCalled();
    expect(connector.onReconnect).toHaveBeenCalledOnce();
    expect(connector.onReconnect).toHaveBeenCalledWith(true);
  });

  it('reconnects silently when the socket is already closed on return', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(false);

    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10001);
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onDisconnected).not.toHaveBeenCalled();
    expect(connector.onReconnect).toHaveBeenCalledOnce();
    expect(connector.onReconnect).toHaveBeenCalledWith(true);
  });

  it('shows the banner when the forced reconnect stays down', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(false);

    setHidden(true);
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(10001);
    setHidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    // First close belongs to the repair; the next one is a real failure.
    cable.callbacks.disconnected();
    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onDisconnected).toHaveBeenCalledOnce();
    expect(connector.onReconnect).toHaveBeenCalledWith(false);
  });

  it('keeps a pageshow repair silent when the socket was already closed', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(false);
    const event = new Event('pageshow');
    event.persisted = true;

    window.dispatchEvent(event);
    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onDisconnected).not.toHaveBeenCalled();
    expect(connector.onReconnect).toHaveBeenCalledWith(true);
  });

  it('keeps the banner for a real drop', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(true);
    setHidden(false);

    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onDisconnected).toHaveBeenCalledOnce();
    expect(connector.onReconnect).toHaveBeenCalledWith(false);
  });

  it('reconnects silently when the drop happened while the window was hidden', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(true);
    setHidden(true);

    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onReconnect).toHaveBeenCalledWith(true);
  });

  it('reconnects silently after a watchdog reopen on a hidden window', () => {
    connector.onDisconnected = vi.fn();
    connector.onReconnect = vi.fn();
    cable.connection.isOpen.mockReturnValue(true);
    cable.connection.monitor.pingedAt = Date.now() - 20000;
    setHidden(true);

    vi.advanceTimersByTime(15000);
    cable.callbacks.disconnected();
    cable.callbacks.connected();

    expect(connector.onReconnect).toHaveBeenCalledWith(true);
  });

  it('forces a reconnect when the page is restored from the back/forward cache', () => {
    const event = new Event('pageshow');
    event.persisted = true;
    window.dispatchEvent(event);

    expect(cable.connection.reopen).toHaveBeenCalledTimes(1);
  });

  it('blocks any reconnection after the session expires', () => {
    connector.blockReconnect();

    expect(cable.consumer.disconnect).toHaveBeenCalled();
    cable.callbacks.disconnected();
    vi.advanceTimersByTime(60000);

    expect(cable.connection.reopen).not.toHaveBeenCalled();
  });

  it('exposes the real socket state, not only the last event', () => {
    cable.connection.isOpen.mockReturnValue(true);
    BaseActionCableConnector.isDisconnected = false;
    expect(BaseActionCableConnector.isConnected()).toBe(true);

    // A dead socket that never delivered a visible disconnect.
    cable.connection.isOpen.mockReturnValue(false);
    BaseActionCableConnector.isDisconnected = false;
    expect(BaseActionCableConnector.isConnected()).toBe(false);

    cable.connection.isOpen.mockReturnValue(true);
    BaseActionCableConnector.isDisconnected = true;
    expect(BaseActionCableConnector.isConnected()).toBe(false);
  });

  it('marks the socket connected again on the reconnect callback', () => {
    cable.connection.isOpen.mockReturnValue(false);
    cable.callbacks.disconnected();
    expect(BaseActionCableConnector.isConnected()).toBe(false);

    cable.connection.isOpen.mockReturnValue(true);
    cable.callbacks.connected();
    expect(BaseActionCableConnector.isConnected()).toBe(true);
  });
});
