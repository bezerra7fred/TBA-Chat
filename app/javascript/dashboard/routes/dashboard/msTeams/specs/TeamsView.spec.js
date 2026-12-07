import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import MsTeamsAPI from 'dashboard/api/msTeams';
import { useAlert } from 'dashboard/composables';
import { useMsTeamsStore } from 'dashboard/stores/msTeams';
import TeamsView from '../TeamsView.vue';

const replace = vi.fn();
let query = {};

vi.mock('vue-router', () => ({
  useRoute: () => ({ query }),
  useRouter: () => ({ replace }),
}));

vi.mock('vue-i18n', async () => {
  const { ref } = await import('vue');
  return {
    useI18n: () => ({
      t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
      locale: ref('pt_BR'),
    }),
  };
});

vi.mock('dashboard/composables', () => ({ useAlert: vi.fn() }));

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

let wrapper;

const mountView = async (connection, chats = []) => {
  MsTeamsAPI.getConnection.mockResolvedValue({ data: connection });
  MsTeamsAPI.getChats.mockResolvedValue({ data: { connection, chats } });
  MsTeamsAPI.getUnreadCount.mockResolvedValue({
    data: {
      connected: connection.connected,
      unread_count: chats.filter(item => item.unread).length,
    },
  });
  const pinia = createPinia();
  setActivePinia(pinia);
  wrapper = mount(TeamsView, {
    global: {
      plugins: [pinia],
      stubs: {
        Dialog: { template: '<div />', methods: { open() {}, close() {} } },
      },
    },
  });
  await flushPromises();
  return useMsTeamsStore();
};

describe('TeamsView', () => {
  beforeEach(() => {
    query = {};
    vi.clearAllMocks();
  });

  afterEach(() => wrapper?.unmount());

  it('shows the privacy notice before connecting', async () => {
    await mountView({ connected: false, configured: true });

    const notice = wrapper.find('[data-test-id="teams-privacy-notice"]');
    expect(notice.exists()).toBe(true);
    expect(notice.text()).toContain('MS_TEAMS.CONNECT.PRIVACY_VISIBLE');
    expect(notice.text()).toContain('MS_TEAMS.CONNECT.PRIVACY_STORAGE');
    expect(notice.text()).toContain('MS_TEAMS.CONNECT.PRIVACY_REVOKE');
    expect(MsTeamsAPI.getChats).not.toHaveBeenCalled();
  });

  it('reports the OAuth result from ?teams= and removes it from the URL', async () => {
    query = { teams: 'denied', other: '1' };
    await mountView({ connected: false });

    expect(useAlert).toHaveBeenCalledWith('MS_TEAMS.CONNECT.DENIED');
    expect(replace).toHaveBeenCalledWith({ query: { other: '1' } });
  });

  it('lists the chats with the unread counter and opens a thread', async () => {
    MsTeamsAPI.getMessages.mockResolvedValue({
      data: { messages: [], next_page_token: null, outgoing: [] },
    });
    MsTeamsAPI.markRead.mockResolvedValue({ data: chat(1, { unread: false }) });
    await mountView(
      { connected: true, status: 'connected', email: 'eu@example.test' },
      [chat(1), chat(2, { unread: false })]
    );

    expect(wrapper.find('[data-test-id="teams-unread-count"]').text()).toBe(
      '1'
    );
    await wrapper.find('[data-test-id="teams-chat-1"]').trigger('click');
    await flushPromises();

    expect(MsTeamsAPI.getMessages).toHaveBeenCalledWith(1, null);
    expect(wrapper.find('[data-test-id="teams-thread"]').exists()).toBe(true);
  });

  it('starts no refresh timer when it unmounts before the connection answers', async () => {
    wrapper = undefined;
    vi.useFakeTimers();
    let answer;
    MsTeamsAPI.getConnection.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      })
    );
    const pinia = createPinia();
    setActivePinia(pinia);
    const view = mount(TeamsView, {
      global: {
        plugins: [pinia],
        stubs: {
          Dialog: { template: '<div />', methods: { open() {}, close() {} } },
        },
      },
    });

    view.unmount();
    answer({ data: { connected: true, status: 'connected' } });
    await vi.advanceTimersByTimeAsync(30000 * 3);

    expect(MsTeamsAPI.getChats).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('shows the reconnect panel for an expired connection', async () => {
    await mountView({ connected: true, status: 'expired' });

    expect(wrapper.text()).toContain('MS_TEAMS.CONNECT.EXPIRED_TITLE');
    expect(wrapper.find('[data-test-id="teams-chat-list"]').exists()).toBe(
      false
    );
  });
});
