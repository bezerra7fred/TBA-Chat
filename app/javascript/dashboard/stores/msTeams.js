import { defineStore } from 'pinia';
import MsTeamsAPI from 'dashboard/api/msTeams';
import SessionStorage from 'shared/helpers/sessionStorage';
import { SESSION_STORAGE_KEYS } from 'dashboard/constants/sessionStorage';

// Personal Teams chats. The chat list comes from the server's metadata; a
// thread is read live from Microsoft on open and again only when its
// last_message_at changes. Nothing of a thread is kept outside this store.
export const TEAMS_POLL_INTERVAL = 30000;
export const TEAMS_MAX_LENGTH = 4000;
// Thread errors shown as a notice in place, never as a sign-out.
export const THREAD_NOTICES = ['permission', 'graph_timeout', 'throttled'];

let badgeTimer = null;

// The Teams API answers 404 to impersonation sessions, so the badge never polls there.
const isImpersonating = () =>
  Boolean(SessionStorage.get(SESSION_STORAGE_KEYS.IMPERSONATION_USER));
let sessionCounter = 0;

const errorCode = error => error?.response?.data?.error || 'unknown';
// randomUUID is secure-context only; a dashboard served over plain HTTP on a
// LAN address still needs a ref for each send. getRandomValues works there.
const newClientRef = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function')
    return globalThis.crypto.randomUUID();
  const bytes =
    typeof globalThis.crypto?.getRandomValues === 'function'
      ? globalThis.crypto.getRandomValues(new Uint8Array(16))
      : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] % 16) + 64;
  bytes[8] = (bytes[8] % 64) + 128;
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4).join(''),
    hex.slice(4, 6).join(''),
    hex.slice(6, 8).join(''),
    hex.slice(8, 10).join(''),
    hex.slice(10).join(''),
  ].join('-');
};

// Older pages stay; the newest page replaces what it covers (edits, deletions).
const mergeNewest = (current, newest) => {
  if (!newest.length) return current;
  const ids = new Set(newest.map(message => message.id));
  const oldestNew = newest[0].created_at;
  const older = current.filter(
    message => !ids.has(message.id) && message.created_at < oldestNew
  );
  return [...older, ...newest];
};

