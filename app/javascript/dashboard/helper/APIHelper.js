import Auth from '../api/auth';
import { handleSessionExpired, isSessionExpired } from './sessionExpiry';

const parseErrorCode = error => Promise.reject(error);

// A wrong password or a bad reset code is not an expired session: the user is
// already on the login form and must be able to correct it and try again.
const isLoginAttempt = url =>
  /\/auth\/(sign_in|password|confirmation)/.test(url || '');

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
  // Response parsing interceptor
  wootApi.interceptors.response.use(
    response => response,
    error => {
      const isUnauthorized = error?.response?.status === 401;
      if (isUnauthorized && !isLoginAttempt(error.config?.url)) {
        handleSessionExpired();
      }
      return parseErrorCode(error);
    }
  );
  return wootApi;
};
