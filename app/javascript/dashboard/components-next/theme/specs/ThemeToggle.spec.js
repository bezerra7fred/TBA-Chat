import { mount } from '@vue/test-utils';
import { withFullI18n } from 'test-i18n';
import ThemeToggle from '../ThemeToggle.vue';
import { isDarkMode, toggleColorTheme } from 'dashboard/helper/themeHelper';

vi.mock('dashboard/helper/themeHelper', async () => {
  const { ref } = await import('vue');
  return {
    isDarkMode: ref(false),
    toggleColorTheme: vi.fn(),
  };
});

withFullI18n();

const mountToggle = () =>
  mount(ThemeToggle, {
    global: { stubs: { Icon: true } },
  });

describe('ThemeToggle', () => {
  beforeEach(() => {
    isDarkMode.value = false;
    toggleColorTheme.mockClear();
  });

  it('offers to switch to the dark theme while the light theme is active', () => {
    const wrapper = mountToggle();
    expect(wrapper.attributes('aria-label')).toBe('Dark');
    expect(wrapper.attributes('aria-pressed')).toBe('false');
  });

  it('offers to switch to the light theme while the dark theme is active', () => {
    isDarkMode.value = true;
    const wrapper = mountToggle();
    expect(wrapper.attributes('aria-label')).toBe('Light');
    expect(wrapper.attributes('aria-pressed')).toBe('true');
  });

  it('changes the theme when clicked', async () => {
    const wrapper = mountToggle();
    await wrapper.trigger('click');
    expect(toggleColorTheme).toHaveBeenCalledTimes(1);
  });
});
