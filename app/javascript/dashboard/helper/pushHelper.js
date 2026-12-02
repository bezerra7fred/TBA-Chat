/* eslint-disable no-console */
import NotificationSubscriptions from '../api/notificationSubscription';
import auth from '../api/auth';
import { useAlert } from 'dashboard/composables';

export const verifyServiceWorkerExistence = (callback = () => {}) => {
  if (!('serviceWorker' in navigator)) {
    // Service Worker isn't supported on this browser, disable or hide UI.
    return;
  }

  if (!('PushManager' in window)) {
    // Push isn't supported on this browser, disable or hide UI.
    return;
  }

  navigator.serviceWorker
    .register('/sw.js')
    .then(registration => callback(registration))
    .catch(registrationError => {
      // eslint-disable-next-line
      console.log('SW registration failed: ', registrationError);
    });
};

export const hasPushPermissions = () => {
  if ('Notification' in window) {
    return Notification.permission === 'granted';
  }
  return false;
};

const generateKeys = str =>
  btoa(String.fromCharCode.apply(null, new Uint8Array(str)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

export const getPushSubscriptionPayload = subscription => ({
  subscription_type: 'browser_push',
  subscription_attributes: {
    endpoint: subscription.endpoint,
    p256dh: generateKeys(subscription.getKey('p256dh')),
    auth: generateKeys(subscription.getKey('auth')),
  },
});

export const sendRegistrationToServer = subscription => {
  if (auth.hasAuthCookie()) {
    return NotificationSubscriptions.create(
      getPushSubscriptionPayload(subscription)
    );
  }
  return null;
};

const delay = ms =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

// The dashboard can call ensurePushSubscription before the session cookie is
// written; registering the subscription without it silently does nothing.
const waitForAuthCookie = (timeoutMs = 2000) =>
  new Promise(resolve => {
    const started = Date.now();
    const check = () => {
      if (auth.hasAuthCookie() || Date.now() - started >= timeoutMs) {
        resolve(auth.hasAuthCookie());
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });

const registerWithRetry = (subscription, attempt = 0) =>
  sendRegistrationToServer(subscription).catch(error => {
    if (attempt >= 2) throw error;
    return delay(250 * (attempt + 1)).then(() =>
      registerWithRetry(subscription, attempt + 1)
    );
  });

let pendingSubscriptionSetup = null;

const createPushSubscription = async () => {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    return null;
  }
  if (!window.chatwootConfig?.vapidPublicKey) return null;

  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    // Two tabs on the same origin share the registration: reuse the
    // subscription instead of creating a second one.
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: window.chatwootConfig.vapidPublicKey,
      });
    }
    await waitForAuthCookie();
    await registerWithRetry(subscription);
    return subscription;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Push subscription setup failed:', error);
    return null;
  }
};

// Subscribes the browser on dashboard load when the permission was already
// granted, so a user who never opened the profile still receives pushes.
// Concurrent calls share one attempt, and errors stay quiet.
export const ensurePushSubscription = () => {
  if (pendingSubscriptionSetup) return pendingSubscriptionSetup;

  pendingSubscriptionSetup = createPushSubscription().finally(() => {
    pendingSubscriptionSetup = null;
  });
  return pendingSubscriptionSetup;
};

export const registerSubscription = (onSuccess = () => {}) => {
  if (!window.chatwootConfig?.vapidPublicKey) {
    // In-page notifications use the Notification API and do not need VAPID.
    onSuccess();
    return;
  }
  navigator.serviceWorker.ready
    .then(serviceWorkerRegistration =>
      serviceWorkerRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: window.chatwootConfig.vapidPublicKey,
      })
    )
    .then(sendRegistrationToServer)
    .then(() => {
      onSuccess();
    })
    .catch(error => {
      // eslint-disable-next-line no-console
      console.error('Push subscription registration failed:', error);
      useAlert('This browser does not support desktop notification');
    });
};

export const requestPushPermissions = ({ onSuccess }) => {
  if (!('Notification' in window)) {
    // eslint-disable-next-line no-console
    console.warn('Notification is not supported');
    useAlert('This browser does not support desktop notification');
  } else if (Notification.permission === 'granted') {
    registerSubscription(onSuccess);
  } else if (Notification.permission !== 'denied') {
    Notification.requestPermission(permission => {
      if (permission === 'granted') {
        registerSubscription(onSuccess);
      }
    });
  }
};
