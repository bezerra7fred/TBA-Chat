import { mount, flushPromises } from '@vue/test-utils';
import ResolveAction from '../ResolveAction.vue';

const state = vi.hoisted(() => ({
  ticketMissing: true,
  chat: {
    id: 7,
    status: 'open',
    custom_attributes: {},
    movidesk_ticket_number: null,
  },
  dispatch: vi.fn(),
  alert: vi.fn(),
  handlers: {},
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));
vi.mock('dashboard/composables', () => ({
  useAlert: state.alert,
}));
vi.mock('dashboard/composables/store', () => ({
  useStore: () => ({ dispatch: state.dispatch }),
  useStoreGetters: () => ({ getSelectedChat: { value: state.chat } }),
}));
vi.mock('dashboard/composables/emitter', () => ({
  useEmitter: vi.fn(),
}));
vi.mock('dashboard/composables/useKeyboardEvents', () => ({
  useKeyboardEvents: handlers => Object.assign(state.handlers, handlers),
}));
vi.mock('dashboard/composables/useConversationRequiredAttributes', () => ({
  useConversationRequiredAttributes: () => ({
    checkMissingAttributes: () => ({ hasMissing: false, missing: [] }),
  }),
}));
vi.mock('dashboard/composables/useTicketRequirement', () => ({
  useTicketRequirement: () => ({
    isTicketRequired: conversation =>
      state.ticketMissing && !conversation.movidesk_ticket_number,
  }),
}));

const mountAction = (ticketMissing = true) => {
  state.ticketMissing = ticketMissing;
  return mount(ResolveAction, {
    global: {
      stubs: {
        ButtonGroup: { template: '<div><slot /></div>' },
        Button: {
          name: 'Button',
          props: ['label', 'disabled', 'isLoading'],
          template:
            '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        WootDropdownItem: true,
        WootDropdownMenu: true,
        ConversationResolveAttributesModal: true,
      },
    },
  });
};

describe('ResolveAction with the ticket rule', () => {
  beforeEach(() => {
    state.dispatch.mockReset();
    state.dispatch.mockResolvedValue();
    state.alert.mockReset();
    state.handlers = {};
  });

  it('disables the resolve button while the conversation has no ticket', () => {
    const wrapper = mountAction(true);
    const resolveButton = wrapper.get('button[disabled]');

    expect(resolveButton.text()).toBe('CONVERSATION.HEADER.RESOLVE_ACTION');
  });

  it('explains the block when the keyboard shortcut still reaches the handler', async () => {
    mountAction(true);

    await state.handlers['Alt+KeyE'].action({ preventDefault: vi.fn() });

    expect(state.alert).toHaveBeenCalledWith(
      'CONVERSATION.TICKET_REQUIRED.RESOLVE_BLOCKED'
    );
    expect(state.dispatch).not.toHaveBeenCalled();
  });

  it('resolves normally once the conversation has a ticket', async () => {
    const wrapper = mountAction(false);
    const resolveButton = wrapper.get('button');

    expect(resolveButton.attributes('disabled')).toBeUndefined();
    await resolveButton.trigger('click');
    await flushPromises();

    expect(state.dispatch).toHaveBeenCalledWith(
      'toggleStatus',
      expect.objectContaining({
        conversationId: 7,
        status: 'resolved',
      })
    );
    expect(state.alert).toHaveBeenCalledWith('CONVERSATION.CHANGE_STATUS');
  });
});
