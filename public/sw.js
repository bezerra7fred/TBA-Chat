/* eslint-disable no-restricted-globals, no-console */
/* globals clients */
const MESSAGE_SYNC = 'MESSAGE_SYNC';
const DEFAULT_TITLE = 'TBA Chat';

const parsePushPayload = event => {
  if (!event.data) return null;

  try {
    return event.data.json();
  } catch {
    const text = event.data.text();
    return text ? { title: DEFAULT_TITLE, body: text } : null;
  }
};

// The notification is skipped only when a focused, visible page already shows
// the conversation. Everything else still gets the banner.
const isConversationOnScreen = (client, payload) => {
  if (!payload.conversation_id) return false;
  if (client.visibilityState !== 'visible' || !client.focused) return false;

  try {
    return new URL(client.url).pathname.endsWith(
      `/conversations/${payload.conversation_id}`
    );
  } catch {
    return false;
  }
};

const notifyClients = (windowClients, payload) => {
  windowClients.forEach(client => {
    try {
      client.postMessage({ type: MESSAGE_SYNC, payload });
    } catch (error) {
      console.log('Push sync message could not reach a client:', error);
    }
  });
};

self.addEventListener('push', event => {
  const payload = parsePushPayload(event);
  if (!payload) return;

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async windowClients => {
        // Forward first: a visible tab updates without waiting for the banner.
        notifyClients(windowClients, payload);

        if (!payload.title) return;
        if (windowClients.some(client => isConversationOnScreen(client, payload)))
          return;

        await self.registration.showNotification(payload.title, {
          body: payload.body,
          tag: payload.tag,
          renotify: false,
          icon: '/brand-assets/tba-favicon-512x512.png',
          data: {
            url: payload.url,
            conversationId: payload.conversation_id,
            messageId: payload.message_id,
          },
        });
      })
  );
});

self.addEventListener('notificationclick', event => {
  let notification = event.notification;
  const data = notification.data || {};
  const targetUrl = data.url;
  const messageId = data.messageId;

  notification.close();

  if (!targetUrl) return;

  // The click must land on the exact message, including the query.
  const target = new URL(targetUrl, self.location.origin);
  if (messageId && !target.searchParams.get('message_id')) {
    target.searchParams.set('message_id', messageId);
  }
  const deepLink = `${target.pathname}${target.search}`;

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(windowClients => {
        // Focus the app already open on any route and let the page navigate,
        // instead of opening a second window for a different conversation.
        const appClient = windowClients.find(client => {
          try {
            return new URL(client.url).origin === target.origin;
          } catch {
            return false;
          }
        });

        if (appClient) {
          return appClient.focus().then(client => {
            if (client) {
              client.postMessage({ type: 'OPEN_CONVERSATION', url: deepLink });
            }
          });
        }
        if (clients.openWindow) {
          return clients.openWindow(deepLink);
        }
        return null;
      })
  );
});
