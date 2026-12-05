import { shallowMount } from '@vue/test-utils';
import enSignup from 'dashboard/i18n/locale/en/signup.json';
import ptBrSignup from 'dashboard/i18n/locale/pt_BR/signup.json';
import SignupForm from '../Form.vue';

const globalConfig = { value: {} };

vi.mock('vuex', () => ({
  useStore: () => ({
    getters: {
      get 'globalConfig/get'() {
        return globalConfig.value;
      },
    },
  }),
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key, params = {}) =>
      key === 'REGISTER.TERMS_ACCEPT'
        ? enSignup.REGISTER.TERMS_ACCEPT.replace(
            /\{(\w+)\}/g,
            (_match, name) => params[name]
          )
        : key,
  }),
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('dashboard/composables', () => ({ useAlert: vi.fn() }));
vi.mock('../../../../../../api/auth', () => ({ register: vi.fn() }));

const mountForm = config => {
  globalConfig.value = config;
  window.chatwootConfig = {};
  return shallowMount(SignupForm, {
    global: { mocks: { $t: key => key } },
  });
};

describe('Signup form legal links', () => {
  afterEach(() => {
    delete window.chatwootConfig;
  });

  it('hides the acceptance line while TERMS_URL or PRIVACY_URL is blank', () => {
    expect(mountForm({}).find('p').exists()).toBe(false);
    expect(
      mountForm({ termsURL: 'https://tba.example/termos', privacyURL: '' })
        .find('p')
        .exists()
    ).toBe(false);
  });

  it('links the configured terms and privacy URLs', () => {
    const wrapper = mountForm({
      termsURL: 'https://tba.example/termos',
      privacyURL: 'https://tba.example/privacidade',
    });

    const links = wrapper.findAll('p a');
    expect(links.map(link => link.attributes('href'))).toEqual([
      'https://tba.example/termos',
      'https://tba.example/privacidade',
    ]);
    expect(wrapper.html()).not.toContain('chatwoot.com');
  });

  it('keeps placeholders instead of Chatwoot addresses in the translations', () => {
    [enSignup, ptBrSignup].forEach(locale => {
      expect(locale.REGISTER.TERMS_ACCEPT).toContain('{termsURL}');
      expect(locale.REGISTER.TERMS_ACCEPT).toContain('{privacyURL}');
      expect(locale.REGISTER.TERMS_ACCEPT).not.toContain('chatwoot.com');
    });
  });
});
