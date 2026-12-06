import { shallowMount } from '@vue/test-utils';
import { createStore } from 'vuex';
import { createPinia } from 'pinia';
import { emitter } from 'shared/helpers/mitt';
import { CMD_BULK_ACTION_RESOLVE_CONVERSATION } from 'dashboard/helper/commandbar/events';
import MoreActions from '../MoreActions.vue';
import BulkActions from '../conversationBulkActions/Index.vue';
import BulkUpdateActions from '../conversationBulkActions/BulkUpdateActions.vue';
import BulkAgentActions from '../conversationBulkActions/BulkAgentActions.vue';
import BulkTeamActions from '../conversationBulkActions/BulkTeamActions.vue';
import BulkLabelActions from '../conversationBulkActions/BulkLabelActions.vue';

vi.mock('dashboard/composables/usePolicy', () => ({
  usePolicy: () => ({ isFeatureFlagEnabled: () => false }),
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

const group = {
  id: 1,
  status: 'open',
  meta: { sender: { identifier: '120363012345678901@g.us' } },
};
const direct = { id: 2, status: 'open', meta: { sender: { identifier: '' } } };
const groupHint = 'CONVERSATION.HEADER.GROUP_ACTIONS_UNAVAILABLE';

const mountActions = (component, chat, props = {}) => {
  const process = vi.fn();
  const store = createStore({
    getters: {
      getSelectedChat: () => chat,
      getConversationById: () => id => [group, direct].find(c => c.id === id),
      'bulkActions/getSelectedConversationIds': () => props.conversations || [],
    },
    actions: { 'bulkActions/process': process },
  });
  const wrapper = shallowMount(component, {
    props,
    global: {
      plugins: [store, createPinia()],
      mocks: { $t: key => key },
      stubs: { 'woot-modal': true, transition: false },
      directives: { 'on-clickaway': () => {} },
    },
  });
  return { wrapper, process };
};

vi.mock('dashboard/composables/useConversationRequiredAttributes', () => ({
  useConversationRequiredAttributes: () => ({
    checkMissingAttributes: () => ({ hasMissing: false }),
  }),
}));

describe('group conversation action controls', () => {
  it('replaces the header status control with the group explanation', () => {
    const { wrapper } = mountActions(MoreActions, group);

    expect(wrapper.findComponent({ name: 'ResolveAction' }).exists()).toBe(
      false
    );
    expect(wrapper.text()).toContain(groupHint);
    wrapper.unmount();
  });

  it('keeps the header status control in a direct conversation', () => {
    const { wrapper } = mountActions(MoreActions, direct);

    expect(wrapper.findComponent({ name: 'ResolveAction' }).exists()).toBe(
      true
    );
    expect(wrapper.text()).not.toContain(groupHint);
    wrapper.unmount();
  });

  it('hides assignment and status actions when a selection includes a group', () => {
    const { wrapper, process } = mountActions(BulkActions, group, {
      conversations: [group.id, direct.id],
    });

    expect(wrapper.findComponent(BulkUpdateActions).exists()).toBe(false);
    expect(wrapper.findComponent(BulkAgentActions).exists()).toBe(false);
    expect(wrapper.findComponent(BulkTeamActions).exists()).toBe(false);
    expect(
      wrapper.findComponent(BulkLabelActions).exists(),
      wrapper.html()
    ).toBe(true);
    expect(wrapper.text()).toContain(groupHint);
    emitter.emit(CMD_BULK_ACTION_RESOLVE_CONVERSATION);
    expect(process).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('keeps assignment and status actions for a direct selection', () => {
    const { wrapper } = mountActions(BulkActions, direct, {
      conversations: [direct.id],
    });

    expect(
      wrapper.findComponent(BulkUpdateActions).exists(),
      wrapper.html()
    ).toBe(true);
    expect(wrapper.findComponent(BulkAgentActions).exists()).toBe(true);
    expect(wrapper.findComponent(BulkTeamActions).exists()).toBe(true);
    wrapper.unmount();
  });
});
