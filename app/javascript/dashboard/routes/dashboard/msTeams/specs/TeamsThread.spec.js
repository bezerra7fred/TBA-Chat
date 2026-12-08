import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import MsTeamsAPI from 'dashboard/api/msTeams';
import { useAlert } from 'dashboard/composables';
import { useMsTeamsStore, TEAMS_MAX_LENGTH } from 'dashboard/stores/msTeams';
import TeamsThread from '../components/TeamsThread.vue';

// Built at runtime so the linter does not read it as a script URL in source.
const SCRIPT_URL = ['javascript', 'alert(1)'].join(':');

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
    getChats: vi.fn(),
    markRead: vi.fn(),
    getMessages: vi.fn(),
    send: vi.fn(),
    dismissOutgoing: vi.fn(),
    getHostedContent: vi.fn(),
    getUnreadCount: vi.fn(),
  },
}));

const message = (id, overrides = {}) => ({
  id,
  type: 'message',
  created_at: '2026-12-07T10:00:00Z',
  from: { name: 'Pessoa' },
  from_me: false,
  body_html: `<p>Mensagem ${id}</p>`,
  attachments: [],
  unsupported: 0,
  ...overrides,
});

let wrapper;

const mountThread = async ({ messages = [], outgoing = [] } = {}) => {
  MsTeamsAPI.getChats.mockResolvedValue({
    data: {
      chats: [
        { id: 1, title: 'Pessoa', last_message_at: '2026-12-07T10:00:00Z' },
      ],
    },
  });
  MsTeamsAPI.getMessages.mockResolvedValue({
    data: { messages, next_page_token: null, outgoing },
  });
  MsTeamsAPI.markRead.mockResolvedValue({
    data: { id: 1, title: 'Pessoa', unread: false },
  });
  MsTeamsAPI.getUnreadCount.mockResolvedValue({
    data: { connected: true, unread_count: 0 },
  });
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useMsTeamsStore();
  store.connection = { connected: true, status: 'connected', email: null };
  await store.fetchChats();
  await store.openChat(1);
  wrapper = mount(TeamsThread, { global: { plugins: [pinia] } });
  await flushPromises();
  return store;
};

const sendButton = () => wrapper.find('[data-test-id="teams-send"]');

