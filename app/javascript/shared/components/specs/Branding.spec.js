import { shallowMount } from '@vue/test-utils';

vi.mock('shared/composables/useBranding', () => ({
  useBranding: () => ({ replaceInstallationName: text => text }),
}));

// Branding reads window.globalConfig when the module loads, so each test sets
// it first and imports a fresh copy.
const mountBranding = async globalConfig => {
  window.globalConfig = globalConfig;
  vi.resetModules();
  const { default: Branding } = await import('../Branding.vue');
  return shallowMount(Branding, {
    global: {
      mocks: {
        $t: key => key,
        $store: { getters: { 'appConfig/getReferrerHost': 'site.example' } },
      },
    },
  });
};

describe('Branding', () => {
  afterEach(() => {
    delete window.globalConfig;
  });

  it('shows the brand without a link when WIDGET_BRAND_URL is blank', async () => {
    const wrapper = await mountBranding({
      BRAND_NAME: 'TBA Chat',
      LOGO_THUMBNAIL: '/brand-assets/tba-favicon-512x512.png',
      WIDGET_BRAND_URL: '',
    });

    const mark = wrapper.find('.branding--link');
    expect(mark.exists()).toBe(true);
    expect(mark.attributes('href')).toBeUndefined();
    expect(mark.attributes('target')).toBeUndefined();
    expect(wrapper.html()).not.toContain('chatwoot.com');
  });

  it('links to the configured brand URL with the campaign parameters', async () => {
    const wrapper = await mountBranding({
      BRAND_NAME: 'TBA Chat',
      LOGO_THUMBNAIL: '/brand-assets/tba-favicon-512x512.png',
      WIDGET_BRAND_URL: 'https://brand.example/',
    });

    const href = wrapper.find('.branding--link').attributes('href');
    const url = new URL(href);
    expect(url.origin).toBe('https://brand.example');
    expect(url.searchParams.get('utm_source')).toBe('site.example');
    expect(url.searchParams.get('utm_campaign')).toBe('branding');
    expect(wrapper.find('.branding--link').attributes('target')).toBe('_blank');
  });
});
