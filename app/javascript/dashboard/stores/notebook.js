import { defineStore } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';

// Survives $reset so an in-flight load from the previous user can be detected
// and discarded instead of painting the old tabs over the new session.
let sessionCounter = 0;

// Every request that writes a note (content, title, archive, reopen, delete)
// goes through that note's queue: it starts only after the previous request
// for the same note has answered, so the server applies them in the order they
// were made and an older write can never land after a newer one. Tab selection
// has a queue of its own. An idle queue sends the request at once.
const ACTIVE_TAB_QUEUE = 'active-tab';
const queues = new WeakMap();

const enqueue = (store, key, task) => {
  if (!queues.has(store)) queues.set(store, new Map());
  const queue = queues.get(store);
  const previous = queue.get(key);
  const run = previous ? previous.then(task) : task();
  const settled = run.then(
    () => {},
    () => {}
  );
  queue.set(key, settled);
  settled.then(() => {
    if (queue.get(key) === settled) queue.delete(key);
  });
  return run;
};

// Sends a write through its queue and hands the answer to `apply`. A request
// of a previous user is not sent, and an answer that arrives after the user
// changed is dropped (resolves to null).
const queuedWrite = (store, key, send, apply) => {
  const { session } = store;
  return enqueue(store, key, async () => {
    if (session !== store.session) return null;
    const { data } = await store.guardLock(send());
    return session === store.session ? apply(data) : null;
  });
};

// A 401 marked notebook_lock means the notebook has a password and this
// session is not (or no longer) unlocked; it is not an expired login.
export const isNotebookLockError = error =>
  error?.response?.status === 401 && !!error?.response?.data?.notebook_lock;

// Title, date and excerpt only move forward: an answer built before a newer
// save or rename of a note (an archive answer lists every note) keeps what is
// already on screen. A missing date never counts as older.
const META_FIELDS = ['title', 'updated_at', 'excerpt'];

const isOlder = (incoming, current) =>
  Date.parse(incoming?.updated_at) < Date.parse(current?.updated_at);

const withNewerMeta = (local, incoming) => {
  if (!isOlder(incoming, local)) return { ...local, ...incoming };
  const kept = {};
  META_FIELDS.forEach(field => {
    if (field in local) kept[field] = local[field];
  });
  return { ...local, ...incoming, ...kept };
};