describe('TeamsThread', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.URL.createObjectURL = vi.fn(() => 'blob:img');
    global.URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
  });

  it('opens the chronological thread at the newest message', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
      1200
    );
    await mountThread({ messages: [message('2'), message('1')] });

    const messages = wrapper.get('[data-test-id="teams-messages"]');
    expect(messages.element.scrollTop).toBe(1200);
    expect(
      messages.findAll('ol > li').map(item => item.attributes('data-test-id'))
    ).toEqual(['teams-message-1', 'teams-message-2']);
  });

  it('follows a newly received message after rendering the updated thread', async () => {
    const height = vi
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockReturnValue(1200);
    const store = await mountThread({ messages: [message('1')] });
    const messages = wrapper.get('[data-test-id="teams-messages"]');
    messages.element.scrollTop = 0;
    height.mockReturnValue(1500);
    MsTeamsAPI.getMessages.mockResolvedValue({
      data: { messages: [message('2'), message('1')], outgoing: [] },
    });

    await store.loadThread();
    await flushPromises();

    expect(wrapper.find('[data-test-id="teams-message-2"]').exists()).toBe(
      true
    );
    expect(messages.element.scrollTop).toBe(1500);
  });

  it('keeps the reading position when older messages are prepended', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
      1200
    );
    const store = await mountThread({ messages: [message('3'), message('2')] });
    store.nextPageToken = 'older-page';
    const messages = wrapper.get('[data-test-id="teams-messages"]');
    messages.element.scrollTop = 200;
    MsTeamsAPI.getMessages.mockResolvedValue({
      data: { messages: [message('1')], next_page_token: null },
    });

    await store.loadThread({ older: true });
    await flushPromises();

    expect(wrapper.find('[data-test-id="teams-message-1"]').exists()).toBe(
      true
    );
    expect(messages.element.scrollTop).toBe(200);
  });

  it('keeps the reading position when a refresh contains no new last message', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
      1200
    );
    const store = await mountThread({ messages: [message('1')] });
    const messages = wrapper.get('[data-test-id="teams-messages"]');
    messages.element.scrollTop = 200;

    await store.loadThread();
    await flushPromises();

    expect(messages.element.scrollTop).toBe(200);
  });

  it('announces an overlong draft once, marks it invalid and clears the error after editing', async () => {
    await mountThread();
    const composer = wrapper.get('[data-test-id="teams-composer"]');
    const hint = wrapper.get('#teams-composer-hint');
    await composer.setValue('x'.repeat(TEAMS_MAX_LENGTH + 1));

    expect(hint.text()).toContain('MS_TEAMS.COMPOSER.TOO_LONG');
    expect(hint.classes()).toContain('text-n-ruby-11');
    expect(hint.attributes('aria-live')).toBe('polite');
    expect(hint.attributes('aria-atomic')).toBe('true');
    expect(hint.attributes('role')).toBeUndefined();
    expect(wrapper.get('form').findAll('[aria-live]')).toHaveLength(1);
    expect(composer.attributes('aria-describedby')).toBe(hint.attributes('id'));
    expect(composer.attributes('aria-invalid')).toBe('true');
    expect(sendButton().attributes('disabled')).toBeDefined();

    await composer.setValue('Mensagem válida');

    expect(hint.text()).toBe('MS_TEAMS.COMPOSER.HINT');
    expect(hint.classes()).not.toContain('text-n-ruby-11');
    expect(composer.attributes('aria-invalid')).toBe('false');
    expect(sendButton().attributes('disabled')).toBeUndefined();
  });

  it('renders sanitized bodies, https file links and loads inline images through the proxy', async () => {
    MsTeamsAPI.getHostedContent.mockResolvedValue({ data: new Blob(['x']) });
    await mountThread({
      messages: [
        message('2', {
          body_html:
            '<p>Oi<script>alert(1)</script></p><img data-teams-src="tok" src="https://evil.test/a.png">',
          attachments: [
            {
              name: 'Contrato.docx',
              url: 'https://tenant.sharepoint.com/c.docx',
            },
            { name: 'Ruim', url: SCRIPT_URL },
          ],
          unsupported: 1,
        }),
        message('1', { type: 'deleted', body_html: undefined }),
      ],
    });

    const body = wrapper.find('[data-test-id="teams-message-2"]');
    expect(body.html()).not.toContain('script');
    expect(body.html()).not.toContain('evil.test');
    expect(body.findAll('a').map(link => link.attributes('href'))).toEqual([
      'https://tenant.sharepoint.com/c.docx',
    ]);
    expect(MsTeamsAPI.getHostedContent).toHaveBeenCalledWith('tok');
    expect(body.find('img').attributes('src')).toBe('blob:img');
    expect(wrapper.find('[data-test-id="teams-message-1"]').text()).toContain(
      'MS_TEAMS.THREAD.DELETED'
    );
  });

  it('locks the send button while the message is pending and frees it when sent', async () => {
    const store = await mountThread();
    let resolveSend;
    MsTeamsAPI.send.mockReturnValue(
      new Promise(resolve => {
        resolveSend = resolve;
      })
    );

    await wrapper.find('[data-test-id="teams-composer"]').setValue('Olá');
    await wrapper.find('form').trigger('submit');
    await wrapper.find('[data-test-id="teams-composer"]').setValue('Outra');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
    expect(sendButton().attributes('disabled')).toBeDefined();
    expect(
      wrapper.find('[data-test-id="teams-outgoing-pending"]').exists()
    ).toBe(true);

    resolveSend({
      data: {
        client_ref: MsTeamsAPI.send.mock.calls[0][1].client_ref,
        status: 'sent',
      },
    });
    await flushPromises();

    expect(store.outgoing).toEqual([]);
    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
    expect(sendButton().attributes('disabled')).toBeUndefined();
  });

  it('shows an uncertain send with verify and dismiss, warns about duplicates and keeps sending locked', async () => {
    await mountThread();
    MsTeamsAPI.send.mockImplementation((_, payload) =>
      Promise.resolve({
        data: {
          client_ref: payload.client_ref,
          status: 'uncertain',
          error_code: 'timeout',
        },
      })
    );
    await wrapper.find('[data-test-id="teams-composer"]').setValue('Olá');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    const card = wrapper.find('[data-test-id="teams-outgoing-uncertain"]');
    expect(card.text()).toContain('Olá');
    expect(card.text()).toContain('MS_TEAMS.OUTGOING.UNCERTAIN_HELP');
    const hint = wrapper.get('#teams-composer-hint');
    expect(hint.text()).toBe('MS_TEAMS.COMPOSER.LOCKED');
    expect(hint.classes()).toContain('text-n-ruby-11');
    expect(hint.attributes('aria-live')).toBe('polite');
    await wrapper.find('[data-test-id="teams-composer"]').setValue('Outra');
    expect(sendButton().attributes('disabled')).toBeDefined();

    const [item] = useMsTeamsStore().outgoing;
    MsTeamsAPI.getMessages.mockResolvedValue({
      data: { messages: [], next_page_token: null, outgoing: [item] },
    });
    await wrapper
      .find('[data-test-id="teams-outgoing-verify"]')
      .trigger('click');
    await flushPromises();
    expect(useAlert).toHaveBeenCalledWith('MS_TEAMS.OUTGOING.STILL_UNCERTAIN');

    MsTeamsAPI.dismissOutgoing.mockResolvedValue({});
    await wrapper.find('[data-test-id="teams-composer"]').setValue('');
    await wrapper
      .find('[data-test-id="teams-outgoing-dismiss"]')
      .trigger('click');
    await flushPromises();

    expect(MsTeamsAPI.dismissOutgoing).toHaveBeenCalledWith(item.client_ref);
    expect(wrapper.find('[data-test-id="teams-composer"]').element.value).toBe(
      'Olá'
    );
    expect(sendButton().attributes('disabled')).toBeUndefined();
    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
  });

  it('shows a missing permission as a notice in the thread with a retry', async () => {
    MsTeamsAPI.getChats.mockResolvedValue({
      data: { chats: [{ id: 1, title: 'Pessoa' }] },
    });
    const pinia = createPinia();
    setActivePinia(pinia);
    const store = useMsTeamsStore();
    store.connection = { connected: true, status: 'connected', email: null };
    await store.fetchChats();
    MsTeamsAPI.getMessages.mockRejectedValue({
      response: { status: 403, data: { error: 'permission' } },
    });
    MsTeamsAPI.markRead.mockResolvedValue({
      data: { id: 1, title: 'Pessoa', unread: false },
    });
    MsTeamsAPI.getUnreadCount.mockResolvedValue({
      data: { connected: true, unread_count: 0 },
    });
    await store.openChat(1);
    wrapper = mount(TeamsThread, { global: { plugins: [pinia] } });
    await flushPromises();

    const notice = wrapper.find('[data-test-id="teams-thread-notice"]');
    expect(notice.text()).toContain('MS_TEAMS.NOTICES.permission');
    expect(store.isConnected).toBe(true);

    MsTeamsAPI.getMessages.mockResolvedValue({
      data: { messages: [message('1')], outgoing: [] },
    });
    await notice.find('button').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-test-id="teams-thread-notice"]').exists()).toBe(
      false
    );
  });

  it('sends with Enter and keeps Shift+Enter for a new line', async () => {
    await mountThread();
    MsTeamsAPI.send.mockImplementation((_, payload) =>
      Promise.resolve({
        data: { client_ref: payload.client_ref, status: 'sent' },
      })
    );
    const composer = wrapper.find('[data-test-id="teams-composer"]');

    await composer.setValue('Linha');
    await composer.trigger('keydown', { key: 'Enter', shiftKey: true });
    expect(MsTeamsAPI.send).not.toHaveBeenCalled();

    await composer.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(MsTeamsAPI.send).toHaveBeenCalledTimes(1);
  });
});
