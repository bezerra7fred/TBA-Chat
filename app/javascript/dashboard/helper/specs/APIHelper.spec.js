import createAxios from '../APIHelper';
import { handleSessionExpired, isSessionExpired } from '../sessionExpiry';

vi.mock('dashboard/api/auth', () => ({
  default: {
    hasAuthCookie: vi.fn(() => false),
    getAuthData: vi.fn(() => ({})),
  },
}));

vi.mock('../sessionExpiry', () => ({
  handleSessionExpired: vi.fn(),
  isSessionExpired: vi.fn(),
}));

const buildAxiosMock = () => {
  const requestInterceptor = { use: vi.fn() };
  const responseInterceptor = { use: vi.fn() };
  const instance = {
    defaults: { headers: { common: {} } },
    interceptors: {
      request: requestInterceptor,
      response: responseInterceptor,
    },
  };
  return {
    instance,
    axiosMock: { create: vi.fn(() => instance) },
    requestHandler: () => requestInterceptor.use.mock.calls[0][0],
    responseHandler: () => responseInterceptor.use.mock.calls[0][1],
  };
};

describe('APIHelper session handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.chatwootConfig = { apiHost: '' };
  });

  it('treats a dashboard 401 as an expired session', async () => {
    const { axiosMock, responseHandler } = buildAxiosMock();
    createAxios(axiosMock);

    await expect(
      responseHandler()({
        response: { status: 401 },
        config: { url: '/api/v1/accounts/1/conversations' },
      })
    ).rejects.toBeTruthy();

    expect(handleSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('does not mark a wrong password as an expired session', async () => {
    const { axiosMock, responseHandler } = buildAxiosMock();
    createAxios(axiosMock);

    await expect(
      responseHandler()({
        response: { status: 401 },
        config: { url: '/auth/sign_in' },
      })
    ).rejects.toBeTruthy();

    expect(handleSessionExpired).not.toHaveBeenCalled();
  });

  it('rejects later requests locally after the session expired', async () => {
    const { axiosMock, requestHandler } = buildAxiosMock();
    isSessionExpired.mockReturnValue(true);
    createAxios(axiosMock);

    await expect(
      requestHandler()({ url: '/api/v1/conversations' })
    ).rejects.toThrow('Session expired');
  });
});
