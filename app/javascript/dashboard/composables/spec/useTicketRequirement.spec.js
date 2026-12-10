import { useTicketRequirement } from '../useTicketRequirement';
import { useMapGetter } from 'dashboard/composables/store';
import { useAccount } from 'dashboard/composables/useAccount';

vi.mock('dashboard/composables/store');
vi.mock('dashboard/composables/useAccount');

const setup = featureEnabled => {
  useMapGetter.mockImplementation(() => ({
    value: (_accountId, feature) =>
      feature === 'ticket_required_to_resolve' ? featureEnabled : false,
  }));
  useAccount.mockReturnValue({ accountId: { value: 1 } });
};

describe('useTicketRequirement', () => {
  it('requires a ticket when the flag is on and the field is empty', () => {
    setup(true);
    const { isTicketRequired } = useTicketRequirement();

    expect(isTicketRequired({ id: 1, movidesk_ticket_number: null })).toBe(
      true
    );
    expect(isTicketRequired({ id: 1, movidesk_ticket_number: '   ' })).toBe(
      true
    );
    expect(isTicketRequired({ id: 1 })).toBe(true);
  });

  it('does not require a ticket when the conversation already has one', () => {
    setup(true);
    const { isTicketRequired, hasTicket } = useTicketRequirement();
    const conversation = { id: 1, movidesk_ticket_number: 'MD-123' };

    expect(hasTicket(conversation)).toBe(true);
    expect(isTicketRequired(conversation)).toBe(false);
  });

  it('keeps the current behavior when the account flag is off', () => {
    setup(false);
    const { isTicketRequired } = useTicketRequirement();

    expect(isTicketRequired({ id: 1, movidesk_ticket_number: null })).toBe(
      false
    );
  });

  it('ignores an empty selection', () => {
    setup(true);
    const { isTicketRequired } = useTicketRequirement();

    expect(isTicketRequired(null)).toBe(false);
    expect(isTicketRequired({})).toBe(false);
  });
});
