import { shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useNotebookStore } from 'dashboard/stores/notebook';
import { useRemindersStore } from 'dashboard/stores/reminders';
import Sidebar from '../Sidebar.vue';

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  const values = {
    getCurrentAccountId: 1,
    getCurrentUserID: 1,
    getCurrentUser: { id: 1, accounts: [] },
    'conversationStats/getStats': { groupsCount: 4 },
    'accounts/isRTL': false,
    'accounts/isFeatureEnabledonAccount': () => false,
    'sidebarSortPreferences/getSectionSort': () => null,
  };
  return {
    useMapGetter: key => {
      if (key in values) return ref(values[key]);
      // Per-item counters are functions; lists and totals are plain values.
      if (/\/get(Inbox|Label|Team|Folder)UnreadCount$/.test(key)) {
        return ref(() => 0);
      }
      if (/UnreadCount$/.test(key)) return ref(0);
      return ref([]);
    },
  };
});

vi.mock('vuex', () => ({ useStore: () => ({ dispatch: vi.fn() }) }));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

vi.mock('dashboard/composables/useAccount', () => ({
  useAccount: () => ({ accountScopedRoute: name => ({ name, params: {} }) }),
}));

vi.mock('dashboard/composables/utils/useKbd', () => ({
  useKbd: () => 'Ctrl K',
}));

vi.mock('../useSidebarKeyboardShortcuts', () => ({
  useSidebarKeyboardShortcuts: () => {},
}));

vi.mock('../provider', async () => {
  const { ref, computed } = await import('vue');
  return {
    provideSidebarContext: () => {},
    useSidebarContext: () => ({}),
    usePopoverState: () => ({}),
    useSidebarResize: () => {
      const sidebarWidth = ref(200);
      return {
        sidebarWidth,
        isCollapsed: computed(() => sidebarWidth.value < 160),
        setSidebarWidth: () => {},
        saveWidth: () => {},
        snapToCollapsed: () => {},
        snapToExpanded: () => {},
        MIN_WIDTH: 56,
        MAX_WIDTH: 640,
        COLLAPSED_THRESHOLD: 160,
      };
    },
  };
});

const msTeamsBadge = vi.hoisted(() => ({
  unreadCount: 3,
  startBadgePolling: vi.fn(),
  stopBadgePolling: vi.fn(),
}));

vi.mock('dashboard/stores/msTeams', () => ({
  useMsTeamsStore: () => msTeamsBadge,
}));

vi.mock('dashboard/stores/email', () => ({
  useEmailStore: () => ({
    unreadCount: 0,
    startBadgePolling: () => {},
    stopBadgePolling: () => {},
  }),
}));

vi.mock('dashboard/helper/themeHelper', () => ({
  isDarkMode: false,
  syncThemeState: () => {},
  toggleColorTheme: () => {},
}));

vi.mock('dashboard/helper/permissionsHelper', () => ({
  getUserPermissions: () => [],
  hasPortalManagementAccess: () => false,
}));

vi.mock(
  'dashboard/components-next/NewConversation/ComposeConversation.vue',
  () => ({ default: { template: '<div />' } })
);
vi.mock('../SidebarProfileMenu.vue', () => ({
  default: { template: '<div />' },
}));
vi.mock('../SidebarAccountSwitcher.vue', () => ({
  default: { template: '<div />' },
}));

// Only the menu order and the item contract matter here.
const SidebarGroupStub = {
  name: 'SidebarGroup',
  inheritAttrs: false,
  props: [
    'name',
    'label',
    'icon',
    'to',
    'action',
    'activeOn',
    'badgeCount',
    'children',
  ],
  template: '<li />',
};

const groups = wrapper => wrapper.findAllComponents({ name: 'SidebarGroup' });

const mountSidebar = props => {
  const pinia = createPinia();
  setActivePinia(pinia);
  return shallowMount(Sidebar, {
    props,
    global: {
      plugins: [pinia],
      stubs: { RouterLink: true, SidebarGroup: SidebarGroupStub },
    },
  });
};

