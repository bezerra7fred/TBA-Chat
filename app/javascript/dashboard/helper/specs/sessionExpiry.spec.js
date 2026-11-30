import Cookies from 'js-cookie';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import {
  handleSessionExpired,
  handleRemoteSessionExpired,
  isSessionExpired,
  registerSessionTeardown,
  resetSessionExpiry,
} from '../sessionExpiry';

vi.mock('js-cookie', () => ({
  default: { remove: vi.fn() },
}));

describe('sessionExpiry', () => {
  const location = { pathname: '/app/accounts/1/dashboard', assign: vi.fn() };
  let channels;

  beforeEach(() => {
    resetSessionExpiry();
    vi.clearAllMocks();
    channels = [];
    global.BroadcastChannel = class {
      constructor() {
        this.postMessage = vi.fn();
        this.close = vi.fn();
        channels.push(this);
      }
    };
  });

  afterEach(() => {
    delete global.BroadcastChannel;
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

  it('signals the other tabs and runs the teardown only once', () => {
    const teardown = vi.fn();
    registerSessionTeardown(teardown);

    handleSessionExpired({ location });
    handleSessionExpired({ location });

    expect(channels[0].postMessage).toHaveBeenCalledTimes(1);
    expect(channels[0].postMessage).toHaveBeenCalledWith({
      type: 'expired',
      at: expect.any(Number),
    });
    expect(teardown).toHaveBeenCalledTimes(1);
  });

  it('expires a second tab on the remote signal without re-broadcasting', () => {
    const teardown = vi.fn();
    registerSessionTeardown(teardown);

    expect(handleRemoteSessionExpired({ location })).toBe(true);
    expect(handleRemoteSessionExpired({ location })).toBe(false);

    expect(teardown).toHaveBeenCalledTimes(1);
    expect(location.assign).toHaveBeenCalledTimes(1);
    expect(channels).toHaveLength(0);
    expect(isSessionExpired()).toBe(true);
  });

  it('marks the session expired without redirecting when already on login', () => {
    const loginLocation = { pathname: '/app/login', assign: vi.fn() };

    expect(handleSessionExpired({ location: loginLocation })).toBe(false);

    expect(loginLocation.assign).not.toHaveBeenCalled();
    expect(isSessionExpired()).toBe(true);
  });
});
