import { mount } from '@vue/test-utils';
import FeaturePlaceholder from '../FeaturePlaceholder.vue';

describe('empty state shortcut modifiers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Win32', 'Ctrl'],
    ['Linux x86_64', 'Ctrl'],
    ['MacIntel', '⌘'],
  ])('uses the shared platform modifier on %s', (platform, modifier) => {
    vi.stubGlobal('navigator', { platform });
    const wrapper = mount(FeaturePlaceholder);
    expect(wrapper.text()).toContain(modifier);
    expect(wrapper.text()).toContain('K');
    expect(wrapper.text()).toContain('/');
    if (modifier === 'Ctrl') expect(wrapper.text()).not.toContain('⌘');
    wrapper.unmount();
  });

  it('supports userAgentData through the shared helper', () => {
    vi.stubGlobal('navigator', {
      platform: '',
      userAgentData: { platform: 'macOS' },
    });
    const wrapper = mount(FeaturePlaceholder);
    expect(wrapper.text()).toContain('⌘');
    wrapper.unmount();
  });
});
