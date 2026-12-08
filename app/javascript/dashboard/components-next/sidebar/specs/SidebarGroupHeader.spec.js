import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import SidebarGroupHeader from '../SidebarGroupHeader.vue';

vi.mock('dashboard/composables/store.js', () => ({
  useMapGetter: () => ref(undefined),
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({ resolve: () => ({ href: '/app/accounts/1/email' }) }),
}));

const mountHeader = props =>
  mount(SidebarGroupHeader, {
    props: { label: 'Outlook', to: { name: 'email_view' }, ...props },
    global: { stubs: { Icon: true } },
  });

describe('SidebarGroupHeader', () => {
  it('shows a plain badge count for items without a Vuex getter', () => {
    const badge = mountHeader({ badgeCount: 120 }).find(
      '[data-test-id="sidebar-unread-badge"]'
    );

    expect(badge.exists()).toBe(true);
    expect(badge.text()).toBe('99+');
  });

  it('hides the badge when there is nothing unread', () => {
    expect(
      mountHeader({ badgeCount: 0 })
        .find('[data-test-id="sidebar-unread-badge"]')
        .exists()
    ).toBe(false);
  });

  it('leaves the keyboard to the native link when there is a route', async () => {
    const wrapper = mountHeader();
    const link = wrapper.find('a');

    expect(link.attributes('tabindex')).toBeUndefined();
    await link.trigger('keydown', { key: 'Enter' });

    expect(wrapper.emitted('toggle')).toBeUndefined();
  });

  it('is focusable and toggles from the keyboard without a route', async () => {
    const wrapper = mountHeader({ to: '' });
    const header = wrapper.find('[role="button"]');

    expect(header.element.tagName).toBe('DIV');
    expect(header.attributes('tabindex')).toBe('0');
    await header.trigger('keydown', { key: 'Enter' });
    await header.trigger('keydown', { key: ' ' });

    expect(wrapper.emitted('toggle')).toHaveLength(2);
  });
});