export const useMsTeamsStore = defineStore('msTeams', {
  state: () => ({
    connection: { connected: false, status: null, email: null },
    isConfigured: true,
    isConnectionLoaded: false,
    unreadCount: 0,
    chats: [],
    isLoadingChats: false,
    activeChatId: null,
    messages: [],
    nextPageToken: null,
    pagesLoaded: 0,
    isLoadingThread: false,
    isLoadingOlder: false,
    threadNotice: null,
    outgoing: [],
    sendingRef: null,
    session: 0,
  }),

  getters: {
    isConnected: state => Boolean(state.connection.connected),
    isExpired: state => state.connection.status === 'expired',
    activeChat: state =>
      state.chats.find(chat => chat.id === state.activeChatId) || null,
    isSending: state => state.sendingRef !== null,
    // Pending and uncertain sends lock the composer: a second message must not
    // go out while the outcome of the previous one is unknown.
    hasOpenSend: state =>
      state.outgoing.some(item =>
        ['pending', 'uncertain'].includes(item.status)
      ),
    canSend() {
      return (
        this.activeChatId !== null &&
        !this.isSending &&
        !this.hasOpenSend &&
        !this.isExpired
      );
    },
  },

  actions: {
    resetForUserChange() {
      this.stopBadgePolling();
      sessionCounter += 1;
      this.$reset();
      this.session = sessionCounter;
    },

    expire() {
      this.connection = { ...this.connection, status: 'expired' };
      this.isConnectionLoaded = true;
    },

    // The server answered 503 not_configured: this build has no Microsoft app,
    // so there is nothing to connect to and retrying would never succeed.
    markNotConfigured() {
      this.isConfigured = false;
      this.isConnectionLoaded = true;
    },

    setConnection(data) {
      this.connection = {
        connected: Boolean(data?.connected),
        status: data?.status || null,
        email: data?.email || null,
      };
    },

    async fetchConnection() {
      const session = this.session;
      const { data } = await MsTeamsAPI.getConnection();
      if (session !== this.session) return;
      this.isConfigured = data.configured !== false;
      this.setConnection(data);
      this.isConnectionLoaded = true;
    },

    async connect() {
      const { data } = await MsTeamsAPI.authorize();
      window.location.assign(data.url);
    },

    async disconnect() {
      await MsTeamsAPI.disconnect();
      this.resetForUserChange();
      this.isConnectionLoaded = true;
    },

    // Returns true when the open chat got a new last message.
    async fetchChats() {
      const session = this.session;
      const before = this.activeChat?.last_message_at || null;
      this.isLoadingChats = true;
      try {
        const { data } = await MsTeamsAPI.getChats();
        if (session !== this.session) return false;
        this.chats = data.chats || [];
        if (data.connection) this.setConnection(data.connection);
        const after = this.activeChat?.last_message_at || null;
        return this.activeChatId !== null && after !== before;
      } finally {
        if (session === this.session) this.isLoadingChats = false;
      }
    },

    async openChat(chatId) {
      if (this.activeChatId === chatId) return;
      this.activeChatId = chatId;
      this.messages = [];
      this.outgoing = [];
      this.nextPageToken = null;
      this.pagesLoaded = 0;
      this.threadNotice = null;
      await this.loadThread();
      if (this.activeChatId === chatId) await this.markRead(chatId);
    },

    closeChat() {
      this.activeChatId = null;
      this.messages = [];
      this.outgoing = [];
      this.nextPageToken = null;
      this.pagesLoaded = 0;
      this.threadNotice = null;
    },

    // Reads the thread live. Errors become a notice in the thread: a missing
    // permission or a slow Microsoft answer never signs the user out.
    async loadThread({ older = false } = {}) {
      const { session, activeChatId: chatId } = this;
      if (chatId === null || (older && !this.nextPageToken)) return;
      const flag = older ? 'isLoadingOlder' : 'isLoadingThread';
      this[flag] = true;
      try {
        const { data } = await MsTeamsAPI.getMessages(
          chatId,
          older ? this.nextPageToken : null
        );
        if (session !== this.session || chatId !== this.activeChatId) return;
        const page = [...(data.messages || [])].reverse();
        if (older) {
          this.messages = [...page, ...this.messages];
          this.nextPageToken = data.next_page_token || null;
          this.pagesLoaded += 1;
        } else {
          this.messages = mergeNewest(this.messages, page);
          if (this.pagesLoaded <= 1) {
            this.nextPageToken = data.next_page_token || null;
          }
          this.pagesLoaded = Math.max(this.pagesLoaded, 1);
          this.mergeOutgoing(data.outgoing || []);
        }
        this.threadNotice = null;
      } catch (error) {
        if (session !== this.session || chatId !== this.activeChatId) return;
        const code = errorCode(error);
        if (code === 'connection_expired') this.expire();
        this.threadNotice = THREAD_NOTICES.includes(code) ? code : 'unknown';
      } finally {
        if (session === this.session) this[flag] = false;
      }
    },

    // The server list is the truth; a send still in flight in this tab stays.
    // The text typed in this tab is kept in memory only, to show it again.
    mergeOutgoing(serverItems) {
      const textOf = ref =>
        this.outgoing.find(item => item.client_ref === ref)?.text;
      const inFlight = this.outgoing.filter(
        item =>
          item.client_ref === this.sendingRef &&
          !serverItems.some(server => server.client_ref === item.client_ref)
      );
      this.outgoing = [
        ...serverItems.map(item => ({
          ...item,
          text: textOf(item.client_ref),
        })),
        ...inFlight,
      ];
    },

    async markRead(chatId) {
      const session = this.session;
      try {
        const { data } = await MsTeamsAPI.markRead(chatId);
        if (session !== this.session) return;
        const index = this.chats.findIndex(chat => chat.id === chatId);
        if (index >= 0) this.chats.splice(index, 1, data);
        await this.fetchUnreadCount();
      } catch {
        // The read marker is local and best effort.
      }
    },

    replaceOutgoing(clientRef, item) {
      const previous = this.outgoing.find(
        entry => entry.client_ref === clientRef
      );
      const rest = this.outgoing.filter(
        entry => entry.client_ref !== clientRef
      );
      this.outgoing = item
        ? [...rest, { ...item, text: previous?.text }]
        : rest;
    },

    // One request per message, never retried: an unknown outcome stays
    // "uncertain" until the thread shows the message or the user dismisses it.
    async sendMessage(text) {
      const value = (text || '').trim();
      if (!this.canSend || !value || text.length > TEAMS_MAX_LENGTH) {
        return 'blocked';
      }
      const { session, activeChatId: chatId } = this;
      const clientRef = newClientRef();
      this.sendingRef = clientRef;
      this.outgoing = [
        ...this.outgoing,
        { client_ref: clientRef, chat_id: chatId, status: 'pending', text },
      ];
      try {
        const { data } = await MsTeamsAPI.send(chatId, {
          client_ref: clientRef,
          text,
        });
        if (session !== this.session) return data.status;
        if (data.status === 'sent') {
          this.replaceOutgoing(clientRef, null);
          if (chatId === this.activeChatId) await this.loadThread();
          await this.fetchChats();
        } else {
          this.replaceOutgoing(clientRef, data);
        }
        return data.status;
      } catch (error) {
        if (session !== this.session) return 'failed';
        return this.handleSendError(error, clientRef);
      } finally {
        if (session === this.session && this.sendingRef === clientRef) {
          this.sendingRef = null;
        }
      }
    },

    handleSendError(error, clientRef) {
      const response = error?.response;
      if (!response) {
        // The request may have reached the server: never assume it failed.
        this.replaceOutgoing(clientRef, {
          client_ref: clientRef,
          chat_id: this.activeChatId,
          status: 'uncertain',
          error_code: 'network',
        });
        return 'uncertain';
      }
      if (response.data?.client_ref) {
        this.replaceOutgoing(clientRef, response.data);
        return response.data.error === 'throttled' ? 'throttled' : 'failed';
      }
      this.replaceOutgoing(clientRef, null);
      if (response.data?.error === 'connection_expired') this.expire();
      return response.data?.error || 'failed';
    },

    // "Verify": the server compares my newest messages with the uncertain one.
    async verifyOutgoing() {
      await this.loadThread();
    },

    // Returns the text typed in this tab, if any, so it can be edited again.
    async dismissOutgoing(clientRef) {
      try {
        await MsTeamsAPI.dismissOutgoing(clientRef);
      } catch (error) {
        if (error?.response?.status !== 404) throw error;
      }
      const text = this.outgoing.find(
        item => item.client_ref === clientRef
      )?.text;
      this.replaceOutgoing(clientRef, null);
      return text || '';
    },

    async fetchUnreadCount() {
      const session = this.session;
      try {
        const { data } = await MsTeamsAPI.getUnreadCount();
        if (session !== this.session) return;
        this.unreadCount = Number(data.unread_count) || 0;
        if (!data.connected) this.stopBadgePolling();
      } catch (error) {
        // The badge is best effort; the next poll tries again, unless the
        // session cannot reach Teams at all (404).
        if (error?.response?.status === 404) this.stopBadgePolling();
      }
    },

    startBadgePolling() {
      if (badgeTimer || isImpersonating()) return;
      this.fetchUnreadCount();
      badgeTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        this.fetchUnreadCount();
      }, TEAMS_POLL_INTERVAL);
    },

    stopBadgePolling() {
      if (badgeTimer) clearInterval(badgeTimer);
      badgeTimer = null;
    },

    async requestSync() {
      try {
        await MsTeamsAPI.sync();
        return true;
      } catch (error) {
        if (error?.response?.status === 429) return false;
        throw error;
      }
    },

    // Periodic refresh: the list is cheap (local data); the open thread is
    // read from Microsoft again only when its last message changed.
    async refresh() {
      const changed = await this.fetchChats();
      if (changed) {
        await this.loadThread();
        await this.markRead(this.activeChatId);
      }
      await this.fetchUnreadCount();
    },
  },
});
