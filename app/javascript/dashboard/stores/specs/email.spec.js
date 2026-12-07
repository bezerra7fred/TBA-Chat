import { setActivePinia, createPinia } from 'pinia';
import EmailAPI from 'dashboard/api/email';
import { useEmailStore, EMAIL_POLL_INTERVAL } from '../email';

vi.mock('dashboard/api/email', () => ({
  default: {
    getConnection: vi.fn(),
    authorize: vi.fn(),
    disconnect: vi.fn(),
    getFolders: vi.fn(),
    getMessages: vi.fn(),
    getMessage: vi.fn(),
    setRead: vi.fn(),
    send: vi.fn(),
    respond: vi.fn(),
    getUnreadCount: vi.fn(),
    sync: vi.fn(),
  },
}));

const item = (id, overrides = {}) => ({
  id,
  subject: `Assunto ${id}`,
  from: { name: 'Cliente', address: 'cliente@example.test' },
  is_read: false,
  ...overrides,
});

describe('useEmailStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('loads the connection status without tokens', async () => {
    EmailAPI.getConnection.mockResolvedValue({
      data: {
        connected: true,
        status: 'connected',
        email: 'eu@example.test',
        configured: true,
      },
    });
    const store = useEmailStore();

    await store.fetchConnection();

    expect(store.isConnected).toBe(true);
    expect(store.isExpired).toBe(false);
    expect(store.connection).toEqual({
      connected: true,
      status: 'connected',
      email: 'eu@example.test',
    });
  });

  it('lists the active folder and appends the next page with the cursor', async () => {
    EmailAPI.getMessages
      .mockResolvedValueOnce({
        data: { messages: [item('A')], next_cursor: 'c1' },
      })
      .mockResolvedValueOnce({
        data: { messages: [item('B')], next_cursor: null },
      });
    const store = useEmailStore();
    store.setFolder('sentitems');

    await store.fetchMessages();
    await store.fetchMessages({ append: true });

    expect(EmailAPI.getMessages).toHaveBeenNthCalledWith(1, {
      folder: 'sentitems',
    });
    expect(EmailAPI.getMessages).toHaveBeenNthCalledWith(2, {
      folder: 'sentitems',
      cursor: 'c1',
    });
    expect(store.messages.map(message => message.id)).toEqual(['A', 'B']);
    expect(store.hasMore).toBe(false);
  });

  it('ignores unknown folders', () => {
    const store = useEmailStore();
    store.setFolder('archive');

    expect(store.activeFolder).toBe('inbox');
  });

  it('searches through the server and pages with the signed search cursor', async () => {
    EmailAPI.getMessages
      .mockResolvedValueOnce({
        data: { messages: [item('S1')], search_cursor: 'signed' },
      })
      .mockResolvedValueOnce({
        data: { messages: [item('S2')], search_cursor: null },
      });
    const store = useEmailStore();

    await store.search('  boleto  ');
    await store.fetchMessages({ append: true });

    expect(EmailAPI.getMessages).toHaveBeenNthCalledWith(1, {
      folder: 'inbox',
      q: 'boleto',
    });
    expect(EmailAPI.getMessages).toHaveBeenNthCalledWith(2, {
      folder: 'inbox',
      q: 'boleto',
      search_cursor: 'signed',
    });
  });

  it('marks a message read when it is opened and lowers the badge', async () => {
    EmailAPI.getMessages.mockResolvedValue({ data: { messages: [item('A')] } });
    EmailAPI.getMessage.mockResolvedValue({
      data: { ...item('A'), body_html: '<p>Oi</p>' },
    });
    EmailAPI.setRead.mockResolvedValue({});
    const store = useEmailStore();
    store.unreadCount = 3;
    await store.fetchMessages();

    await store.openMessage('A');

    expect(EmailAPI.setRead).toHaveBeenCalledWith('A', true);
    expect(store.messages[0].is_read).toBe(true);
    expect(store.activeMessage.is_read).toBe(true);
    expect(store.unreadCount).toBe(2);
  });

  it('polls the unread count for the badge and stops without a mailbox', async () => {
    vi.useFakeTimers();
    EmailAPI.getUnreadCount
      .mockResolvedValueOnce({ data: { connected: true, unread_count: 4 } })
      .mockResolvedValueOnce({ data: { connected: false, unread_count: 0 } });
    const store = useEmailStore();

    store.startBadgePolling();
    await vi.waitFor(() => expect(store.unreadCount).toBe(4));
    await vi.advanceTimersByTimeAsync(EMAIL_POLL_INTERVAL);
    await vi.advanceTimersByTimeAsync(EMAIL_POLL_INTERVAL * 3);

    expect(store.unreadCount).toBe(0);
    expect(EmailAPI.getUnreadCount).toHaveBeenCalledTimes(2);
    store.stopBadgePolling();
  });

  it('drops responses that arrive after a reset', async () => {
    let resolveList;
    EmailAPI.getMessages.mockReturnValue(
      new Promise(resolve => {
        resolveList = resolve;
      })
    );
    const store = useEmailStore();

    const pending = store.fetchMessages();
    store.resetForUserChange();
    resolveList({ data: { messages: [item('OLD')] } });
    await pending;

    expect(store.messages).toEqual([]);
  });

  it('reports throttled manual syncs without throwing', async () => {
    EmailAPI.sync.mockRejectedValue({ response: { status: 429 } });
    const store = useEmailStore();

    await expect(store.requestSync()).resolves.toBe(false);
  });
});
