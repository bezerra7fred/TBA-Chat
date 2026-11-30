import Cookies from 'js-cookie';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';

export const LOGIN_PATH = '/app/login';

let sessionExpired = false;
let redirected = false;

export const isSessionExpired = () => sessionExpired;

// Test helper: a new page load starts with a clean guard.
export const resetSessionExpiry = () => {
  sessionExpired = false;
  redirected = false;
};

export const clearAuthCookies = () => {
  Cookies.remove('cw_d_session_info');
  Cookies.remove('auth_data');
  Cookies.remove('user');
};

/**
 * A 401 on an expired session must clear the token and redirect exactly once.
 * Every later request is rejected locally until the page reloads, so a broken
 * store action cannot turn the login redirect into a request storm.
 */
export const handleSessionExpired = ({ location = window.location } = {}) => {
  if (sessionExpired) return false;

  sessionExpired = true;
  clearAuthCookies();
  emitter.emit(BUS_EVENTS.SESSION_EXPIRED);

  if (redirected || location.pathname?.startsWith(LOGIN_PATH)) return false;

  redirected = true;
  location.assign(LOGIN_PATH);
  return true;
};
