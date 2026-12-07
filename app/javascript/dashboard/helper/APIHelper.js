import Auth from '../api/auth';
import {
  handleSessionExpired,
  isSessionExpired,
  registerSessionTeardown,
} from './sessionExpiry';

const parseErrorCode = error => Promise.reject(error);
const AUTH_HEADERS = ['access-token', 'token-type', 'client', 'expiry', 'uid'];

// A wrong password or a bad reset code is not an expired session: the user is
// already on the login form and must be able to correct it and try again.
const isLoginAttempt = url =>
  /\/auth\/(sign_in|password|confirmation)/.test(url || '');

// The notebook screen lock answers 401 with notebook_lock (wrong notebook
// password, or a write without unlocking): the login itself is still valid.
const isNotebookLock = error => !!error?.response?.data?.notebook_lock;

export default axios => {
  const { apiHost = '' } = window.chatwootConfig || {};
  const wootApi = axios.create({ baseURL: `${apiHost}/` });
  // Add Auth Headers to requests if logged in
  if (Auth.hasAuthCookie()) {
    const {
      'access-token': accessToken,
      'token-type': tokenType,
      client,
      expiry,
      uid,
    } = Auth.getAuthData();
    Object.assign(wootApi.defaults.headers.common, {
      'access-token': accessToken,
      'token-type': tokenType,
      client,
      expiry,
      uid,
    });
  }
  // Once a session is known to be expired, do not send any more requests.
  wootApi.interceptors.request.use(config => {
    if (isSessionExpired()) {
      return Promise.reject(new Error('Session expired'));
    }
    return config;
  });
  // A 401 in another tab must also drop the cached authorization headers here.
  registerSessionTeardown(() => {
    AUTH_HEADERS.forEach(header => {
      delete wootApi.defaults.headers.common[header];
    });
  });
  // Response parsing interceptor
  wootApi.interceptors.response.use(
    response => response,
    error => {
      const isUnauthorized = error?.response?.status === 401;
      if (
        isUnauthorized &&
        !isLoginAttempt(error.config?.url) &&
        !isNotebookLock(error)
      ) {
        handleSessionExpired();
      }
      return parseErrorCode(error);
    }
  );
  return wootApi;
};
