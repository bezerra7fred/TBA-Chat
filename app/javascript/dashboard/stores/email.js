import { defineStore } from 'pinia';
import EmailAPI from 'dashboard/api/email';

export const EMAIL_FOLDERS = ['inbox', 'sentitems', 'drafts', 'deleteditems'];
export const EMAIL_POLL_INTERVAL = 45000;

let badgeTimer = null;
let sessionCounter = 0;

const errorCode = error => error?.response?.data?.error || 'unknown';

export const useEmailStore = defineStore('email', {
  state: () => ({
    connection: { connected: false, status: null, email: null },
    isConfigured: true,
    isConnectionLoaded: false,
    unreadCount: 0,
    folders: EMAIL_FOLDERS.map(key => ({ key, unread_count: 0 })),
    activeFolder: 'inbox',
    messages: [],
    nextCursor: null,
    searchCursor: null,
    searchQuery: '',
    isLoadingList: false,
    pagesLoaded: 0,
    activeMessage: null,
    isLoadingMessage: false,
    lastError: null,
    session: 0,
  }),

  getters: {
    isConnected: state => Boolean(state.connection.connected),
    isExpired: state => state.connection.status === 'expired',
    isSearching: state => state.searchQuery.length > 0,
    hasMore: state => Boolean(state.nextCursor || state.searchCursor),
  },

  actions: {
    resetForUserChange() {
      this.stopBadgePolling();
      sessionCounter += 1;
      this.$reset();
      this.session = sessionCounter;
    },

    async fetchConnection() {
      const session = this.session;
      const { data } = await EmailAPI.getConnection();
      if (session !== this.session) return;
      this.isConfigured = data.configured !== false;
      this.connection = {
        connected: Boolean(data.connected),
        status: data.status || null,
        email: data.email || null,
      };
      this.isConnectionLoaded = true;
    },

    async connect() {
      const { data } = await EmailAPI.authorize();
      window.location.assign(data.url);
    },

    async disconnect() {
      await EmailAPI.disconnect();
      this.resetForUserChange();
      this.isConnectionLoaded = true;
    },

    async fetchUnreadCount() {
      const session = this.session;
      try {
        const { data } = await EmailAPI.getUnreadCount();
        if (session !== this.session) return;
        this.unreadCount = Number(data.unread_count) || 0;
        if (!data.connected) this.stopBadgePolling();
      } catch {
        // The badge is best effort; the next poll tries again.
      }
    },

    // The sidebar badge polls on its own; it stops when there is no mailbox.
    startBadgePolling() {
      if (badgeTimer) return;
      this.fetchUnreadCount();
      badgeTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        this.fetchUnreadCount();
      }, EMAIL_POLL_INTERVAL);
    },

    stopBadgePolling() {
      if (badgeTimer) clearInterval(badgeTimer);
      badgeTimer = null;
    },

    async fetchFolders() {
      const session = this.session;
      const { data } = await EmailAPI.getFolders();
      if (session !== this.session) return;
      this.folders = data.folders;
      const inbox = data.folders.find(folder => folder.key === 'inbox');
      if (inbox) this.unreadCount = inbox.unread_count;
    },

    setFolder(folder) {
      if (!EMAIL_FOLDERS.includes(folder)) return;
      this.activeFolder = folder;
      this.searchQuery = '';
      this.activeMessage = null;
    },

    async fetchMessages({ append = false } = {}) {
      const session = this.session;
      const params = { folder: this.activeFolder };
      if (this.searchQuery) params.q = this.searchQuery;
      if (append && this.searchCursor) params.search_cursor = this.searchCursor;
      if (append && this.nextCursor) params.cursor = this.nextCursor;

      this.isLoadingList = true;
      try {
        const { data } = await EmailAPI.getMessages(params);
        if (session !== this.session) return;
        this.messages = append
          ? [...this.messages, ...data.messages]
          : data.messages;
        this.nextCursor = data.next_cursor || null;
        this.searchCursor = data.search_cursor || null;
        this.pagesLoaded = append ? this.pagesLoaded + 1 : 1;
        this.lastError = null;
      } catch (error) {
        if (session === this.session) this.lastError = errorCode(error);
        throw error;
      } finally {
        if (session === this.session) this.isLoadingList = false;
      }
    },

    async search(query) {
      this.searchQuery = (query || '').trim().slice(0, 200);
      this.nextCursor = null;
      this.searchCursor = null;
      await this.fetchMessages();
    },

    async openMessage(messageId) {
      const session = this.session;
      this.isLoadingMessage = true;
      try {
        const { data } = await EmailAPI.getMessage(messageId);
        if (session !== this.session) return;
        this.activeMessage = data;
        if (!data.is_read) await this.setRead(messageId, true);
      } finally {
        if (session === this.session) this.isLoadingMessage = false;
      }
    },

    closeMessage() {
      this.activeMessage = null;
    },

    async setRead(messageId, isRead) {
      await EmailAPI.setRead(messageId, isRead);
      const item = this.messages.find(message => message.id === messageId);
      const changed = item && item.is_read !== isRead;
      if (item) item.is_read = isRead;
      if (this.activeMessage?.id === messageId)
        this.activeMessage.is_read = isRead;
      if (changed && this.activeFolder === 'inbox') {
        this.unreadCount = Math.max(0, this.unreadCount + (isRead ? -1 : 1));
      }
    },

    async send(payload) {
      await EmailAPI.send(payload);
    },

    async respond(messageId, action, payload) {
      await EmailAPI.respond(messageId, action, payload);
    },

    async requestSync() {
      try {
        await EmailAPI.sync();
        return true;
      } catch (error) {
        if (error?.response?.status === 429) return false;
        throw error;
      }
    },

    // Refreshes what the open tab shows without losing older pages or a search.
    async refresh() {
      await this.fetchFolders();
      if (!this.isSearching && this.pagesLoaded <= 1) {
        await this.fetchMessages();
      }
    },
  },
});
