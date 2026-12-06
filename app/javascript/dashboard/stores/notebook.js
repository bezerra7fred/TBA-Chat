import { defineStore } from 'pinia';
import NotebookAPI from 'dashboard/api/notebook';

// Survives $reset so an in-flight load from the previous user can be detected
// and discarded instead of painting the old tabs over the new session.
let sessionCounter = 0;

// Per-tab save sequence: a reply is applied only when it is newer than the
// last one applied, so a late reply cannot roll the tab back.
const saveSequence = new Map();

export const useNotebookStore = defineStore('notebook', {
  state: () => ({
    tabs: [],
    archivedTabs: [],
    activeTabId: null,
    isOpen: false,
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
  },

  actions: {
    async load() {
      if (this.isLoading) return;
      const session = this.session;
      this.isLoading = true;
      try {
        const { data } = await NotebookAPI.getState();
        if (session !== this.session) return;
        this.tabs = data.tabs || [];
        this.archivedTabs = data.archived_tabs || [];
        this.activeTabId = data.active_tab_id ?? null;
        this.maxTabs = data.max_tabs ?? this.maxTabs;
        this.maxNotes = data.max_notes ?? this.maxNotes;
        this.maxTitleLength = data.max_title_length ?? this.maxTitleLength;
        this.maxContentLength =
          data.max_content_length ?? this.maxContentLength;
        this.isLoaded = true;
      } finally {
        if (session === this.session) this.isLoading = false;
      }
    },

    // Drop every trace of the previous user and invalidate loads still in
    // flight, so their response cannot repopulate the store.
    resetForUserChange() {
      sessionCounter += 1;
      saveSequence.clear();
      this.$reset();
      this.session = sessionCounter;
    },

    open() {
      this.isOpen = true;
    },

    close() {
      this.isOpen = false;
    },

    applyContent(tabId, content) {
      const tab = this.tabs.find(item => item.id === tabId);
      if (tab) tab.content = content;
    },

    async createTab(title) {
      const { data } = await NotebookAPI.createTab({ title });
      this.tabs.push(data);
      await this.setActiveTab(data.id);
      return data;
    },

    async renameTab(tabId, title) {
      const { data } = await NotebookAPI.updateTab(tabId, { title });
      this.replaceTab(data);
      return data;
    },

    // The local text is never replaced by the server reply: it is either what
    // was sent or something typed after it. A reply older than one already
    // applied is ignored entirely.
    async saveContent(tabId, content) {
      const sequence = saveSequence.get(tabId) || { sent: 0, applied: 0 };
      sequence.sent += 1;
      const mine = sequence.sent;
      saveSequence.set(tabId, sequence);
      const before = this.tabs.find(item => item.id === tabId)?.content;
      this.markSaving(tabId, true);
      this.saveError = false;
      try {
        const { data } = await NotebookAPI.updateTab(tabId, { content });
        if (mine > sequence.applied) {
          sequence.applied = mine;
          const local = this.tabs.find(item => item.id === tabId);
          if (local && local.content === before) local.content = content;
          this.replaceTab(data);
          this.lastSavedAt = data.updated_at;
        }
        return data;
      } catch (error) {
        this.saveError = true;
        throw error;
      } finally {
        this.markSaving(tabId, false);
      }
    },

    // Closing archives the note on the server: it leaves the tab bar and shows
    // up in the archived list with its content kept.
    async closeTab(tabId) {
      this.applyNotebookState(await this.requestArchive(tabId));
    },

    // Archives on the server without touching local state, so the caller can
    // settle edits that landed while the request was in flight first.
    async requestArchive(tabId) {
      const { data } = await NotebookAPI.archiveTab(tabId);
      return data;
    },

    // Keeps the archived list in step with text saved after archiving.
    refreshArchivedNote(tab) {
      const note = this.archivedTabs.find(item => item.id === tab.id);
      if (!note) return;
      const flat = (tab.content || '').replace(/\s+/g, ' ').trim();
      note.title = tab.title ?? note.title;
      note.updated_at = tab.updated_at ?? note.updated_at;
      note.excerpt = flat.length > 120 ? `${flat.slice(0, 117)}...` : flat;
    },

    async reopenTab(tabId) {
      const { data } = await NotebookAPI.reopenTab(tabId);
      this.applyNotebookState(data);
    },

    async deleteNote(tabId) {
      const { data } = await NotebookAPI.deleteTab(tabId);
      this.applyNotebookState(data);
    },

    // Tabs still open keep their local text: it is never older than the
    // server copy, and a pending autosave must not be reverted by this reply.
    applyNotebookState(data) {
      const localContent = new Map(this.tabs.map(tab => [tab.id, tab.content]));
      this.tabs = (data.tabs || []).map(tab =>
        localContent.has(tab.id)
          ? { ...tab, content: localContent.get(tab.id) }
          : tab
      );
      this.archivedTabs = data.archived_tabs || [];
      this.activeTabId = data.active_tab_id ?? null;
    },

    async setActiveTab(tabId) {
      this.activeTabId = tabId;
      try {
        const { data } = await NotebookAPI.updateActiveTab(tabId);
        this.activeTabId = data.active_tab_id ?? tabId;
      } catch {
        // The local selection stands; the next tab action retries the server
        // state instead of blocking the user while offline.
      }
    },

    // Server metadata (title, dates) is taken; the body stays local, since a
    // rename or save reply may carry text older than what is on screen.
    replaceTab(tab) {
      const index = this.tabs.findIndex(item => item.id === tab.id);
      if (index >= 0) {
        const local = this.tabs[index];
        this.tabs.splice(index, 1, {
          ...local,
          ...tab,
          content: local.content,
        });
      }
    },

    markSaving(tabId, saving) {
      const ids = new Set(this.savingTabIds);
      if (saving) ids.add(tabId);
      else ids.delete(tabId);
      this.savingTabIds = [...ids];
    },
  },
});
