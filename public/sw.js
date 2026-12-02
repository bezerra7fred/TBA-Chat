/* eslint-disable no-restricted-globals, no-console */
/* globals clients */
self.addEventListener('push', event => {
  let notification = event.data && event.data.json();

  event.waitUntil(
    self.registration.showNotification(notification.title, {
      tag: notification.tag,
      data: {
        url: notification.url,
      },
    })
  );
});

self.addEventListener('notificationclick', event => {
  let notification = event.notification;
  const targetUrl = notification.data && notification.data.url;

  notification.close();

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(windowClients => {
        const target = new URL(targetUrl, self.location.origin);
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
              client.postMessage({ type: 'OPEN_CONVERSATION', url: targetUrl });
            }
          });
        }
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
        return null;
      })
  );
});