export const useNotebookStore = defineStore('notebook', {
  state: () => ({
    tabs: [],
    archivedTabs: [],
    activeTabId: null,
    isOpen: false,
    showRequest: 0,
    isLoaded: false,
    isLoading: false,
    savingTabIds: [],
    saveError: false,
    lastSavedAt: null,
    maxTabs: 20,
    maxNotes: 200,
    maxTitleLength: 80,
    maxContentLength: 100000,
    session: 0,
    // Screen lock: the unlock token stays in memory only, so a reload, a
    // logout or another browser tab starts locked again.
    locked: false,
    passwordProtected: false,
    unlockToken: null,
  }),

  getters: {
    activeTab: state =>
      state.tabs.find(tab => tab.id === state.activeTabId) || null,
    isSaving: state => state.savingTabIds.length > 0,
    hasNoteRoom: state =>
      state.tabs.length + state.archivedTabs.length < state.maxNotes,
    canAddTab() {
      return this.tabs.length < this.maxTabs && this.hasNoteRoom;
    },
    // Extra argument for the API calls: the token, only when there is one.
    unlockArgs: state => (state.unlockToken ? [state.unlockToken] : []),
  },

  actions: {
    async load() {
      if (this.isLoading) return;
      const session = this.session;
      this.isLoading = true;
      try {
        const { data } = await NotebookAPI.getState(...this.unlockArgs);
        if (session !== this.session) return;
        this.maxTabs = data.max_tabs ?? this.maxTabs;
        this.maxNotes = data.max_notes ?? this.maxNotes;
        this.maxTitleLength = data.max_title_length ?? this.maxTitleLength;
        this.maxContentLength =
          data.max_content_length ?? this.maxContentLength;
        this.passwordProtected = !!data.password_protected;
        this.locked = !!data.locked;
        if (this.locked) this.unlockToken = null;
        this.tabs = data.tabs || [];
        this.archivedTabs = data.archived_tabs || [];
        this.activeTabId = data.active_tab_id ?? null;
        this.isLoaded = true;
      } finally {
        if (session === this.session) this.isLoading = false;
      }
    },

    // Drop every trace of the previous user and invalidate requests still in
    // flight, so their answers cannot repopulate the store.
    resetForUserChange() {
      sessionCounter += 1;
      queues.delete(this);
      this.$reset();
      this.session = sessionCounter;
    },

    // Passes a request through and locks the notebook when the server says
    // this session is not unlocked.
    async guardLock(request) {
      try {
        return await request;
      } catch (error) {
        if (isNotebookLockError(error)) this.lockOut();
        throw error;
      }
    },

    // Back to the lock screen: the notes leave memory and requests still
    // queued are dropped (their text stays in the local drafts).
    lockOut() {
      sessionCounter += 1;
      queues.delete(this);
      Object.assign(this, {
        session: sessionCounter,
        locked: true,
        passwordProtected: true,
        unlockToken: null,
        tabs: [],
        archivedTabs: [],
        activeTabId: null,
        savingTabIds: [],
        saveError: false,
        isLoading: false,
        isLoaded: true,
      });
    },

    // Resolves to true when the notebook opened. A wrong password rejects
    // with the server error (401, or 429 after too many attempts).
    async unlock(password) {
      const { session } = this;
      const { data } = await NotebookAPI.unlock(password);
      if (session !== this.session) return false;
      this.unlockToken = data.unlock_token;
      this.isLoaded = false;
      await this.load();
      return !this.locked;
    },

    // Sets or changes the password; this session stays unlocked. An answer
    // that lands after the window closed must not bring the token back: a
    // lock on close changed the session, and a first password set while the
    // window was closing locks now, as the close would have done.
    async setPassword(password, currentPassword) {
      const { session, isOpen: wasOpen } = this;
      const { data } = await NotebookAPI.setPassword(
        password,
        currentPassword,
        ...this.unlockArgs
      );
      if (session !== this.session) return;
      this.passwordProtected = true;
      if (wasOpen && !this.isOpen) {
        this.close();
        return;
      }
      this.unlockToken = data.unlock_token;
    },

    async removePassword(currentPassword) {
      await NotebookAPI.removePassword(currentPassword, ...this.unlockArgs);
      this.passwordProtected = false;
      this.unlockToken = null;
    },

    open() {
      this.isOpen = true;
    },

    // Sidebar entry: always brings the window up (never closes it) and asks
    // the window to restore itself when minimized.
    show() {
      this.isOpen = true;
      this.showRequest += 1;
    },

    // With a password, closing the window locks the notebook again: the
    // token, the notes and the queued requests leave memory, and the next
    // open loads the state from the server, so it asks for the password. The
    // window saves or drafts the open text before it closes.
    close() {
      this.isOpen = false;
      if (!this.passwordProtected || this.locked) return;
      this.lockOut();
      this.isLoaded = false;
    },

    applyContent(tabId, content) {
      const tab = this.tabs.find(item => item.id === tabId);
      if (tab) tab.content = content;
    },

    // A new note has no id until the server answers, so nothing else can
    // write to it before this request ends: it needs no queue.
    async createTab(title) {
      const session = this.session;
      const { data } = await this.guardLock(
        NotebookAPI.createTab({ title }, ...this.unlockArgs)
      );
      if (session !== this.session) return null;
      this.tabs.push(data);
      await this.setActiveTab(data.id);
      return data;
    },

    renameTab(tabId, title) {
      return queuedWrite(
        this,
        tabId,
        () => NotebookAPI.updateTab(tabId, { title }, ...this.unlockArgs),
        data => {
          this.replaceTab(data);
          return data;
        }
      );
    },

    // `content` may be a function read when the save starts: a save that
    // waited in the queue then sends the latest text, and nothing is sent when
    // it returns undefined. The local text is never replaced by the answer: it
    // is either what was sent or something typed after it.
    saveContent(tabId, content) {
      const session = this.session;
      const lazy = typeof content === 'function';
      const localAtCall = this.tabs.find(item => item.id === tabId)?.content;
      return enqueue(this, tabId, async () => {
        if (session !== this.session) return null;
        const text = lazy ? content() : content;
        if (text === undefined) return null;
        const before = lazy ? text : localAtCall;
        this.markSaving(tabId, true);
        this.saveError = false;
        try {
          const { data } = await this.guardLock(
            NotebookAPI.updateTab(tabId, { content: text }, ...this.unlockArgs)
          );
          if (session !== this.session) return null;
          const local = this.tabs.find(item => item.id === tabId);
          if (local && local.content === before) local.content = text;
          this.replaceTab(data);
          if (!isOlder(data, { updated_at: this.lastSavedAt })) {
            this.lastSavedAt = data.updated_at;
          }
          return data;
        } catch (error) {
          if (session === this.session) this.saveError = true;
          throw error;
        } finally {
          this.markSaving(tabId, false);
        }
      });
    },

    // Closing archives the note on the server: it leaves the tab bar and shows
    // up in the archived list with its content kept.
    async closeTab(tabId) {
      const data = await this.requestArchive(tabId);
      if (data) this.applyNotebookState(data);
    },

    // Archives on the server without touching local state, so the caller can
    // settle edits that landed while the request was in flight first.
    // Resolves to null when the user changed meanwhile.
    requestArchive(tabId) {
      return queuedWrite(
        this,
        tabId,
        () => NotebookAPI.archiveTab(tabId, ...this.unlockArgs),
        data => data
      );
    },

    // Keeps the archived list in step with text saved after archiving.
    refreshArchivedNote(tab) {
      const note = this.archivedTabs.find(item => item.id === tab.id);
      if (!note || isOlder(tab, note)) return;
      const flat = (tab.content || '').replace(/\s+/g, ' ').trim();
      note.title = tab.title ?? note.title;
      note.updated_at = tab.updated_at ?? note.updated_at;
      note.excerpt = flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
    },

    reopenTab(tabId) {
      return queuedWrite(
        this,
        tabId,
        () => NotebookAPI.reopenTab(tabId, ...this.unlockArgs),
        data => this.applyNotebookState(data, { followActive: true })
      );
    },

    deleteNote(tabId) {
      return queuedWrite(
        this,
        tabId,
        () => NotebookAPI.deleteTab(tabId, ...this.unlockArgs),
        data => this.applyNotebookState(data)
      );
    },

    // Tabs still open keep their local text: it is never older than the
    // server copy, and a pending autosave must not be reverted by this reply.
    // The selection stays where the user left it while that tab is open,
    // since the answer may predate a newer selection; a reopen selects the
    // reopened note.
    applyNotebookState(data, { followActive = false } = {}) {
      const localTabs = new Map(this.tabs.map(tab => [tab.id, tab]));
      const localNotes = new Map(
        this.archivedTabs.map(note => [note.id, note])
      );
      this.tabs = (data.tabs || []).map(tab => {
        const local = localTabs.get(tab.id);
        return local
          ? { ...withNewerMeta(local, tab), content: local.content }
          : tab;
      });
      this.archivedTabs = (data.archived_tabs || []).map(note => {
        const local = localNotes.get(note.id);
        return local ? withNewerMeta(local, note) : note;
      });
      const keepsSelection =
        !followActive && this.tabs.some(tab => tab.id === this.activeTabId);
      if (!keepsSelection) this.activeTabId = data.active_tab_id ?? null;
    },

    async setActiveTab(tabId) {
      this.activeTabId = tabId;
      try {
        await queuedWrite(
          this,
          ACTIVE_TAB_QUEUE,
          () => NotebookAPI.updateActiveTab(tabId, ...this.unlockArgs),
          data => {
            // An answer for a tab the user already left must not switch back.
            if (this.activeTabId === tabId) {
              this.activeTabId = data.active_tab_id ?? tabId;
            }
          }
        );
      } catch {
        // The local selection stands; the next tab action retries the server
        // state instead of blocking the user while offline.
      }
    },

    // Server metadata (title, dates) is taken unless it is older than what is
    // on screen; the body stays local, since a rename or save reply may carry
    // text older than what is on screen.
    replaceTab(tab) {
      const index = this.tabs.findIndex(item => item.id === tab.id);
      if (index < 0) return;
      const local = this.tabs[index];
      this.tabs.splice(index, 1, {
        ...withNewerMeta(local, tab),
        content: local.content,
      });
    },

    markSaving(tabId, saving) {
      const ids = new Set(this.savingTabIds);
      if (saving) ids.add(tabId);
      else ids.delete(tabId);
      this.savingTabIds = [...ids];
    },
  },
});
