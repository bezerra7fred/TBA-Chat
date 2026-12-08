import { mount, flushPromises } from '@vue/test-utils';
import TicketsIndex from '../Index.vue';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  searchMovideskTickets: vi.fn(),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { accountId: '1' } }),
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

vi.mock('@chatwoot/utils', async importOriginal => ({
  ...(await importOriginal()),
  debounce: fn => fn,
}));

vi.mock('dashboard/api/inbox/conversation', () => ({
  default: { searchMovideskTickets: mocks.searchMovideskTickets },
}));

const tickets = [
  {
    id: 7,
    movidesk_ticket_number: 'MD-100',
    meta: { sender: { name: 'Jane Doe' } },
  },
];

describe('TicketsIndex', () => {
  beforeEach(() => {
    mocks.searchMovideskTickets.mockResolvedValue({
      data: { payload: tickets },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens Movidesk directly from the button', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    await wrapper.get('button').trigger('click');

    expect(open).toHaveBeenCalledWith(
      '/app/accounts/1/movidesk/session',
      '_blank',
      'noopener,noreferrer'
    );
    wrapper.unmount();
  });

  it('loads and renders the account tickets', async () => {
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    expect(mocks.searchMovideskTickets).toHaveBeenCalledWith({ q: undefined });
    expect(wrapper.text()).toContain('MD-100');
    expect(wrapper.text()).toContain('Jane Doe');
    wrapper.unmount();
  });

  it('searches by ticket number', async () => {
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    await wrapper.get('input').setValue('MD-777');
    await flushPromises();

    expect(mocks.searchMovideskTickets).toHaveBeenLastCalledWith({
      q: 'MD-777',
    });
    wrapper.unmount();
  });

  it('opens the conversation when a row is clicked', async () => {
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    const row = wrapper
      .findAll('button')
      .find(button => button.text().includes('MD-100'));
    await row.trigger('click');

    expect(mocks.push).toHaveBeenCalledWith('/app/accounts/1/conversations/7');
    wrapper.unmount();
  });

  it('shows the empty state when there are no tickets', async () => {
    mocks.searchMovideskTickets.mockResolvedValue({ data: { payload: [] } });
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    expect(wrapper.text()).toContain('TICKETS.EMPTY');
    wrapper.unmount();
  });

  it('shows an error when the list cannot be loaded', async () => {
    mocks.searchMovideskTickets.mockRejectedValue(new Error('network'));
    const wrapper = mount(TicketsIndex);
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toBe('TICKETS.LOAD_ERROR');
    wrapper.unmount();
  });
});
