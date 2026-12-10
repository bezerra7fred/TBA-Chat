import { shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useNotebookStore } from 'dashboard/stores/notebook';
import { useRemindersStore } from 'dashboard/stores/reminders';
import Sidebar from '../Sidebar.vue';

const unreadState = vi.hoisted(() => ({
  enabledFlags: new Set(),
  messagesReady: true,
  messages: {
    all: 6,
    inbox: 6,
    label: 5,
    team: 5,
    mentions: 2,
    participating: 3,
    unattended: 4,
    folder: 6,
    groups: 8,
  },
}));

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  const messageGetter = key => {
    if (!unreadState.messagesReady) return () => null;

    return () => unreadState.messages[key];
  };
  const values = {
    getCurrentAccountId: 1,
    getCurrentUserID: 1,
    getCurrentUser: { id: 1, accounts: [] },
    'conversationStats/getStats': { groupsCount: 4 },
    'accounts/isRTL': false,
    'accounts/isFeatureEnabledonAccount': (accountId, flag) =>
      unreadState.enabledFlags.has(flag),
    'sidebarSortPreferences/getSectionSort': () => null,
    'conversationUnreadCounts/getAllUnreadCount': 3,
  };
  const perIdMessage = name => ref(messageGetter(name));
  return {
    useMapGetter: key => {
      if (key === 'conversationUnreadCounts/getAllMessageCount') {
        return ref(unreadState.messagesReady ? unreadState.messages.all : null);
      }
      if (key === 'conversationUnreadCounts/getInboxMessageCount') {
        return perIdMessage('inbox');
      }
      if (key === 'conversationUnreadCounts/getLabelMessageCount') {
        return perIdMessage('label');
      }
      if (key === 'conversationUnreadCounts/getTeamMessageCount') {
        return perIdMessage('team');
      }
      if (key === 'conversationUnreadCounts/getFolderMessageCount') {
        return perIdMessage('folder');
      }
      if (key === 'conversationUnreadCounts/getMentionsMessageCount') {
        return ref(
          unreadState.messagesReady ? unreadState.messages.mentions : null
        );
      }
      if (key === 'conversationUnreadCounts/getParticipatingMessageCount') {
        return ref(
          unreadState.messagesReady ? unreadState.messages.participating : null
        );
      }
      if (key === 'conversationUnreadCounts/getUnattendedMessageCount') {
        return ref(
          unreadState.messagesReady ? unreadState.messages.unattended : null
        );
      }
      if (key === 'conversationUnreadCounts/getGroupsMessageCount') {
        return ref(
          unreadState.messagesReady ? unreadState.messages.groups : null
        );
      }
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
    'badgeUnit',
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

const conversationChildren = wrapper =>
  groups(wrapper)
    .find(group => group.props('name') === 'Conversation')
    .props('children');

const childByName = (wrapper, name) =>
  conversationChildren(wrapper).find(child => child.name === name);

describe('Sidebar', () => {
  afterEach(() => {
    unreadState.enabledFlags = new Set();
    unreadState.messagesReady = true;
  });

  it('orders the personal sections and hides the notifications inbox', () => {
    const items = groups(mountSidebar());
    const names = items.map(item => item.props('name'));

    expect(names.slice(0, 5)).toEqual([
      'Reminders',
      'Notebook',
      'Conversation',
      'MsTeams',
      'Email',
    ]);
    expect(items[0].props()).toMatchObject({
      name: 'Reminders',
      label: 'REMINDERS.TITLE',
      icon: 'i-lucide-bell-ring',
    });
    // An action, not a route: no URL is added.
    expect(items[0].props('to')).toBeUndefined();
    expect(items[0].props('action')).toEqual(expect.any(Function));
    expect(items[1].props()).toMatchObject({
      name: 'Notebook',
      label: 'NOTEBOOK.TITLE',
      icon: 'i-lucide-notebook-pen',
    });
    expect(items[1].props('to')).toBeUndefined();
    expect(items[1].props('action')).toEqual(expect.any(Function));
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
      badgeUnit: 'conversations',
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
      badgeUnit: 'conversations',
      activeOn: ['conversation_groups', 'conversation_through_groups'],
    });
    expect(groupsItem.to).toMatchObject({ name: 'conversation_groups' });
  });

  it('lists Tickets right after Outlook', () => {
    const wrapper = mountSidebar();
    const items = groups(wrapper);
    const names = items.map(item => item.props('name'));
    const tickets = items[names.indexOf('Tickets')];

    expect(names.indexOf('Tickets')).toBe(names.indexOf('Email') + 1);
    expect(tickets.props()).toMatchObject({
      label: 'SIDEBAR.TICKETS',
      icon: 'i-lucide-ticket',
      activeOn: ['movidesk_tickets'],
    });
    expect(tickets.props('to')).toMatchObject({ name: 'movidesk_tickets' });
  });

  describe('message badges', () => {
    it('keeps conversation counts and the conversation unit while the flag is off', () => {
      const wrapper = mountSidebar();
      const all = childByName(wrapper, 'All');

      expect(all).toMatchObject({
        badgeCount: 3,
        badgeUnit: 'conversations',
      });
    });

    it('reads the message counters and labels them as messages when the flag is on', () => {
      unreadState.enabledFlags = new Set(['unread_message_badges']);
      const wrapper = mountSidebar();

      expect(childByName(wrapper, 'All')).toMatchObject({
        badgeCount: 6,
        badgeUnit: 'messages',
      });
      // Groups resolve to the message counter too, so every row speaks the same unit.
      expect(childByName(wrapper, 'Groups')).toMatchObject({
        badgeCount: 8,
        badgeUnit: 'messages',
      });
    });

    it('hides the badge instead of falling back when the counters are not ready', () => {
      unreadState.enabledFlags = new Set(['unread_message_badges']);
      unreadState.messagesReady = false;
      const wrapper = mountSidebar();

      expect(childByName(wrapper, 'All')).toMatchObject({
        badgeCount: null,
        badgeUnit: 'messages',
      });
      expect(childByName(wrapper, 'Groups')).toMatchObject({
        badgeCount: null,
        badgeUnit: 'messages',
      });
    });

    it('uses the message counters for the filtered items', () => {
      unreadState.enabledFlags = new Set([
        'conversation_unread_counts',
        'unread_message_badges',
        'unread_count_for_filters',
      ]);
      const wrapper = mountSidebar();

      expect(childByName(wrapper, 'Mentions').badgeCount).toBe(2);
      expect(childByName(wrapper, 'Participating').badgeCount).toBe(3);
      expect(childByName(wrapper, 'Unattended').badgeCount).toBe(4);
    });
  });
});
