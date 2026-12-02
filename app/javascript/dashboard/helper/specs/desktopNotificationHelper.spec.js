import GlobalStore from 'dashboard/store';
import WindowVisibilityHelper from '../AudioAlerts/WindowVisibilityHelper';
import { emitter } from 'shared/helpers/mitt';
import {
  isDesktopNotificationEnabled,
  notifyNewMessage,
  setDesktopNotificationEnabled,
  setNativePushActive,
} from '../desktopNotification';

vi.mock('dashboard/store', () => ({ default: { getters: {} } }));
vi.mock('../AudioAlerts/WindowVisibilityHelper', () => ({
  default: { isWindowVisible: vi.fn(() => false) },
}));
vi.mock('shared/helpers/mitt', () => ({
  emitter: { emit: vi.fn() },
}));

class NotificationMock {
  static permission = 'granted';

  static instances = [];

  constructor(title, options) {
    this.title = title;
    this.options = options;
    this.close = vi.fn();
    NotificationMock.instances.push(this);
  }
}

let currentId = 2000;
const nextId = () => {
  currentId += 1;
  return currentId;
};

const message = (overrides = {}) => ({
  id: nextId(),
  conversation_id: 42,
  message_type: 0,
  content: 'Mensagem nova',
  sender: { id: 9, name: 'Cliente' },
  ...overrides,
});

describe('desktopNotification', () => {
  beforeEach(() => {
    vi.stubGlobal('Notification', NotificationMock);
    setNativePushActive(false);
    NotificationMock.permission = 'granted';
    NotificationMock.instances = [];
    window.localStorage.clear();
    GlobalStore.getters = {
      getCurrentUserID: 7,
      getSelectedChat: { id: 42 },
    };
    WindowVisibilityHelper.isWindowVisible.mockReturnValue(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('shows one notification for an incoming message while the tab is hidden', () => {
    const current = message();
    expect(notifyNewMessage(current)).toBe(true);

    expect(NotificationMock.instances).toHaveLength(1);
    expect(NotificationMock.instances[0].title).toBe('Cliente');
    expect(NotificationMock.instances[0].options.body).toBe('Mensagem nova');
    expect(NotificationMock.instances[0].options.data).toEqual({
      conversationId: 42,
      messageId: current.id,
    });
  });

  it('does not notify the conversation open and visible', () => {
    WindowVisibilityHelper.isWindowVisible.mockReturnValue(true);

    expect(notifyNewMessage(message())).toBe(false);
    expect(NotificationMock.instances).toHaveLength(0);
  });

  it('notifies another conversation even when the window is visible', () => {
    WindowVisibilityHelper.isWindowVisible.mockReturnValue(true);
    GlobalStore.getters.getSelectedChat = { id: 99 };

    expect(notifyNewMessage(message())).toBe(true);
    expect(NotificationMock.instances).toHaveLength(1);
  });

  it('respects the browser permission', () => {
    NotificationMock.permission = 'denied';

    expect(isDesktopNotificationEnabled()).toBe(false);
    expect(notifyNewMessage(message())).toBe(false);
  });

  it('respects the persisted off preference', () => {
    setDesktopNotificationEnabled(false);

    expect(isDesktopNotificationEnabled()).toBe(false);
    expect(notifyNewMessage(message())).toBe(false);
  });

  it('deduplicates the same message', () => {
    const current = message();
    notifyNewMessage(current);
    notifyNewMessage(current);

    expect(NotificationMock.instances).toHaveLength(1);
  });

  it('stays quiet when the service worker push shows the notification', () => {
    setNativePushActive(true);

    expect(notifyNewMessage(message())).toBe(false);
    expect(NotificationMock.instances).toHaveLength(0);
  });

  it('keeps the in-page notice when the push does not deliver messages', () => {
    setNativePushActive(false);

    expect(notifyNewMessage(message())).toBe(true);
    expect(NotificationMock.instances).toHaveLength(1);
  });

  it('ignores private, outgoing and own messages', () => {
    notifyNewMessage(message({ private: true }));
    notifyNewMessage(message({ message_type: 1 }));
    notifyNewMessage(
      message({ sender: { id: 7, type: 'user', name: 'Agente' } })
    );

    expect(NotificationMock.instances).toHaveLength(0);
  });

  it('notifies a contact whose id matches the logged user id', () => {
    const current = message({
      sender: { id: 7, type: 'contact', name: 'Cliente' },
    });

    expect(notifyNewMessage(current)).toBe(true);
    expect(NotificationMock.instances).toHaveLength(1);
  });

  it('notifies a contact with another id', () => {
    const current = message({
      sender: { id: 9, type: 'contact', name: 'Outro cliente' },
    });

    expect(notifyNewMessage(current)).toBe(true);
    expect(NotificationMock.instances).toHaveLength(1);
  });

  it('opens the conversation when the notification is clicked', () => {
    const current = message();
    notifyNewMessage(current);
    const notification = NotificationMock.instances[0];

    notification.onclick();

    expect(emitter.emit).toHaveBeenCalledWith('DESKTOP_NOTIFICATION_CLICKED', {
      conversationId: 42,
      messageId: current.id,
    });
    expect(notification.close).toHaveBeenCalled();
  });
});
