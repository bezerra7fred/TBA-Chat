import { shallowMount } from '@vue/test-utils';
import { compileTemplate } from '@vue/compiler-sfc';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { ref } from 'vue';
import Logo from '../Logo.vue';

const globalConfig = ref({});

vi.mock('dashboard/composables/store', () => ({
  useMapGetter: () => globalConfig,
}));

describe('Logo', () => {
  it('uses the configured logo thumbnail', () => {
    globalConfig.value = { logoThumbnail: '/brand-assets/custom.png' };
    const wrapper = shallowMount(Logo);
    expect(wrapper.find('img').attributes('src')).toBe(
      '/brand-assets/custom.png'
    );
  });

  it('falls back to the TBA favicon from public/', () => {
    globalConfig.value = {};
    const wrapper = shallowMount(Logo);
    expect(wrapper.find('img').attributes('src')).toBe(
      '/brand-assets/tba-favicon-192x192.png'
    );
  });

  it('does not turn the public fallback into a build-time import', () => {
    const source = readFileSync(resolve(__dirname, '../Logo.vue'), 'utf8');
    const template = source.match(/<template>([\s\S]*)<\/template>/)[1];
    const { code } = compileTemplate({
      source: template,
      filename: 'Logo.vue',
      id: 'logo',
      // Matches the Vite build, which turns absolute static URLs into imports.
      transformAssetUrls: { includeAbsolute: true },
    });
    expect(code).not.toMatch(/import .*brand-assets/);
  });
});
