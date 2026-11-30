import Cookies from 'js-cookie';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';

export const LOGIN_PATH = '/app/login';

const CHANNEL_NAME = 'tba-session-expiry';
const STORAGE_KEY = 'tba_session_expired_at';

let sessionExpired = false;
let redirected = false;
let channel = null;
let teardowns = [];

export const isSessionExpired = () => sessionExpired;

// Test helper: a new page load starts with a clean guard.
export const resetSessionExpiry = () => {
  sessionExpired = false;
  redirected = false;
  teardowns = [];
  if (channel) {
    channel.close();
    channel = null;
  }
};

export const clearAuthCookies = () => {
  Cookies.remove('cw_d_session_info');
  Cookies.remove('auth_data');
  Cookies.remove('user');
};

// The Axios header cleanup and the ActionCable disconnect register here.
export const registerSessionTeardown = teardown => {
  teardowns.push(teardown);
  return () => {
    teardowns = teardowns.filter(item => item !== teardown);
  };
};

const runTeardowns = () => {
  teardowns.forEach(teardown => {
    try {
      teardown();
    } catch (_) {
      // A failed teardown must not stop the redirect.
    }
  });
};

const getChannel = () => {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
};

const notifyOtherTabs = () => {
  const broadcast = getChannel();
  if (broadcast) {
    broadcast.postMessage({ type: 'expired', at: Date.now() });
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch (_) {
    // Storage can be unavailable; the local tab still expires.
  }
};

const expireLocally = ({ location, redirect }) => {
  if (sessionExpired) return false;

  sessionExpired = true;
  clearAuthCookies();
  runTeardowns();
  emitter.emit(BUS_EVENTS.SESSION_EXPIRED);

  if (!redirect || redirected || location.pathname?.startsWith(LOGIN_PATH)) {
    return false;
  }

  redirected = true;
  location.assign(LOGIN_PATH);
  return true;
};

/**
 * A 401 on an expired session must clear the token, disconnect the cable,
 * signal the other tabs and redirect exactly once. Every later request is
 * rejected locally until the page reloads, so a broken store action cannot
 * turn the login redirect into a request storm.
 */
export const handleSessionExpired = ({ location = window.location } = {}) => {
  if (sessionExpired) return false;
  notifyOtherTabs();
  return expireLocally({ location, redirect: true });
};

// Another tab already expired the session: clean this tab without re-broadcasting.
export const handleRemoteSessionExpired = ({
  location = window.location,
} = {}) => expireLocally({ location, redirect: true });

const listenForOtherTabs = () => {
  const broadcast = getChannel();
  if (broadcast) {
    broadcast.onmessage = event => {
      if (event.data?.type === 'expired') handleRemoteSessionExpired();
    };
  }

  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY && event.newValue) {
      handleRemoteSessionExpired();
    }
  });
};

listenForOtherTabs();