describe('Sidebar', () => {
  it('orders the personal sections and hides the notifications inbox', () => {
    const items = groups(mountSidebar());
    const names = items.map(item => item.props('name'));

    expect(names.slice(0, 5)).toEqual([
      'Reminders',
      'Conversation',
      'MsTeams',
      'Email',
      'Notebook',
    ]);
    expect(items[0].props()).toMatchObject({
      name: 'Reminders',
      label: 'REMINDERS.TITLE',
      icon: 'i-lucide-bell-ring',
    });
    // An action, not a route: no URL is added.
    expect(items[0].props('to')).toBeUndefined();
    expect(items[0].props('action')).toEqual(expect.any(Function));
    expect(items[4].props()).toMatchObject({
      name: 'Notebook',
      label: 'NOTEBOOK.TITLE',
      icon: 'i-lucide-notebook-pen',
    });
    expect(items[4].props('to')).toBeUndefined();
    expect(items[4].props('action')).toEqual(expect.any(Function));
    // The notifications inbox stays reachable by URL but has no menu entry.
    expect(names).not.toContain('Inbox');
    expect(items.some(item => item.props('to')?.name === 'inbox_view')).toBe(
      false
    );
  });

  it('opens the notebook window and closes the mobile menu', () => {
    const wrapper = mountSidebar({ isMobileSidebarOpen: true });
    const notebook = useNotebookStore();
    const item = groups(wrapper).find(
      group => group.props('name') === 'Notebook'
    );

    item.props('action')();
    item.props('action')();

    // Opening twice keeps a single open window instead of closing it.
    expect(notebook.isOpen).toBe(true);
    expect(notebook.showRequest).toBe(2);
    expect(wrapper.emitted('closeMobileSidebar')).toHaveLength(2);
  });

  it('opens the reminders panel and closes the mobile menu', () => {
    const wrapper = mountSidebar({ isMobileSidebarOpen: true });
    const reminders = useRemindersStore();
    const item = groups(wrapper).find(
      group => group.props('name') === 'Reminders'
    );

    item.props('action')();
    item.props('action')();

    expect(reminders.isOpen).toBe(true);
    expect(reminders.showRequest).toBe(2);
    expect(wrapper.emitted('closeMobileSidebar')).toHaveLength(2);
  });

  it('lists personal Teams right before Outlook, with its unread badge', () => {
    msTeamsBadge.startBadgePolling.mockClear();
    msTeamsBadge.stopBadgePolling.mockClear();
    const wrapper = mountSidebar();
    const names = groups(wrapper).map(item => item.props('name'));
    const teams = groups(wrapper)[names.indexOf('MsTeams')];

    expect(names.indexOf('MsTeams')).toBe(names.indexOf('Email') - 1);
    expect(teams.props()).toMatchObject({
      label: 'MS_TEAMS.SIDEBAR',
      icon: 'i-lucide-messages-square',
      activeOn: ['ms_teams_view'],
      badgeCount: 3,
    });
    expect(teams.props('to')).toMatchObject({ name: 'ms_teams_view' });
    expect(msTeamsBadge.startBadgePolling).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    expect(msTeamsBadge.stopBadgePolling).toHaveBeenCalledTimes(1);
  });

  it('puts Groups right after All in the WhatsApp section', () => {
    const wrapper = mountSidebar();
    const conversation = groups(wrapper).find(
      item => item.props('name') === 'Conversation'
    );
    const children = conversation.props('children');
    const labels = children.map(child => child.label);
    const groupsItem = children.find(child => child.name === 'Groups');

    expect(labels.indexOf('SIDEBAR.GROUPS')).toBe(
      labels.indexOf('SIDEBAR.ALL_CONVERSATIONS') + 1
    );
    expect(groupsItem).toMatchObject({
      label: 'SIDEBAR.GROUPS',
      icon: 'i-lucide-users',
      badgeCount: 4,
      activeOn: ['conversation_groups', 'conversation_through_groups'],
    });
    expect(groupsItem.to).toMatchObject({ name: 'conversation_groups' });
  });

  it('lists Tickets right after the notebook', () => {
    const wrapper = mountSidebar();
    const items = groups(wrapper);
    const names = items.map(item => item.props('name'));
    const tickets = items[names.indexOf('Tickets')];

    expect(names.indexOf('Tickets')).toBe(names.indexOf('Notebook') + 1);
    expect(tickets.props()).toMatchObject({
      label: 'SIDEBAR.TICKETS',
      icon: 'i-lucide-ticket',
      activeOn: ['movidesk_tickets'],
    });
    expect(tickets.props('to')).toMatchObject({ name: 'movidesk_tickets' });
  });
});
