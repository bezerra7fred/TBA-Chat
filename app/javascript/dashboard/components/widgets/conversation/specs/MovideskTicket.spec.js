import { mount, flushPromises } from '@vue/test-utils';
import MovideskTicket from '../MovideskTicket.vue';

const { update, dispatch } = vi.hoisted(() => ({
  update: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock('dashboard/api/conversations', () => ({ default: { update } }));
vi.mock('dashboard/composables/store', () => ({
  useStore: () => ({ dispatch }),
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

describe('MovideskTicket', () => {
  let wrapper;
  const originalChatwootConfig = window.chatwootConfig;

  beforeEach(() => {
    window.chatwootConfig = {
      movideskBaseURL: 'https://movidesk.example.com/',
    };
    update.mockResolvedValue({
      data: { id: 7, movidesk_ticket_number: 'MD-123', updated_at: 2 },
    });
    wrapper = mount(MovideskTicket, { props: { conversationId: 7 } });
  });

  afterEach(() => {
    wrapper.unmount();
    if (originalChatwootConfig === undefined) {
      delete window.chatwootConfig;
    } else {
      window.chatwootConfig = originalChatwootConfig;
    }
  });

  it('has a labelled, discrete empty state without sending a request', async () => {
    const input = wrapper.get('input');
    expect(input.element.value).toBe('');
    expect(input.attributes('placeholder')).toBe(
      'CONVERSATION.MOVIDESK_TICKET.EMPTY'
    );
    expect(input.attributes('maxlength')).toBe('32');
    expect(wrapper.get('label').attributes('for')).toBe(input.attributes('id'));
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
    await input.trigger('blur');
    expect(update).not.toHaveBeenCalled();
  });

  it('links the stored ticket to the configured Movidesk base URL', async () => {
    await wrapper.setProps({ ticketNumber: 'MD-123' });

    const link = wrapper.get('a[target="_blank"]');
    expect(link.attributes('href')).toBe(
      'https://movidesk.example.com/Ticket/Edit/MD-123'
    );
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(link.text()).toContain('CONVERSATION.MOVIDESK_TICKET.OPEN');
  });

  it('falls back to the default base URL and encodes the ticket', async () => {
    window.chatwootConfig = {};
    await wrapper.setProps({ ticketNumber: 'MD/123' });

    expect(wrapper.get('a[target="_blank"]').attributes('href')).toBe(
      'https://tbatecnologia.movidesk.com/Ticket/Edit/MD%2F123'
    );
  });

  it('shows the number without a link when the base URL is unsafe', async () => {
    // eslint-disable-next-line no-script-url
    window.chatwootConfig = { movideskBaseURL: 'javascript:alert(1)' };
    await wrapper.setProps({ ticketNumber: 'MD-123' });

    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
  });

  it('does not link a legacy value with spaces', async () => {
    await wrapper.setProps({ ticketNumber: 'MD 123' });

    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
  });

  it('does not link a draft that was not saved', async () => {
    await wrapper.get('input').setValue('MD-999');
    expect(wrapper.find('a[target="_blank"]').exists()).toBe(false);
  });

  it('saves on blur through the conversation attributes endpoint', async () => {
    await wrapper.get('input').setValue('MD-123');
    await wrapper.get('input').trigger('blur');
    await flushPromises();

    expect(update).toHaveBeenCalledWith(7, {
      movidesk_ticket_number: 'MD-123',
    });
    expect(dispatch).toHaveBeenCalledWith('updateConversation', {
      id: 7,
      movidesk_ticket_number: 'MD-123',
      updated_at: 2,
    });
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('saves on Enter and prevents a duplicate request while pending', async () => {
    let resolve;
    update.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    const input = wrapper.get('input');
    await input.setValue('MD-123');
    await input.trigger('keyup', { key: 'Enter' });
    await input.trigger('blur');

    expect(update).toHaveBeenCalledTimes(1);
    expect(input.attributes('readonly')).toBeDefined();
    expect(input.attributes('disabled')).toBeUndefined();
    expect(wrapper.get('[role="status"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.SAVING'
    );
    resolve({ data: { id: 7, movidesk_ticket_number: 'MD-123' } });
    await flushPromises();
    expect(input.attributes('readonly')).toBeUndefined();
  });

  it.each(['MD 123', 'MD\t123', 'x'.repeat(33)])(
    'rejects invalid input %s',
    async value => {
      const input = wrapper.get('input');
      await input.setValue(value);
      await input.trigger('blur');

      expect(update).not.toHaveBeenCalled();
      expect(wrapper.get('[role="alert"]').text()).toBe(
        'CONVERSATION.MOVIDESK_TICKET.INVALID'
      );
      expect(input.attributes('aria-invalid')).toBe('true');
      expect(input.attributes('aria-describedby')).toBe(
        wrapper.get('[role="alert"]').attributes('id')
      );
    }
  );

  it('clears an existing ticket with null', async () => {
    await wrapper.setProps({ ticketNumber: 'MD-100' });
    update.mockResolvedValue({ data: { id: 7, movidesk_ticket_number: null } });
    await wrapper.get('input').setValue('');
    await wrapper.get('input').trigger('blur');
    await flushPromises();

    expect(update).toHaveBeenCalledWith(7, { movidesk_ticket_number: null });
    expect(wrapper.get('input').element.value).toBe('');
  });

  it('preserves a failed draft and lets the user retry', async () => {
    update.mockRejectedValueOnce(new Error('network'));
    const input = wrapper.get('input');
    await input.setValue('MD-123');
    await input.trigger('blur');
    await flushPromises();

    expect(input.element.value).toBe('MD-123');
    expect(dispatch).not.toHaveBeenCalled();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'CONVERSATION.MOVIDESK_TICKET.SAVE_ERROR'
    );
    await input.trigger('keyup', { key: 'Enter' });
    await flushPromises();
    expect(update).toHaveBeenCalledTimes(2);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('resets on Escape without saving and reflects remote updates', async () => {
    await wrapper.setProps({ ticketNumber: 'MD-100' });
    await wrapper.get('input').setValue('MD-123');
    await wrapper.get('input').trigger('keydown', { key: 'Escape' });
    await wrapper.get('input').trigger('blur');
    expect(wrapper.get('input').element.value).toBe('MD-100');
    expect(update).not.toHaveBeenCalled();

    await wrapper.setProps({ ticketNumber: 'MD-200' });
    expect(wrapper.get('input').element.value).toBe('MD-200');
  });

  it('does not overwrite the next conversation when a pending save resolves', async () => {
    let resolve;
    update.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    await wrapper.get('input').setValue('MD-123');
    await wrapper.get('input').trigger('blur');
    await wrapper.setProps({ conversationId: 8, ticketNumber: 'MD-800' });
    resolve({ data: { id: 7, movidesk_ticket_number: 'MD-123' } });
    await flushPromises();

    expect(wrapper.get('input').element.value).toBe('MD-800');
    expect(dispatch).toHaveBeenCalledWith('updateConversation', {
      id: 7,
      movidesk_ticket_number: 'MD-123',
    });
  });
});
