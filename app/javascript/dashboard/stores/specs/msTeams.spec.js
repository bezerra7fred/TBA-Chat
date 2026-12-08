import { setActivePinia, createPinia } from 'pinia';
import MsTeamsAPI from 'dashboard/api/msTeams';
import { useMsTeamsStore, TEAMS_POLL_INTERVAL } from '../msTeams';

vi.mock('dashboard/api/msTeams', () => ({
  default: {
    getConnection: vi.fn(),
    authorize: vi.fn(),
    disconnect: vi.fn(),
    getChats: vi.fn(),
    markRead: vi.fn(),
    getMessages: vi.fn(),
    send: vi.fn(),
    dismissOutgoing: vi.fn(),
    getHostedContent: vi.fn(),
    getUnreadCount: vi.fn(),
    sync: vi.fn(),
  },
}));

const chat = (id, overrides = {}) => ({
  id,
  chat_type: 'oneOnOne',
  title: `Pessoa ${id}`,
  last_message_preview: 'Oi',
  last_message_at: '2026-12-07T10:00:00Z',
  last_message_from_me: false,
  unread: true,
  ...overrides,
});

const message = (id, createdAt, overrides = {}) => ({
  id,
  type: 'message',
  created_at: createdAt,
  from: { name: 'Pessoa' },
  from_me: false,
  body_html: `<p>${id}</p>`,
  attachments: [],
  ...overrides,
});

const page = (messages, extra = {}) => ({
  data: { messages, next_page_token: null, outgoing: [], ...extra },
});

const setup = async (chats = [chat(1)]) => {
  MsTeamsAPI.getChats.mockResolvedValue({
    data: { connection: { connected: true, status: 'connected' }, chats },
  });
  MsTeamsAPI.markRead.mockImplementation(id =>
    Promise.resolve({ data: chat(id, { unread: false }) })
  );
  MsTeamsAPI.getUnreadCount.mockResolvedValue({
    data: { connected: true, unread_count: 0 },
  });
  const store = useMsTeamsStore();
  await store.fetchChats();
  return store;
};

