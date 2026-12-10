import { mount, flushPromises } from '@vue/test-utils';
import TicketRequiredBanner from '../TicketRequiredBanner.vue';

const { updateUISettings, isTicketRequired } = vi.hoisted(() => ({
  updateUISettings: vi.fn(),
  isTicketRequired: vi.fn(),
}));

vi.mock('dashboard/composables/useUISettings', () => ({
  useUISettings: () => ({ updateUISettings }),
}));
vi.mock('dashboard/composables/useTicketRequirement', () => ({
  useTicketRequirement: () => ({ isTicketRequired }),
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: key => key }),
}));

const mountBanner = conversation =>
  mount(TicketRequiredBanner, {
    props: { conversation },
    global: {
      stubs: {
        Button: {
          name: 'Button',
          props: ['label'],
          template: '<button @click="$emit(\'click\')">{{ label }}</button>',
        },
        Icon: true,
      },
    },
  });

describe('TicketRequiredBanner', () => {
  beforeEach(() => {
    updateUISettings.mockClear();
    isTicketRequired.mockReset();
  });

  it('is hidden when the conversation has a ticket', () => {
    isTicketRequired.mockReturnValue(false);
    const wrapper = mountBanner({ id: 1, movidesk_ticket_number: 'MD-1' });

    expect(
      wrapper.find('[data-testid="ticket-required-banner"]').exists()
    ).toBe(false);
  });

  it('shows a persistent alert with the ticket call to action', () => {
    isTicketRequired.mockReturnValue(true);
    const wrapper = mountBanner({ id: 1, movidesk_ticket_number: null });
    const banner = wrapper.get('[data-testid="ticket-required-banner"]');

    expect(banner.attributes('role')).toBe('status');
    expect(banner.text()).toContain('CONVERSATION.TICKET_REQUIRED.TITLE');
    expect(banner.text()).toContain('CONVERSATION.TICKET_REQUIRED.MESSAGE');
    expect(banner.get('button').text()).toBe(
      'CONVERSATION.TICKET_REQUIRED.ACTION'
    );
  });

  it('opens the contact panel and focuses the ticket field', async () => {
    isTicketRequired.mockReturnValue(true);
    const input = document.createElement('input');
    input.setAttribute('data-movidesk-ticket-input', '');
    document.body.appendChild(input);

    const wrapper = mountBanner({ id: 1, movidesk_ticket_number: null });
    await wrapper.get('button').trigger('click');
    await flushPromises();

    expect(updateUISettings).toHaveBeenCalledWith({
      is_contact_sidebar_open: true,
    });
    expect(document.activeElement).toBe(input);
    input.remove();
  });
});
