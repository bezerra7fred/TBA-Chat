import { mount, flushPromises } from '@vue/test-utils';
import { createStore } from 'vuex';
import { useRoute } from 'vue-router';
import EmptyState from '../EmptyState.vue';

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue');
  const route = reactive({ name: 'home' });
  return { useRoute: () => route };
});
vi.mock('dashboard/composables/useAccount', () => ({
  useAccount: () => ({ accountScopedUrl: value => value }),
}));

describe('conversation empty state by permitted tab', () => {
  let store;
  let wrapper;
  beforeEach(() => {
    useRoute().name = 'home';
    store = createStore({
      state: {
        stats: {
          mineCount: 0,
          unAssignedCount: 0,
          allCount: 0,
          groupsCount: 0,
        },
        filters: { assigneeType: 'me' },
        appliedFilters: [],
        permissions: ['administrator'],
        conversations: [],
        loading: false,
      },
      getters: {
        getSelectedChat: () => ({}),
        getAllConversations: state => state.conversations,
        'inboxes/getInboxes': () => [{ id: 1 }],
        'inboxes/getUIFlags': () => ({ isFetching: false }),
        getChatListLoadingStatus: state => state.loading,
        getCurrentRole: () => 'agent',
        getCurrentAccountId: () => 1,
        getCurrentUser: state => ({
          accounts: [{ id: 1, permissions: state.permissions }],
        }),
        'conversationStats/getStats': state => state.stats,
        getChatListFilters: state => state.filters,
        getAppliedConversationFiltersV2: state => state.appliedFilters,
      },
    });
    wrapper = mount(EmptyState, {
      global: {
        plugins: [store],
        stubs: {
          OnboardingView: true,
          FeaturePlaceholder: true,
          WootLoadingState: true,
        },
      },
    });
  });
  afterEach(() => wrapper.unmount());

  it('preserves the global empty message when every tab is zero', () => {
    expect(wrapper.text()).toContain('CONVERSATION.NO_MESSAGE_1');
    expect(wrapper.get('[role="status"]').text()).toBe('');
  });

  it('announces the empty active tab and points to All without summing overlapping counts', async () => {
    store.state.stats.groupsCount = 2;
    store.state.stats.allCount = 2;
    store.state.stats.unAssignedCount = 1;
    await flushPromises();
    const status = wrapper.get('[role="status"]');
    expect(status.text()).toContain('CONVERSATION.EMPTY_STATE.EMPTY_TAB');
    expect(wrapper.vm.otherConversationTab).toMatchObject({
      key: 'all',
      count: 2,
    });
    expect(status.text()).not.toContain('CONVERSATION.NO_MESSAGE_1');
  });

  it('uses an available nonempty group tab if All has no items', async () => {
    store.state.stats.groupsCount = 2;
    await flushPromises();
    expect(wrapper.vm.otherConversationTab).toMatchObject({
      key: 'groups',
      count: 2,
    });
  });

  it('does not suggest a tab the user cannot access', async () => {
    store.state.permissions = ['conversation_unassigned_manage'];
    store.state.stats.allCount = 9;
    await flushPromises();
    expect(wrapper.vm.otherConversationTab).toBeNull();
    expect(wrapper.text()).toContain('CONVERSATION.NO_MESSAGE_1');
  });

  it('updates after the active tab changes and keeps the existing selection prompt', async () => {
    store.state.stats.allCount = 2;
    await flushPromises();
    expect(wrapper.find('[role="status"]').exists()).toBe(true);
    store.state.filters.assigneeType = 'all';
    store.state.conversations = [{ id: 1 }];
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toBe('');
    expect(wrapper.text()).toContain('CONVERSATION.SELECT_A_CONVERSATION');
  });

  it('does not apply the assignee-tab message to saved views or advanced filters', async () => {
    store.state.stats.allCount = 2;
    useRoute().name = 'folder_conversations';
    await flushPromises();
    expect(wrapper.vm.otherConversationTab).toBeNull();
    useRoute().name = 'home';
    store.state.appliedFilters = [{ attribute_key: 'status' }];
    await flushPromises();
    expect(wrapper.vm.otherConversationTab).toBeNull();
  });

  it('keeps the same live region through loading and active-tab changes', async () => {
    const status = wrapper.get('[role="status"]');
    expect(status.text()).toBe('');
    expect(status.attributes('aria-atomic')).toBe('true');
    store.state.stats.allCount = 2;
    await flushPromises();
    expect(status.text()).toContain('CONVERSATION.EMPTY_STATE.EMPTY_TAB');
    store.state.loading = true;
    await flushPromises();
    expect(wrapper.get('[role="status"]').element).toBe(status.element);
    expect(status.text()).toBe('');
    store.state.loading = false;
    await flushPromises();
    expect(wrapper.get('[role="status"]').element).toBe(status.element);
    expect(status.text()).toContain('CONVERSATION.EMPTY_STATE.EMPTY_TAB');
    store.state.filters.assigneeType = 'all';
    await flushPromises();
    expect(wrapper.get('[role="status"]').element).toBe(status.element);
    expect(status.text()).toBe('');
  });

  it('mounts the live region empty before announcing cached tab counts', async () => {
    wrapper.unmount();
    store.state.stats.allCount = 2;
    wrapper = mount(EmptyState, {
      global: {
        plugins: [store],
        stubs: {
          OnboardingView: true,
          FeaturePlaceholder: true,
          WootLoadingState: true,
        },
      },
    });
    const status = wrapper.get('[role="status"]');
    expect(status.text()).toBe('');
    await flushPromises();
    expect(wrapper.get('[role="status"]').element).toBe(status.element);
    expect(status.text()).toContain('CONVERSATION.EMPTY_STATE.EMPTY_TAB');
  });

  it('keeps the loading state ahead of empty-tab announcements', async () => {
    store.state.stats.allCount = 2;
    store.state.loading = true;
    await flushPromises();
    expect(wrapper.get('[role="status"]').text()).toBe('');
  });
});