describe('useMsTeamsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('loads the connection status without tokens', async () => {
    MsTeamsAPI.getConnection.mockResolvedValue({
      data: { connected: true, status: 'connected', email: 'eu@example.test' },
    });
    const store = useMsTeamsStore();

    await store.fetchConnection();

    expect(store.connection).toEqual({
      connected: true,
      status: 'connected',
      email: 'eu@example.test',
    });
    expect(store.isExpired).toBe(false);
  });

  it('opens a chat, shows the newest messages oldest first and marks it read locally', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(
      page(
        [
          message('2', '2026-12-07T10:01:00Z'),
          message('1', '2026-12-07T10:00:00Z'),
        ],
        {
          next_page_token: 'older',
        }
      )
    );
    const store = await setup();

    await store.openChat(1);

    expect(MsTeamsAPI.getMessages).toHaveBeenCalledWith(1, null);
    expect(store.messages.map(item => item.id)).toEqual(['1', '2']);
    expect(store.nextPageToken).toBe('older');
    expect(MsTeamsAPI.markRead).toHaveBeenCalledWith(1);
    expect(store.chats[0].unread).toBe(false);
  });

  it('prepends older pages with the opaque page token', async () => {
    MsTeamsAPI.getMessages
      .mockResolvedValueOnce(
        page([message('2', '2026-12-07T10:01:00Z')], { next_page_token: 'p2' })
      )
      .mockResolvedValueOnce(page([message('1', '2026-12-07T09:00:00Z')]));
    const store = await setup();
    await store.openChat(1);

    await store.loadThread({ older: true });

    expect(MsTeamsAPI.getMessages).toHaveBeenLastCalledWith(1, 'p2');
    expect(store.messages.map(item => item.id)).toEqual(['1', '2']);
    expect(store.nextPageToken).toBeNull();
  });

  it('re-reads the open thread only when its last message changed', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(
      page([message('1', '2026-12-07T10:00:00Z')])
    );
    const store = await setup();
    await store.openChat(1);
    MsTeamsAPI.getMessages.mockClear();

    await store.refresh();
    expect(MsTeamsAPI.getMessages).not.toHaveBeenCalled();

    MsTeamsAPI.getChats.mockResolvedValue({
      data: { chats: [chat(1, { last_message_at: '2026-12-07T11:00:00Z' })] },
    });
    MsTeamsAPI.getMessages.mockResolvedValue(
      page([
        message('9', '2026-12-07T11:00:00Z'),
        message('1', '2026-12-07T10:00:00Z'),
      ])
    );
    await store.refresh();

    expect(MsTeamsAPI.getMessages).toHaveBeenCalledTimes(1);
    expect(store.messages.map(item => item.id)).toEqual(['1', '9']);
  });

  it('turns a permission or timeout error into a notice instead of throwing', async () => {
    MsTeamsAPI.getMessages.mockRejectedValue({
      response: { status: 403, data: { error: 'permission' } },
    });
    const store = await setup();

    await expect(store.openChat(1)).resolves.toBeUndefined();
    expect(store.threadNotice).toBe('permission');
    expect(store.isConnected).toBe(true);

    MsTeamsAPI.getMessages.mockRejectedValue({
      response: { status: 504, data: { error: 'graph_timeout' } },
    });
    await store.loadThread();
    expect(store.threadNotice).toBe('graph_timeout');
  });

  it('sends once with a client_ref and locks the composer while pending', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(page([]));
    const store = await setup();
    await store.openChat(1);
    let resolveSend;
    MsTeamsAPI.send.mockReturnValue(
      new Promise(resolve => {
        resolveSend = resolve;
      })
    );

    const sending = store.sendMessage('Olá');
    expect(store.canSend).toBe(false);
    expect(await store.sendMessage('Outra')).toBe('blocked');
    const [, payload] = MsTeamsAPI.send.mock.calls[0];
    expect(payload.client_ref).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload.text).toBe('Olá');

    resolveSend({ data: { client_ref: payload.client_ref, status: 'sent' } });
    await expect(sending).resolves.toBe('sent');
    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
    expect(store.outgoing).toEqual([]);
    expect(store.canSend).toBe(true);
  });

  it('sends with a fallback client ref when randomUUID is unavailable', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(page([]));
    const store = await setup();
    await store.openChat(1);
    MsTeamsAPI.send.mockImplementation((_, payload) =>
      Promise.resolve({
        data: { client_ref: payload.client_ref, status: 'sent' },
      })
    );
    const original = globalThis.crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: values =>
        original.getRandomValues.call(original, values),
    });
    expect(globalThis.crypto.randomUUID).toBeUndefined();
    try {
      await expect(store.sendMessage('Olá')).resolves.toBe('sent');
    } finally {
      vi.unstubAllGlobals();
    }

    const [, payload] = MsTeamsAPI.send.mock.calls[0];
    expect(payload.client_ref).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(payload.text).toBe('Olá');
  });

  it('keeps an uncertain send locked until it is verified or dismissed, never retrying', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(page([]));
    const store = await setup();
    await store.openChat(1);
    MsTeamsAPI.send.mockImplementation((_, payload) =>
      Promise.resolve({
        data: {
          client_ref: payload.client_ref,
          status: 'uncertain',
          error_code: 'timeout',
        },
      })
    );

    await expect(store.sendMessage('Olá')).resolves.toBe('uncertain');
    const [item] = store.outgoing;
    expect(item).toMatchObject({ status: 'uncertain', text: 'Olá' });
    expect(store.canSend).toBe(false);

    MsTeamsAPI.getMessages.mockResolvedValue(page([], { outgoing: [item] }));
    await store.verifyOutgoing();
    expect(store.outgoing[0].text).toBe('Olá');

    MsTeamsAPI.dismissOutgoing.mockResolvedValue({});
    await expect(store.dismissOutgoing(item.client_ref)).resolves.toBe('Olá');
    expect(store.canSend).toBe(true);
    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
  });

  it('treats a lost answer as uncertain and an expired connection as expired', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(page([]));
    const store = await setup();
    await store.openChat(1);

    MsTeamsAPI.send.mockRejectedValueOnce(new Error('Network Error'));
    await expect(store.sendMessage('Olá')).resolves.toBe('uncertain');
    expect(store.outgoing[0]).toMatchObject({
      status: 'uncertain',
      error_code: 'network',
    });

    store.outgoing = [];
    MsTeamsAPI.send.mockRejectedValueOnce({
      response: { status: 409, data: { error: 'connection_expired' } },
    });
    await expect(store.sendMessage('Olá')).resolves.toBe('connection_expired');
    expect(store.isExpired).toBe(true);
    expect(store.outgoing).toEqual([]);
  });

  it('keeps a throttled send as failed with its retry time', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue(page([]));
    const store = await setup();
    await store.openChat(1);
    MsTeamsAPI.send.mockImplementation((_, payload) =>
      Promise.reject(
        Object.assign(new Error('throttled'), {
          response: {
            status: 429,
            data: {
              client_ref: payload.client_ref,
              status: 'failed',
              error_code: 'throttled',
              error: 'throttled',
            },
          },
        })
      )
    );

    await expect(store.sendMessage('Olá')).resolves.toBe('throttled');
    expect(store.outgoing[0]).toMatchObject({
      status: 'failed',
      error_code: 'throttled',
    });
    expect(store.canSend).toBe(true);
  });

  it('drops responses that arrive after a reset or for another chat', async () => {
    let resolveList;
    MsTeamsAPI.getMessages.mockReturnValue(
      new Promise(resolve => {
        resolveList = resolve;
      })
    );
    const store = await setup([chat(1), chat(2)]);

    const pending = store.openChat(1);
    store.closeChat();
    resolveList(page([message('old', '2026-12-07T10:00:00Z')]));
    await pending;

    expect(store.messages).toEqual([]);
  });

  it('polls the unread count and stops without a connection', async () => {
    vi.useFakeTimers();
    MsTeamsAPI.getUnreadCount
      .mockResolvedValueOnce({ data: { connected: true, unread_count: 3 } })
      .mockResolvedValueOnce({ data: { connected: false, unread_count: 0 } });
    const store = useMsTeamsStore();

    store.startBadgePolling();
    await vi.waitFor(() => expect(store.unreadCount).toBe(3));
    await vi.advanceTimersByTimeAsync(TEAMS_POLL_INTERVAL);
    await vi.advanceTimersByTimeAsync(TEAMS_POLL_INTERVAL * 3);

    expect(store.unreadCount).toBe(0);
    expect(MsTeamsAPI.getUnreadCount).toHaveBeenCalledTimes(2);
    store.stopBadgePolling();
  });

  it('never polls the badge while impersonating and stops on a 404', async () => {
    vi.useFakeTimers();
    const store = useMsTeamsStore();

    window.sessionStorage.setItem('impersonationUser', 'true');
    store.startBadgePolling();
    await vi.advanceTimersByTimeAsync(TEAMS_POLL_INTERVAL * 2);
    expect(MsTeamsAPI.getUnreadCount).not.toHaveBeenCalled();
    window.sessionStorage.removeItem('impersonationUser');

    MsTeamsAPI.getUnreadCount.mockRejectedValue(
      Object.assign(new Error('Not found'), { response: { status: 404 } })
    );
    store.startBadgePolling();
    await vi.advanceTimersByTimeAsync(TEAMS_POLL_INTERVAL * 3);
    expect(MsTeamsAPI.getUnreadCount).toHaveBeenCalledTimes(1);
    store.stopBadgePolling();
  });
});
