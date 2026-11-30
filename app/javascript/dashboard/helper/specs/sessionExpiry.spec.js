import Cookies from 'js-cookie';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import {
  handleSessionExpired,
  isSessionExpired,
  resetSessionExpiry,
} from '../sessionExpiry';

vi.mock('js-cookie', () => ({
  default: { remove: vi.fn() },
}));

describe('sessionExpiry', () => {
  const location = { pathname: '/app/accounts/1/dashboard', assign: vi.fn() };

  beforeEach(() => {
    resetSessionExpiry();
    vi.clearAllMocks();
  });

  it('clears the auth cookies and redirects exactly once', () => {
    const emitSpy = vi.spyOn(emitter, 'emit');

    expect(handleSessionExpired({ location })).toBe(true);
    expect(handleSessionExpired({ location })).toBe(false);
    expect(handleSessionExpired({ location })).toBe(false);

    expect(location.assign).toHaveBeenCalledTimes(1);
    expect(location.assign).toHaveBeenCalledWith('/app/login');
    expect(Cookies.remove).toHaveBeenCalledWith('cw_d_session_info');
    expect(Cookies.remove).toHaveBeenCalledWith('auth_data');
    expect(Cookies.remove).toHaveBeenCalledWith('user');
    expect(emitSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith(BUS_EVENTS.SESSION_EXPIRED);
    expect(isSessionExpired()).toBe(true);
  });

  it('marks the session expired without redirecting when already on login', () => {
    const loginLocation = { pathname: '/app/login', assign: vi.fn() };

    expect(handleSessionExpired({ location: loginLocation })).toBe(false);

    expect(loginLocation.assign).not.toHaveBeenCalled();
    expect(isSessionExpired()).toBe(true);
  });
});
