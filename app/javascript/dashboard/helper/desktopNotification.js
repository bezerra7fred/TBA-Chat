import { BUS_EVENTS } from 'shared/constants/busEvents';
import { MESSAGE_TYPE } from 'shared/constants/messages';
import { emitter } from 'shared/helpers/mitt';
import GlobalStore from 'dashboard/store';
import WindowVisibilityHelper from './AudioAlerts/WindowVisibilityHelper';

const PREFERENCE_KEY = 'tba_chat_desktop_notifications';
const MAX_REMEMBERED_MESSAGES = 100;
const shownMessageIds = new Set();
let nativePushActive = false;

// When a push subscription exists the service worker shows the banner and
// forwards the message to the page; a second notification here would duplicate.
export const setNativePushActive = active => {
  nativePushActive = !!active;
};

export const isNativePushActive = () => nativePushActive;

const getStoredPreference = () => {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY);
  } catch {
    return null;
  }
};

export const isDesktopNotificationSupported = () => 'Notification' in window;

export const isDesktopNotificationEnabled = () => {
  if (!isDesktopNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  // A missing value keeps the previous behaviour: permission alone enables it.
  return getStoredPreference() !== 'disabled';
};

export const setDesktopNotificationEnabled = enabled => {
  try {
    window.localStorage.setItem(
      PREFERENCE_KEY,
      enabled ? 'enabled' : 'disabled'
    );
  } catch {
    // Storage can be unavailable (private mode); the toggle still works now.
  }
};

const currentUserId = () => GlobalStore?.getters?.getCurrentUserID;

// Contact and user ids live in different tables: only a sender that is a user
// can be the agent who wrote the message.
const isCurrentUserSender = (message, userId) =>
  Boolean(userId) &&
  message.sender?.type === 'user' &&
  message.sender?.id === userId;

const isVisibleConversation = conversationId => {
  if (!WindowVisibilityHelper.isWindowVisible()) return false;
  return GlobalStore?.getters?.getSelectedChat?.id === conversationId;
};

const rememberMessage = messageId => {
  if (messageId === undefined || messageId === null) return;
  shownMessageIds.add(messageId);
  if (shownMessageIds.size <= MAX_REMEMBERED_MESSAGES) return;
  const oldest = shownMessageIds.values().next().value;
  shownMessageIds.delete(oldest);
};

const notificationBody = message => {
  const content = message.content?.toString().trim();
  if (content) return content.slice(0, 140);
  if (message.attachments?.length) return 'Anexo';
  return 'Nova mensagem';
};

export const notifyNewMessage = message => {
  if (nativePushActive) return false;
  if (!message || !isDesktopNotificationEnabled()) return false;
  if (message.private) return false;
  if (message.message_type !== MESSAGE_TYPE.INCOMING) return false;
  if (!message.conversation_id) return false;

  const userId = currentUserId();
  if (isCurrentUserSender(message, userId)) return false;
  if (isVisibleConversation(message.conversation_id)) return false;
  if (shownMessageIds.has(message.id)) return false;

  const senderName = message.sender?.name || 'TBA Chat';
  const notification = new Notification(senderName, {
    body: notificationBody(message),
    tag: `tba-message-${message.id}`,
    icon: '/brand-assets/tba-favicon-512x512.png',
    data: {
      conversationId: message.conversation_id,
      messageId: message.id,
    },
  });

  notification.onclick = () => {
    window.focus();
    emitter.emit(BUS_EVENTS.DESKTOP_NOTIFICATION_CLICKED, {
      conversationId: message.conversation_id,
      messageId: message.id,
    });
    notification.close();
  };

  rememberMessage(message.id);
  return true;
};
