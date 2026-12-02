import { ensurePushSubscription } from '../pushHelper';
import NotificationSubscriptions from '../../api/notificationSubscription';

vi.mock('../../api/notificationSubscription', () => ({
  default: { create: vi.fn() },
}));
vi.mock('../../api/auth', () => ({
  default: { hasAuthCookie: vi.fn(() => true) },
}));
vi.mock('dashboard/composables', () => ({ useAlert: vi.fn() }));

const subscription = {
  endpoint: 'https://push.example.com/subscription',
  getKey: () => new Uint8Array([1, 2, 3]),
};

const setupServiceWorker = ({ existing = null, subscribe } = {}) => {
  const registration = {
    pushManager: {
      getSubscription: vi.fn().mockResolvedValue(existing),
      subscribe: subscribe || vi.fn().mockResolvedValue(subscription),
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration) },
  });
  return registration;
};

const setPermission = permission => {
  vi.stubGlobal('Notification', { permission });
};

describe('ensurePushSubscription', () => {
  beforeEach(() => {
    window.chatwootConfig = { vapidPublicKey: 'test-vapid-key' };
    NotificationSubscriptions.create.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.chatwootConfig;
  });

  it('creates and registers the subscription when the permission is granted', async () => {
    setPermission('granted');
    const registration = setupServiceWorker();

    const result = await ensurePushSubscription();

    expect(registration.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: 'test-vapid-key',
    });
    expect(NotificationSubscriptions.create).toHaveBeenCalledOnce();
    expect(result).toBe(subscription);
  });

  it('re-registers an existing subscription without subscribing again', async () => {
    setPermission('granted');
    const registration = setupServiceWorker({ existing: subscription });

    const result = await ensurePushSubscription();

    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
    expect(NotificationSubscriptions.create).toHaveBeenCalledOnce();
    expect(result).toBe(subscription);
  });

  it('shares one subscription attempt between concurrent calls', async () => {
    setPermission('granted');
    const registration = setupServiceWorker();

    const [first, second] = await Promise.all([
      ensurePushSubscription(),
      ensurePushSubscription(),
    ]);

    expect(registration.pushManager.subscribe).toHaveBeenCalledOnce();
    expect(NotificationSubscriptions.create).toHaveBeenCalledOnce();
    expect(first).toBe(second);
  });

  it('does nothing without the browser permission', async () => {
    setPermission('denied');
    const registration = setupServiceWorker();

    const result = await ensurePushSubscription();

    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
    expect(NotificationSubscriptions.create).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('stays quiet when the subscription fails', async () => {
    setPermission('granted');
    setupServiceWorker({
      subscribe: vi.fn().mockRejectedValue(new Error('nope')),
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(ensurePushSubscription()).resolves.toBeNull();
    expect(NotificationSubscriptions.create).not.toHaveBeenCalled();
  });
});
