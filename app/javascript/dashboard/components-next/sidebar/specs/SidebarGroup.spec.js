import { mount } from '@vue/test-utils';
import { ref } from 'vue';
import SidebarGroup from '../SidebarGroup.vue';

const push = vi.fn();
const setExpandedItem = vi.fn();
const isCollapsed = ref(false);

vi.mock('../provider', () => ({
  useSidebarContext: () => ({
    expandedItem: ref(null),
    setExpandedItem,
    resolvePath: () => '/',
    resolvePermissions: () => [],
    resolveFeatureFlag: () => '',
    isAllowed: () => true,
    isCollapsed,
    isResizing: ref(false),
  }),
  usePopoverState: () => ({
    activePopover: ref(null),
    setActivePopover: vi.fn(),
    closeActivePopover: vi.fn(),
    scheduleClose: vi.fn(),
    cancelClose: vi.fn(),
  }),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/app/accounts/1/dashboard', name: 'home' }),
  useRouter: () => ({
    push,
    resolve: () => ({ href: '/app/accounts/1/inbox-view' }),
  }),
}));

vi.mock('dashboard/composables/store.js', async () => {
  const { ref: vueRef } = await import('vue');
  return { useMapGetter: () => vueRef(undefined) };
});

const PolicyStub = {
  props: ['as', 'permissions', 'featureFlag'],
  template: '<li><slot /></li>',
};

const mountGroup = props =>
  mount(SidebarGroup, {
    props: { name: 'Notebook', label: 'Bloco de Notas', ...props },
    global: {
      stubs: {
        Icon: true,
        Policy: PolicyStub,
        SidebarCollapsedPopover: true,
        RouterLink: { props: ['to'], template: '<a><slot /></a>' },
      },
    },
  });

describe('SidebarGroup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isCollapsed.value = false;
  });

  describe('with an action instead of a route', () => {
    it('runs the action on click without navigating or expanding', async () => {
      const action = vi.fn();
      const wrapper = mountGroup({ action });

      await wrapper.find('[role="button"]').trigger('click');

      expect(action).toHaveBeenCalledTimes(1);
      expect(push).not.toHaveBeenCalled();
      expect(setExpandedItem).not.toHaveBeenCalled();
    });

    it('is focusable and runs the action from the keyboard', async () => {
      const action = vi.fn();
      const wrapper = mountGroup({ action });
      const header = wrapper.find('[role="button"]');

      expect(header.attributes('tabindex')).toBe('0');
      expect(header.attributes('title')).toBe('Bloco de Notas');

      await header.trigger('keydown', { key: 'Enter' });
      await header.trigger('keydown', { key: ' ' });

      expect(action).toHaveBeenCalledTimes(2);
    });

    it('runs the action from the collapsed icon button', async () => {
      isCollapsed.value = true;
      const action = vi.fn();
      const wrapper = mountGroup({ action });
      const button = wrapper.find('button');

      expect(button.attributes('aria-label')).toBe('Bloco de Notas');
      await button.trigger('click');

      expect(action).toHaveBeenCalledTimes(1);
      expect(push).not.toHaveBeenCalled();
    });
  });

  it('still navigates for an item with a route', async () => {
    const to = { name: 'inbox_view' };
    const wrapper = mountGroup({ name: 'Inbox', label: 'Inbox', to });

    await wrapper.find('[role="button"]').trigger('click');

    expect(push).toHaveBeenCalledWith(to);
    expect(setExpandedItem).toHaveBeenCalledWith('Inbox');
  });
});
