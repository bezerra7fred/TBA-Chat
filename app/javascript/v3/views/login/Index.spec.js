import Login from './Index.vue';
import { readFileSync } from 'node:fs';
import routes from '../routes';
import { getLoginRedirectURL } from '../../helpers/AuthHelper';
import { login } from '../../api/auth';

vi.mock('../../api/auth', () => ({
  login: vi.fn(),
}));

describe('login title accessibility', () => {
  it('keeps the title for screen readers without a visible heading', () => {
    const source = readFileSync(
      `${process.cwd()}/app/javascript/v3/views/login/Index.vue`,
      'utf8'
    );

    expect(source).not.toContain('<h2');
    expect(source.match(/<h1/g)).toHaveLength(1);
    expect(source).toContain('<h1 class="sr-only">');
    expect(source).not.toMatch(/<h1[^>]*display:\s*none/);
    expect(source).toContain("$t('LOGIN.TITLE')");
  });
});

describe('login logo', () => {
  it('uses the TBA logo for the active theme with declared dimensions', () => {
    const source = readFileSync(
      `${process.cwd()}/app/javascript/v3/views/login/Index.vue`,
      'utf8'
    );

    expect(source).toContain("from '../../assets/tba-chat-logo-dark.png'");
    expect(source).toContain("from '../../assets/tba-chat-logo-light.png'");
    expect(source).toContain('alt="TBA Chat"');
    expect(source).toContain('width="800"');
    expect(source).toContain('height="183"');
    expect(source).toContain('w-[200px]');
    expect(source).toContain('md:w-[260px]');
  });

  it('resolves a logo asset for the login', () => {
    expect(typeof Login.computed.loginLogoSrc.call({})).toBe('string');
  });
});

describe('login focus', () => {
  it('focuses the first field on mount', () => {
    const focus = vi.fn();

    Login.methods.focusFirstField.call({
      ssoAuthToken: '',
      email: '',
      $nextTick: callback => callback(),
      $refs: {
        emailInput: { $el: { querySelector: () => ({ focus }) } },
      },
    });

    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('does not steal focus while the SSO token is auto-submitting', () => {
    const focus = vi.fn();

    Login.methods.focusFirstField.call({
      ssoAuthToken: 'token',
      email: '',
      $nextTick: callback => callback(),
      $refs: {
        emailInput: { $el: { querySelector: () => ({ focus }) } },
      },
    });

    expect(focus).not.toHaveBeenCalled();
  });
});

describe('login retries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves the Shopify pricing redirect after resolving a session limit', async () => {
    login.mockResolvedValue(null);
    const context = {
      email: '',
      credentials: {
        email: 'john@example.com',
        password: 'Password1!',
      },
      ssoAuthToken: '',
      ssoAccountId: '',
      ssoConversationId: '',
      redirectUrl:
        'settings/billing?plan_handle=growth&shop=store.myshopify.com',
      sessionsLimitReached: true,
      limitedSessions: [{ id: 1 }],
      loginApi: { showLoading: false, hasErrored: false },
      handleImpersonation: vi.fn(),
      showAlertMessage: vi.fn(),
      $t: key => key,
    };

    Login.methods.retryLoginWithParams.call(context, {
      revoke_session_id: 1,
    });
    await Promise.resolve();

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({
        redirectUrl:
          'settings/billing?plan_handle=growth&shop=store.myshopify.com',
        revoke_session_id: 1,
      })
    );
  });
});

describe('SAML login', () => {
  it('carries the pending Shopify install redirect to the SSO route', () => {
    const redirectUrl = `settings/integrations/shopify?shopify_pending_install=${'a'.repeat(32)}`;

    expect(Login.computed.samlLoginRoute.call({ redirectUrl })).toEqual({
      name: 'sso_login',
      query: { redirect_url: redirectUrl },
    });
  });
});

describe('Shopify signup and password recovery', () => {
  it('does not show signup for a pending Shopify installation when public signup is disabled', () => {
    window.chatwootConfig = { signupEnabled: 'false' };

    expect(
      Login.computed.showSignupLink.call({
        signupRoute: {
          name: 'auth_signup',
          query: { shopify_pending_install: 'pending-token' },
        },
      })
    ).toBe(false);
  });

  it('carries the Shopify billing redirect to password recovery', () => {
    const planRedirect = 'settings/billing?plan_handle=growth';
    const route = Login.computed.resetPasswordRoute.call({
      redirectUrl: planRedirect,
      ssoAccountId: '42',
    });
    expect(route).toEqual({
      name: 'auth_reset_password',
      query: { redirect_url: planRedirect, sso_account_id: '42' },
    });
    const resetRoute = routes.find(item => item.name === 'auth_reset_password');
    const props = resetRoute.props(route);
    expect(props).toEqual({ redirectUrl: planRedirect, ssoAccountId: '42' });
    expect(
      getLoginRedirectURL({
        ...props,
        user: { account_id: 1, accounts: [{ id: 1 }, { id: 42 }] },
      })
    ).toBe('/app/accounts/42/settings/billing?plan_handle=growth');
  });

  it('carries a pending install redirect to email verification', async () => {
    const pendingInstallRedirect = `settings/integrations/shopify?shopify_pending_install=${'a'.repeat(32)}`;
    const router = { push: vi.fn() };
    const context = {
      email: '',
      credentials: {
        email: 'john@example.com',
        password: 'Password1!',
      },
      ssoAuthToken: '',
      ssoAccountId: '',
      ssoConversationId: '',
      redirectUrl: pendingInstallRedirect,
      loginApi: { showLoading: false, hasErrored: false },
      $router: router,
      handleImpersonation: vi.fn(),
      showAlertMessage: vi.fn(),
      $t: key => key,
    };
    login.mockRejectedValueOnce({ errorCode: 'user_not_confirmed' });

    Login.methods.submitLogin.call(context);
    await Promise.resolve();
    await Promise.resolve();

    expect(router.push).toHaveBeenCalledWith({
      name: 'auth_verify_email',
      state: {
        email: 'john@example.com',
        redirectUrl: pendingInstallRedirect,
      },
    });
  });
});
