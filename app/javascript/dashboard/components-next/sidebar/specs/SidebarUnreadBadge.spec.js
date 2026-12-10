import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { withFullI18n } from 'test-i18n';
import SidebarUnreadBadge from '../SidebarUnreadBadge.vue';

withFullI18n('pt_BR');

const mountBadge = props =>
  mount(SidebarUnreadBadge, { props: { unit: 'messages', ...props } });

const badge = wrapper => wrapper.find('[data-test-id="sidebar-unread-badge"]');

describe('SidebarUnreadBadge', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete window.matchMedia;
  });

  it('renders the approved red-600 badge with white text', () => {
    const wrapper = mountBadge({ count: 6 });

    expect(badge(wrapper).classes()).toContain('bg-[#DC2626]');
    expect(badge(wrapper).classes()).toContain('text-white');
    expect(badge(wrapper).text()).toBe('6');
  });

  it('hides zero and null counts', () => {
    expect(badge(mountBadge({ count: 0 })).exists()).toBe(false);
    expect(badge(mountBadge({ count: null })).exists()).toBe(false);
  });

  it('caps the display at 99+ but keeps the real number in the label', () => {
    const wrapper = mountBadge({ count: 120 });

    expect(badge(wrapper).text()).toBe('99+');
    expect(badge(wrapper).attributes('aria-label')).toBe(
      '120 mensagens não lidas'
    );
  });

  it('uses singular and plural labels', () => {
    expect(badge(mountBadge({ count: 1 })).attributes('aria-label')).toBe(
      '1 mensagem não lida'
    );
    expect(badge(mountBadge({ count: 6 })).attributes('aria-label')).toBe(
      '6 mensagens não lidas'
    );
  });

  it('does not label conversation counts as messages', () => {
    const wrapper = mountBadge({ count: 3, unit: 'conversations' });

    expect(badge(wrapper).attributes('aria-label')).toBeUndefined();
  });

  it('does not animate on mount', () => {
    const wrapper = mountBadge({ count: 6 });

    expect(badge(wrapper).classes()).not.toContain('unread-badge-pulse');
  });

  it('does not animate for the first count that arrives after mount', async () => {
    const wrapper = mountBadge({ count: 0 });

    await wrapper.setProps({ count: 6 });

    expect(badge(wrapper).classes()).not.toContain('unread-badge-pulse');
  });

  it('pulses once when the count increases and stops by itself', async () => {
    vi.useFakeTimers();
    const wrapper = mountBadge({ count: 0 });
    await wrapper.setProps({ count: 6 });

    await wrapper.setProps({ count: 7 });
    expect(badge(wrapper).classes()).toContain('unread-badge-pulse');

    vi.advanceTimersByTime(520);
    await nextTick();
    expect(badge(wrapper).classes()).not.toContain('unread-badge-pulse');
  });

  it('does not animate when the count drops', async () => {
    const wrapper = mountBadge({ count: 0 });
    await wrapper.setProps({ count: 6 });

    await wrapper.setProps({ count: 2 });

    expect(badge(wrapper).classes()).not.toContain('unread-badge-pulse');
  });

  it('keeps the red badge but skips the pulse with reduced motion', async () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const wrapper = mountBadge({ count: 0 });
    await wrapper.setProps({ count: 6 });

    await wrapper.setProps({ count: 7 });

    expect(badge(wrapper).classes()).toContain('bg-[#DC2626]');
    expect(badge(wrapper).classes()).not.toContain('unread-badge-pulse');
  });
});
