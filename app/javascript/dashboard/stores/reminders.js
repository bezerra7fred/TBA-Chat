import { defineStore } from 'pinia';
import RemindersAPI from 'dashboard/api/reminders';
import { isDue, reminderKey } from 'dashboard/helper/reminders';

// Reminders already shown in this tab. sessionStorage survives a reload of
// the same tab, so reopening the app does not show the same reminder twice.
const SHOWN_KEY = 'tba-reminders-shown';
const MUTED_KEY = 'tba-reminders-muted';
const MAX_SHOWN = 500;

const readShown = () => {
  try {
    return JSON.parse(window.sessionStorage.getItem(SHOWN_KEY)) || [];
  } catch {
    return [];
  }
};

const writeShown = keys => {
  try {
    window.sessionStorage.setItem(SHOWN_KEY, JSON.stringify(keys));
  } catch {
    // Storage can be blocked; the keys still live in memory.
  }
};

const readMuted = () => {
  try {
    return window.localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
};

const byTime = (a, b) =>
  Date.parse(a.remind_at) - Date.parse(b.remind_at) || a.id - b.id;

// Survives $reset, so an answer for the previous user is dropped.
let sessionCounter = 0;

export const useRemindersStore = defineStore('reminders', {
  state: () => ({
    reminders: [],
    isLoaded: false,
    isLoading: false,
    loadError: false,
    lastFetchedAt: 0,
    maxMessageLength: 500,
    isOpen: false,
    showRequest: 0,
    editRequest: null,
    queue: [],
    shownKeys: readShown(),
    muted: readMuted(),
    session: 0,
  }),

  getters: {
    upcoming: state =>
      state.reminders.filter(item => item.status === 'pending').sort(byTime),
    completed: state =>
      state.reminders
        .filter(item => item.status === 'done')
        .sort((a, b) => byTime(b, a)),
    currentAlert: state =>
      state.reminders.find(item => item.id === state.queue[0]) || null,
    queuedCount: state => state.queue.length,
  },

  actions: {
    async load() {
      if (this.isLoading) return;
      const { session } = this;
      this.isLoading = true;
      try {
        const { data } = await RemindersAPI.get();
        if (session !== this.session) return;
        this.reminders = data.reminders || [];
        this.maxMessageLength = data.max_message_length ?? 500;
        this.isLoaded = true;
        this.loadError = false;
        this.lastFetchedAt = Date.now();
        this.pruneQueue();
      } catch (error) {
        if (session === this.session) this.loadError = true;
        throw error;
      } finally {
        if (session === this.session) this.isLoading = false;
      }
    },

    upsert(reminder) {
      const index = this.reminders.findIndex(item => item.id === reminder.id);
      if (index === -1) this.reminders.push(reminder);
      else this.reminders.splice(index, 1, reminder);
      this.pruneQueue();
      return reminder;
    },

    async send(request) {
      const { session } = this;
      const { data } = await request();
      return session === this.session ? this.upsert(data) : null;
    },

    create(payload) {
      return this.send(() => RemindersAPI.create(payload));
    },

    update(id, payload) {
      return this.send(() => RemindersAPI.update(id, payload));
    },

    complete(id) {
      return this.send(() => RemindersAPI.complete(id));
    },

    reopen(id) {
      return this.send(() => RemindersAPI.reopen(id));
    },

    async remove(id) {
      const { session } = this;
      await RemindersAPI.delete(id);
      if (session !== this.session) return;
      this.reminders = this.reminders.filter(item => item.id !== id);
      this.pruneQueue();
    },

    // Puts every due reminder that was not shown in this tab at the end of
    // the popup queue, oldest first, and returns the ones just added.
    collectDue(now = Date.now()) {
      const added = this.reminders
        .filter(
          item =>
            isDue(item, now) &&
            !this.queue.includes(item.id) &&
            !this.shownKeys.includes(reminderKey(item))
        )
        .sort(byTime);
      this.queue.push(...added.map(item => item.id));
      return added;
    },

    // A queued reminder leaves the queue once it is resolved, deleted, turned
    // off or moved to a later time.
    pruneQueue(now = Date.now()) {
      this.queue = this.queue.filter(id => {
        const reminder = this.reminders.find(item => item.id === id);
        return reminder && isDue(reminder, now);
      });
    },

    markShown(reminder) {
      const key = reminderKey(reminder);
      if (this.shownKeys.includes(key)) return;
      this.shownKeys = [...this.shownKeys, key].slice(-MAX_SHOWN);
      writeShown(this.shownKeys);
    },

    dismissCurrent() {
      this.queue = this.queue.slice(1);
    },

    setMuted(muted) {
      this.muted = muted;
      try {
        window.localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
      } catch {
        // Storage can be blocked; the choice lasts for this page.
      }
    },

    // Sidebar entry: opens the panel and never closes it.
    show() {
      this.isOpen = true;
      this.showRequest += 1;
    },

    close() {
      this.isOpen = false;
      this.editRequest = null;
    },

    // Opens the panel on the form; id null means a new reminder.
    edit(id = null) {
      this.isOpen = true;
      this.editRequest = { id };
    },

    // Drops every trace of the previous user, including what was shown.
    resetForUserChange() {
      sessionCounter += 1;
      this.$reset();
      this.shownKeys = [];
      writeShown([]);
      this.session = sessionCounter;
    },
  },
});
