import { mount, flushPromises } from '@vue/test-utils';
import { nextTick, ref } from 'vue';
import ConversationTicketLink from '../ConversationTicketLink.vue';

const { update, dispatch } = vi.hoisted(() => ({
  update: vi.fn(),
  dispatch: vi.fn(),
}));

const belowMd = ref(false);

vi.mock('dashboard/api/conversations', () => ({ default: { update } }));
vi.mock('dashboard/composables/store', async importOriginal => ({
  ...(await importOriginal()),
  useStore: () => ({ dispatch }),
  useMapGetter: () => ref(false),
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));
vi.mock('@vueuse/core', async importOriginal => ({
  ...(await importOriginal()),
  useBreakpoints: () => ({ smaller: () => belowMd }),
}));

describe('ConversationTicketLink', () => {
  let wrapper;
  const originalChatwootConfig = window.chatwootConfig;

  const mountLink = props => {
    wrapper = mount(ConversationTicketLink, {
      props: { conversationId: 7, ticketNumber: null, ...props },
      global: { stubs: { teleport: true } },
      attachTo: document.body,
    });
    return wrapper;
  };

  const trigger = () => wrapper.get('button[aria-haspopup="dialog"]');

  const openPanel = async () => {
    await trigger().trigger('click');
    await flushPromises();
    await nextTick();
  };

  const panel = () => wrapper.find('form');

  const buttonByText = text =>
    wrapper.findAll('button').find(button => button.text().includes(text));

  beforeEach(() => {
    window.chatwootConfig = {
      movideskBaseURL: 'https://movidesk.example.com/',
    };
    update.mockResolvedValue({
      data: { id: 7, movidesk_ticket_number: 'MD-123', updated_at: 2 },
    });
  });

  afterEach(() => {
    wrapper?.unmount();
    document.body.innerHTML = '';
    vi.clearAllMocks();
    if (originalChatwootConfig === undefined) {
      delete window.chatwootConfig;
    } else {
      window.chatwootConfig = originalChatwootConfig;
    }
  });

  it('links the stored ticket to Movidesk in a new tab', () => {
    mountLink({ ticketNumber: 'MD-123' });

    const link = wrapper.get('a[target="_blank"]');
    expect(link.attributes('href')).toBe(
      'https://movidesk.example.com/Ticket/Edit/MD-123'
    );
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(link.text()).toContain('MD-123');
    expect(trigger().attributes('aria-label')).toBe(
      'CONVERSATION.MOVIDESK_TICKET.EDIT'
    );
  });

  it('opens the panel from the header and focuses the field', async () => {
    mountLink();
    expect(trigger().attributes('aria-expanded')).toBe('false');

    await openPanel();

    expect(panel().exists()).toBe(true);
    expect(trigger().attributes('aria-expanded')).toBe('true');
    expect(trigger().attributes('aria-controls')).toBe(
      panel().attributes('id')
    );
    expect(document.activeElement).toBe(wrapper.get('input').element);
  });

  it('saves a new ticket and closes the panel', async () => {
    mountLink();
    await openPanel();

    await wrapper.get('input').setValue('MD-123');
    await panel().trigger('submit');
    await flushPromises();

    expect(update).toHaveBeenCalledWith(7, {
      movidesk_ticket_number: 'MD-123',
    });
    expect(dispatch).toHaveBeenCalledWith('updateConversation', {
      id: 7,
      movidesk_ticket_number: 'MD-123',
      updated_at: 2,
    });
    expect(panel().exists()).toBe(false);
  });

  it('removes the link with null and closes the panel', async () => {
    update.mockResolvedValue({ data: { id: 7, movidesk_ticket_number: null } });
    mountLink({ ticketNumber: 'MD-100' });
    await openPanel();

    await buttonByText('CONVERSATION.MOVIDESK_TICKET.REMOVE').trigger('click');
    await flushPromises();

    expect(update).toHaveBeenCalledWith(7, { movidesk_ticket_number: null });
    expect(panel().exists()).toBe(false);
  });

  it('rejects values with spaces or over 32 characters without a request', async () => {
    mountLink();
    await openPanel();
    await wrapper.get('input').setValue('MD 123');
    await panel().trigger('submit');

    expect(update).not.toHaveBeenCalled();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.INVALID'
    );

    await wrapper.get('input').setValue('x'.repeat(33));
    await panel().trigger('submit');
    expect(update).not.toHaveBeenCalled();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.INVALID'
    );
  });

  it('shows an error instead of unlinking when the field is empty', async () => {
    mountLink({ ticketNumber: 'MD-100' });
    await openPanel();

    await wrapper.get('input').setValue('');
    await panel().trigger('submit');
    await flushPromises();

    expect(update).not.toHaveBeenCalled();
    expect(panel().exists()).toBe(true);
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.INVALID'
    );
  });

  it('returns focus to the trigger after Cancel', async () => {
    mountLink();
    await openPanel();

    await buttonByText('CONVERSATION.MOVIDESK_TICKET.CANCEL').trigger('click');
    await flushPromises();

    expect(panel().exists()).toBe(false);
    expect(document.activeElement).toBe(trigger().element);
  });

  it('gives the mobile action buttons a 44px target', async () => {
    mountLink({ ticketNumber: 'MD-100' });
    await openPanel();

    ['REMOVE', 'CANCEL', 'SAVE'].forEach(action => {
      expect(
        buttonByText(`CONVERSATION.MOVIDESK_TICKET.${action}`).classes()
      ).toContain('max-md:!h-11');
    });
  });

  it('keeps the panel open and announces a failed save', async () => {
    update.mockRejectedValueOnce(new Error('network'));
    mountLink();
    await openPanel();

    await wrapper.get('input').setValue('MD-123');
    await panel().trigger('submit');
    await flushPromises();

    expect(panel().exists()).toBe(true);
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.SAVE_ERROR'
    );
    expect(wrapper.get('input').element.value).toBe('MD-123');
  });

  it('closes on Escape without saving and restores the stored value', async () => {
    mountLink({ ticketNumber: 'MD-100' });
    await openPanel();
    const input = wrapper.get('input');
    await input.setValue('MD-123');

    input.element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    await flushPromises();

    expect(panel().exists()).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger().element);

    await openPanel();
    expect(wrapper.get('input').element.value).toBe('MD-100');
  });

  it('drops the link when the configured base URL is not https', () => {
    // eslint-disable-next-line no-script-url
    window.chatwootConfig = { movideskBaseURL: 'javascript:alert(1)' };
    mountLink({ ticketNumber: 'MD-123' });

    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('MD-123');
  });

  it('keeps a legacy invalid number visible without a link', () => {
    mountLink({ ticketNumber: 'MD 123 with spaces in the middle' });

    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('MD 123 with spaces');
    expect(trigger().attributes('aria-label')).toBe(
      'CONVERSATION.MOVIDESK_TICKET.EDIT'
    );
  });
});
