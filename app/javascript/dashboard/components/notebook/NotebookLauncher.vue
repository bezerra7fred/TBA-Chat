<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useWindowSize } from '@vueuse/core';
import { useMapGetter } from 'dashboard/composables/store';
import { useNotebookStore } from 'dashboard/stores/notebook';

const AUTOSAVE_DELAY = 600;
const RETRY_DELAY = 5000;
const DRAFT_KEY = 'tba-notebook-drafts';
const EXCERPT_LENGTH = 120;

const store = useNotebookStore();
const route = useRoute();
const currentUserId = useMapGetter('getCurrentUserID');
const { width: viewportWidth } = useWindowSize();
const { t } = useI18n();

const loadedForUserId = ref(null);

const isMinimized = ref(false);
const textareaRef = ref(null);
const titleInputRef = ref(null);
const editingTabId = ref(null);
const editingTitle = ref('');
const pendingDeleteNote = ref(null);
const showList = ref(false);
const archivingTabIds = ref(new Set());
const notice = ref('');
const dirtyTabIds = ref(new Set());

// Screen lock (optional password). The unlock token lives in the store's
// memory only; nothing about it is written to local storage.
const unlockInputRef = ref(null);
const unlockPassword = ref('');
const unlockError = ref('');
const isUnlocking = ref(false);
const showLockMenu = ref(false);
const passwordDialog = ref(null);
const passwordForm = reactive({ current: '', next: '', confirm: '' });
const passwordError = ref('');
const isSavingPassword = ref(false);
const lockNotice = ref('');
const PASSWORD_MIN = 4;
const PASSWORD_MAX = 72;

const saveTimers = new Map();
const retryTimers = new Map();
// The store sends the writes of a note one at a time and in order (see
// stores/notebook.js). Here `pendingSaves` merges the saves of a note still
// waiting in that queue, and `noteWork` lets a flow wait until the saves and
// draft recoveries started here have finished, bookkeeping included.
const pendingSaves = new Map();
const noteWork = new Map();

const activeTab = computed(() => store.activeTab);
const savedAtLabel = computed(() =>
  store.lastSavedAt
    ? new Date(store.lastSavedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
);
const editedAtLabel = computed(() =>
  activeTab.value?.updated_at
    ? new Date(activeTab.value.updated_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
);
const isArchivingActiveTab = computed(
  () => !!activeTab.value && archivingTabIds.value.has(activeTab.value.id)
);
const hasDirtyActiveTab = computed(
  () => activeTab.value && dirtyTabIds.value.has(activeTab.value.id)
);

const excerptOf = text => {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT_LENGTH
    ? `${flat.slice(0, EXCERPT_LENGTH - 3)}...`
    : flat;
};

const formatDate = value =>
  value
    ? new Date(value).toLocaleString([], {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

// The list reads like a folder of text files: open notes first, then the
// archived ones the server returns newest first.
const noteGroups = computed(() => [
  {
    key: 'open',
    label: 'NOTEBOOK.OPEN_SECTION',
    empty: 'NOTEBOOK.EMPTY',
    archived: false,
    notes: store.tabs.map(tab => ({
      id: tab.id,
      title: tab.title,
      updated_at: tab.updated_at,
      excerpt: excerptOf(tab.content),
    })),
  },
  {
    key: 'archived',
    label: 'NOTEBOOK.ARCHIVED_SECTION',
    empty: 'NOTEBOOK.ARCHIVED_EMPTY',
    archived: true,
    notes: store.archivedTabs,
  },
]);

// The window is opened from the sidebar ("Bloco de Notas") or Ctrl/Cmd+Alt+N
// and floats in the bottom-right corner, inside the viewport with a margin.
// At 375 px it fills the width instead of keeping the desktop 26rem box.
const panelStyle = computed(() => {
  const viewport = viewportWidth.value || 0;
  if (viewport && viewport <= 640) {
    return {
      bottom: '12px',
      maxHeight: 'calc(100vh - 24px)',
      left: '12px',
      right: '12px',
      width: 'auto',
      maxWidth: `${Math.max(viewport - 24, 240)}px`,
    };
  }
  return {
    bottom: '24px',
    maxHeight: 'calc(100vh - 48px)',
    right: '24px',
    width: '26rem',
    maxWidth: 'calc(100vw - 3rem)',
  };
});

const readDrafts = () => {
  try {
    return JSON.parse(window.localStorage.getItem(DRAFT_KEY)) || {};
  } catch {
    return {};
  }
};

const writeDrafts = drafts => {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  } catch {
    // Storage can be unavailable in private mode; the in-memory draft and the
    // retry still protect the text during this session.
  }
};

const setDraft = (tabId, content) => {
  const drafts = readDrafts();
  drafts[tabId] = { content };
  writeDrafts(drafts);
};

const removeDraft = tabId => {
  const drafts = readDrafts();
  delete drafts[tabId];
  writeDrafts(drafts);
};

// A draft goes only while it still holds the text the server confirmed; a
// newer one written meanwhile stays.
const removeDraftIfMatches = (tabId, content) => {
  const drafts = readDrafts();
  if (drafts[tabId]?.content !== content) return;
  delete drafts[tabId];
  writeDrafts(drafts);
};

const clearTimer = timers => tabId => {
  if (timers.has(tabId)) {
    clearTimeout(timers.get(tabId));
    timers.delete(tabId);
  }
};
const clearSaveTimer = clearTimer(saveTimers);
const clearRetryTimer = clearTimer(retryTimers);

const track = (tabId, promise) => {
  const work = Promise.all([noteWork.get(tabId), promise.catch(() => {})]);
  noteWork.set(tabId, work);
  work.then(() => {
    if (noteWork.get(tabId) === work) noteWork.delete(tabId);
  });
  return promise;
};

// Waits for every save and recovery of the note started here, including the
// ones added while waiting.
const settleNote = async tabId => {
  const work = noteWork.get(tabId);
  if (!work) return;
  await work;
  if (noteWork.get(tabId) !== work) await settleNote(tabId);
};

// Drafts are keyed by tab id, not user, so leaving the account or switching
// users on the same browser must drop them instead of showing them to the
// next person.
const discardLocalDrafts = () => {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Storage unavailable: nothing was stored beyond this session.
  }
  dirtyTabIds.value.clear();
  [...saveTimers.keys()].forEach(clearSaveTimer);
  [...retryTimers.keys()].forEach(clearRetryTimer);
  editingTabId.value = null;
  pendingDeleteNote.value = null;
  showList.value = false;
  notice.value = '';
  archivingTabIds.value = new Set();
  pendingSaves.clear();
  noteWork.clear();
  loadedForUserId.value = null;
  unlockPassword.value = '';
  unlockError.value = '';
  showLockMenu.value = false;
  passwordDialog.value = null;
  lockNotice.value = '';
  store.resetForUserChange();
};

const focusTextarea = async () => {
  await nextTick();
  textareaRef.value?.focus();
};

const focusUnlock = async () => {
  await nextTick();
  unlockInputRef.value?.focus();
};

// Resolves to true when the save went through or had nothing to send. The
// text is read when the save leaves the queue, so it is always the newest. A
// failed save keeps the newest text as a draft and is retried later.
const persist = tabId => {
  if (pendingSaves.has(tabId)) return pendingSaves.get(tabId);
  let started = false;
  let sent;
  const saved = store
    .saveContent(tabId, () => {
      started = true;
      pendingSaves.delete(tabId);
      clearSaveTimer(tabId);
      clearRetryTimer(tabId);
      const tab = store.tabs.find(item => item.id === tabId);
      if (!tab || !dirtyTabIds.value.has(tabId)) return undefined;
      sent = tab.content;
      return sent;
    })
    .then(
      () => {
        if (sent === undefined) return true;
        if (store.tabs.find(item => item.id === tabId)?.content === sent) {
          dirtyTabIds.value.delete(tabId);
        }
        removeDraftIfMatches(tabId, sent);
        return true;
      },
      () => {
        const tab = store.tabs.find(item => item.id === tabId);
        if (tab && dirtyTabIds.value.has(tabId)) setDraft(tabId, tab.content);
        clearRetryTimer(tabId);
        retryTimers.set(
          tabId,
          setTimeout(() => persist(tabId), RETRY_DELAY)
        );
        return false;
      }
    );
  if (!started) pendingSaves.set(tabId, saved);
  return track(tabId, saved);
};

// Saves until no unsaved text is left for the tab or a save fails.
const saveUntilClean = async (tabId, attempts = 3) => {
  await settleNote(tabId);
  if (!dirtyTabIds.value.has(tabId)) return true;
  if (attempts === 0 || !(await persist(tabId))) return false;
  return saveUntilClean(tabId, attempts - 1);
};

const schedulePersist = tabId => {
  clearSaveTimer(tabId);
  saveTimers.set(
    tabId,
    setTimeout(() => persist(tabId), AUTOSAVE_DELAY)
  );
};

const flush = () => Promise.all([...dirtyTabIds.value].map(persist));

const flushDrafts = () => {
  store.tabs.forEach(tab => {
    if (dirtyTabIds.value.has(tab.id)) setDraft(tab.id, tab.content);
  });
};

// Puts a draft back into its open tab, unsaved. A draft equal to the text the
// server holds is already saved and goes.
const adoptDraft = tabId => {
  const draft = readDrafts()[tabId];
  const tab = store.tabs.find(item => item.id === tabId);
  if (!draft || !tab) return;
  if (draft.content === tab.content) {
    removeDraft(tabId);
    return;
  }
  store.applyContent(tabId, draft.content);
  dirtyTabIds.value.add(tabId);
  schedulePersist(tabId);
};

// A draft left for a note that is archived now (an archive whose last edit
// could not be saved) goes to that note through the note's queue, so it can
// never land after a later edit. On failure the draft stays: it comes back
// when the note is reopened, or on the next load.
const recoverDraft = (tabId, content) =>
  track(
    tabId,
    store
      .saveContent(tabId, content)
      .then(saved => {
        if (!saved) return;
        store.refreshArchivedNote(saved);
        removeDraftIfMatches(tabId, content);
      })
      .catch(() => {})
  );

// Drafts from an earlier visit: an open tab takes its draft back, an archived
// note receives it through its queue, and a draft whose note no longer exists
// (deleted elsewhere) has nowhere to go.
const applyDrafts = () => {
  const openIds = new Set(store.tabs.map(tab => tab.id));
  const archivedIds = new Set(store.archivedTabs.map(note => note.id));
  Object.entries(readDrafts()).forEach(([rawId, draft]) => {
    const tabId = Number(rawId);
    if (openIds.has(tabId)) adoptDraft(tabId);
    else if (archivedIds.has(tabId)) recoverDraft(tabId, draft.content);
    else removeDraft(rawId);
  });
};

const ensureLoaded = async () => {
  const ownerChanged =
    loadedForUserId.value !== null &&
    loadedForUserId.value !== currentUserId.value;
  if (ownerChanged) discardLocalDrafts();

  if (!store.isLoaded && !store.isLoading) {
    try {
      await store.load();
      loadedForUserId.value = currentUserId.value;
      // While locked no note is known here, so the drafts wait for the
      // unlock instead of being taken for notes deleted elsewhere.
      if (!store.locked) applyDrafts();
    } catch {
      store.saveError = true;
    }
  }
  if (store.locked) {
    await focusUnlock();
    return;
  }
  await focusTextarea();
};

const lockErrorKey = (error, unauthorizedKey) => {
  const status = error?.response?.status;
  if (status === 429) return 'NOTEBOOK.LOCK.TOO_MANY_ATTEMPTS';
  if (status === 401) return unauthorizedKey;
  if (status === 422) return 'NOTEBOOK.LOCK.PASSWORD_LENGTH';
  return 'NOTEBOOK.ACTION_ERROR';
};

// The server refused a request because this session is not unlocked (the
// password was set or changed elsewhere). Timers stop; the text typed so far
// is already in the local drafts and comes back after the unlock.
const stopLocalWork = () => {
  [...saveTimers.keys()].forEach(clearSaveTimer);
  [...retryTimers.keys()].forEach(clearRetryTimer);
  pendingSaves.clear();
  noteWork.clear();
  dirtyTabIds.value.clear();
  archivingTabIds.value = new Set();
  editingTabId.value = null;
  pendingDeleteNote.value = null;
  showList.value = false;
  showLockMenu.value = false;
  passwordDialog.value = null;
  notice.value = '';
};

const submitUnlock = async () => {
  if (!unlockPassword.value || isUnlocking.value) return;
  isUnlocking.value = true;
  unlockError.value = '';
  try {
    const opened = await store.unlock(unlockPassword.value);
    unlockPassword.value = '';
    if (opened) {
      applyDrafts();
      await focusTextarea();
    }
  } catch (error) {
    unlockPassword.value = '';
    unlockError.value = lockErrorKey(error, 'NOTEBOOK.LOCK.WRONG_PASSWORD');
    await focusUnlock();
  } finally {
    isUnlocking.value = false;
  }
};

const openPasswordDialog = mode => {
  showLockMenu.value = false;
  lockNotice.value = '';
  passwordError.value = '';
  Object.assign(passwordForm, { current: '', next: '', confirm: '' });
  passwordDialog.value = mode;
};

const closePasswordDialog = () => {
  passwordDialog.value = null;
  Object.assign(passwordForm, { current: '', next: '', confirm: '' });
  passwordError.value = '';
};

const localPasswordError = () => {
  if (passwordDialog.value === 'remove') return '';
  const { length } = new TextEncoder().encode(passwordForm.next);
  if (length < PASSWORD_MIN || length > PASSWORD_MAX) {
    return 'NOTEBOOK.LOCK.PASSWORD_LENGTH';
  }
  if (passwordForm.next !== passwordForm.confirm) {
    return 'NOTEBOOK.LOCK.PASSWORD_MISMATCH';
  }
  return '';
};

const submitPasswordDialog = async () => {
  if (isSavingPassword.value) return;
  const mode = passwordDialog.value;
  passwordError.value = localPasswordError();
  if (passwordError.value) return;
  isSavingPassword.value = true;
  try {
    if (mode === 'remove') {
      await store.removePassword(passwordForm.current);
    } else {
      await store.setPassword(
        passwordForm.next,
        mode === 'change' ? passwordForm.current : undefined
      );
    }
    closePasswordDialog();
    lockNotice.value =
      mode === 'remove' ? 'NOTEBOOK.LOCK.REMOVED' : 'NOTEBOOK.LOCK.SAVED';
  } catch (error) {
    passwordError.value = lockErrorKey(
      error,
      'NOTEBOOK.LOCK.WRONG_CURRENT_PASSWORD'
    );
  } finally {
    isSavingPassword.value = false;
  }
};

const requestCloseWindow = async () => {
  await flush();
  // Text that could not be saved goes to the local drafts before a protected
  // notebook locks on close; it comes back after the next unlock.
  flushDrafts();
  store.close();
  isMinimized.value = false;
};

const toggleWindow = async () => {
  if (store.isOpen) {
    await requestCloseWindow();
    return;
  }
  isMinimized.value = false;
  store.open();
  await ensureLoaded();
};

const onContentInput = event => {
  const tabId = store.activeTabId;
  if (!tabId) return;
  store.applyContent(tabId, event.target.value);
  dirtyTabIds.value.add(tabId);
  setDraft(tabId, event.target.value);
  schedulePersist(tabId);
};

const createTab = async () => {
  notice.value = '';
  if (!store.canAddTab) {
    notice.value = store.hasNoteRoom
      ? 'NOTEBOOK.TAB_LIMIT'
      : 'NOTEBOOK.NOTE_LIMIT';
    return;
  }
  try {
    await store.createTab(t('NOTEBOOK.DEFAULT_TITLE'));
    showList.value = false;
    await focusTextarea();
  } catch {
    notice.value = 'NOTEBOOK.ACTION_ERROR';
  }
};

const selectTab = tabId => {
  if (editingTabId.value) return;
  showList.value = false;
  store.setActiveTab(tabId);
  focusTextarea();
};

const toggleList = () => {
  notice.value = '';
  showList.value = !showList.value;
  if (!showList.value) focusTextarea();
};

const startRename = tab => {
  editingTabId.value = tab.id;
  editingTitle.value = tab.title;
  nextTick(() => titleInputRef.value?.select());
};

const commitRename = async () => {
  const tabId = editingTabId.value;
  if (!tabId) return;
  const title = editingTitle.value.trim();
  const current = store.tabs.find(tab => tab.id === tabId);
  editingTabId.value = null;
  if (!title || !current || title === current.title) return;
  try {
    await store.renameTab(tabId, title);
  } catch {
    store.saveError = true;
  }
};

const cancelRename = () => {
  editingTabId.value = null;
};

const dropLocalState = tabId => {
  clearSaveTimer(tabId);
  clearRetryTimer(tabId);
  dirtyTabIds.value.delete(tabId);
};

const setArchiving = (tabId, archiving) => {
  const ids = new Set(archivingTabIds.value);
  if (archiving) ids.add(tabId);
  else ids.delete(tabId);
  archivingTabIds.value = ids;
};

// The server keeps accepting saves for an archived note, so text typed while
// the archive was in flight goes there before the tab leaves the screen.
// When that save fails the note is reopened and the tab stays with its draft.
const keepEditAfterArchive = async tabId => {
  if (await saveUntilClean(tabId)) return true;
  notice.value = 'NOTEBOOK.ARCHIVE_ERROR';
  try {
    await store.reopenTab(tabId);
  } catch {
    // Offline: the tab, the draft and the retry timer stay; the next load
    // sends the draft to the archived note.
  }
  return false;
};

// Closing a tab archives the note, so nothing is lost. The editor is read-only
// meanwhile, pending and in-flight saves finish first, and the local state is
// only dropped once the last revision is on the server.
const requestCloseTab = async tab => {
  const tabId = tab.id;
  if (archivingTabIds.value.has(tabId)) return;
  const { session } = store;
  notice.value = '';
  setArchiving(tabId, true);
  try {
    if (!(await saveUntilClean(tabId))) {
      notice.value = 'NOTEBOOK.ARCHIVE_ERROR';
      return;
    }
    let data;
    try {
      data = await store.requestArchive(tabId);
    } catch {
      notice.value = 'NOTEBOOK.ACTION_ERROR';
      return;
    }
    if (!data || !(await keepEditAfterArchive(tabId))) return;
    // The answer belongs to the user who closed the tab.
    if (store.session !== session) return;
    const lastRevision = store.tabs.find(item => item.id === tabId);
    store.applyNotebookState(data);
    if (lastRevision) store.refreshArchivedNote(lastRevision);
    dropLocalState(tabId);
    removeDraftIfMatches(tabId, lastRevision?.content);
  } finally {
    setArchiving(tabId, false);
  }
};

const openNote = async (note, archived) => {
  notice.value = '';
  if (archived) {
    if (store.tabs.length >= store.maxTabs) {
      notice.value = 'NOTEBOOK.TAB_LIMIT';
      return;
    }
    try {
      // A recovery still sending a draft to this note ends first; the store
      // queue would hold the reopen behind it anyway.
      await settleNote(note.id);
      await store.reopenTab(note.id);
    } catch {
      notice.value = 'NOTEBOOK.ACTION_ERROR';
      return;
    }
    // A draft the recovery could not deliver comes back into the editor, so
    // the next keystroke builds on it instead of replacing it.
    adoptDraft(note.id);
  } else {
    store.setActiveTab(note.id);
  }
  showList.value = false;
  await focusTextarea();
};

const requestDeleteNote = note => {
  notice.value = '';
  pendingDeleteNote.value = { id: note.id, title: note.title };
};

const confirmDeleteNote = async () => {
  const note = pendingDeleteNote.value;
  pendingDeleteNote.value = null;
  if (!note) return;
  clearSaveTimer(note.id);
  clearRetryTimer(note.id);
  try {
    // What is still being written to the note ends before it goes.
    await settleNote(note.id);
    await store.deleteNote(note.id);
    dropLocalState(note.id);
    removeDraft(note.id);
  } catch {
    notice.value = 'NOTEBOOK.ACTION_ERROR';
    if (dirtyTabIds.value.has(note.id)) schedulePersist(note.id);
  }
};

const onOnline = () => flush();

const onVisibilityChange = () => {
  if (document.visibilityState === 'hidden') flush();
};

const onBeforeUnload = () => flushDrafts();

const onKeydown = event => {
  if (
    (event.metaKey || event.ctrlKey) &&
    event.altKey &&
    event.key.toLowerCase() === 'n'
  ) {
    event.preventDefault();
    toggleWindow();
    return;
  }
  if (event.key === 'Escape' && pendingDeleteNote.value) {
    pendingDeleteNote.value = null;
  }
  if (event.key === 'Escape' && passwordDialog.value) closePasswordDialog();
  if (event.key === 'Escape') showLockMenu.value = false;
};

watch(
  () => store.isOpen,
  isOpen => {
    if (isOpen) ensureLoaded();
  }
);

// The sidebar entry never closes the window: it restores a minimized window
// and moves the focus to the note.
watch(
  () => store.showRequest,
  () => {
    isMinimized.value = false;
    ensureLoaded();
  }
);

watch(
  () => store.locked,
  locked => {
    if (!locked) return;
    stopLocalWork();
    if (store.isOpen) focusUnlock();
  }
);

watch(
  () => route.fullPath,
  () => {
    flush();
  }
);

watch(currentUserId, async (next, previous) => {
  if (previous === undefined || next === previous) return;

  const wasOpen = store.isOpen;
  discardLocalDrafts();
  if (next === undefined) return;

  // Load the new user's notebook before reopening, so no old tab can survive.
  await ensureLoaded();
  if (wasOpen) {
    store.open();
    await focusTextarea();
  }
});

onMounted(() => {
  window.addEventListener('online', onOnline);
  window.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('keydown', onKeydown);
  if (store.isOpen) ensureLoaded();
});

onBeforeUnmount(() => {
  window.removeEventListener('online', onOnline);
  window.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('keydown', onKeydown);
  [...saveTimers.keys()].forEach(clearSaveTimer);
  [...retryTimers.keys()].forEach(clearRetryTimer);
});
</script>

<template>
  <div class="contents">
    <!-- display: contents keeps this wrapper out of the layout and of hit
         testing; only the window takes clicks. It opens from the sidebar. -->
    <section
      v-if="store.isOpen"
      data-testid="notebook-window"
      role="dialog"
      aria-modal="false"
      :aria-label="t('NOTEBOOK.TITLE')"
      :style="panelStyle"
      class="fixed z-40 flex flex-col overflow-hidden border shadow-2xl resize bg-n-background border-n-weak rounded-xl text-n-slate-12"
      :class="isMinimized ? 'h-auto' : 'h-[28rem]'"
    >
      <header
        class="flex items-center justify-between gap-2 px-3 py-2 border-b border-n-weak bg-n-solid-1"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="i-lucide-notebook-pen size-4 shrink-0 text-n-slate-11" />
          <h2 class="text-sm font-medium truncate">
            {{ t('NOTEBOOK.TITLE') }}
          </h2>
        </div>
        <div class="flex shrink-0 items-center gap-1.5 md:gap-1">
          <button
            v-if="!isMinimized && !store.locked && store.isLoaded"
            type="button"
            data-testid="notebook-lock-menu"
            class="inline-flex shrink-0 items-center justify-center !size-11 !p-0 md:!size-6 md:!p-1 rounded hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
            :class="showLockMenu ? 'bg-n-alpha-2 text-n-slate-12' : ''"
            :aria-expanded="showLockMenu"
            :aria-label="t('NOTEBOOK.LOCK.MENU')"
            :title="t('NOTEBOOK.LOCK.MENU')"
            @click="showLockMenu = !showLockMenu"
          >
            <span
              :class="
                store.passwordProtected ? 'i-lucide-lock' : 'i-lucide-lock-open'
              "
              class="size-4"
            />
          </button>
          <button
            v-if="!isMinimized && !store.locked"
            type="button"
            data-testid="notebook-toggle-list"
            class="inline-flex shrink-0 items-center justify-center !size-11 !p-0 md:!size-6 md:!p-1 rounded hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
            :class="showList ? 'bg-n-alpha-2 text-n-slate-12' : ''"
            :aria-pressed="showList"
            :aria-label="
              showList ? t('NOTEBOOK.SHOW_EDITOR') : t('NOTEBOOK.SHOW_LIST')
            "
            :title="
              showList ? t('NOTEBOOK.SHOW_EDITOR') : t('NOTEBOOK.SHOW_LIST')
            "
            @click="toggleList"
          >
            <span
              :class="showList ? 'i-lucide-pencil-line' : 'i-lucide-list'"
              class="size-4"
            />
          </button>
          <button
            type="button"
            data-testid="notebook-minimize"
            class="inline-flex shrink-0 items-center justify-center !size-11 !p-0 md:!size-6 md:!p-1 rounded hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
            :aria-label="
              isMinimized ? t('NOTEBOOK.RESTORE') : t('NOTEBOOK.MINIMIZE')
            "
            :title="
              isMinimized ? t('NOTEBOOK.RESTORE') : t('NOTEBOOK.MINIMIZE')
            "
            @click="isMinimized = !isMinimized"
          >
            <span
              :class="isMinimized ? 'i-lucide-maximize-2' : 'i-lucide-minus'"
              class="size-4"
            />
          </button>
          <button
            type="button"
            data-testid="notebook-close"
            class="inline-flex shrink-0 items-center justify-center !size-11 !p-0 md:!size-6 md:!p-1 rounded hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
            :aria-label="t('NOTEBOOK.CLOSE')"
            :title="t('NOTEBOOK.CLOSE')"
            @click="requestCloseWindow"
          >
            <span class="i-lucide-x size-4" />
          </button>
        </div>
      </header>

      <form
        v-if="!isMinimized && store.locked"
        data-testid="notebook-lock"
        class="flex flex-col items-center justify-center flex-1 gap-3 p-6 text-sm text-center"
        @submit.prevent="submitUnlock"
      >
        <span class="i-lucide-lock size-6 text-n-slate-10" />
        <label
          for="notebook-unlock-password"
          class="font-medium text-n-slate-12"
        >
          {{ t('NOTEBOOK.LOCK.TITLE') }}
        </label>
        <span class="text-xs text-n-slate-11">
          {{ t('NOTEBOOK.LOCK.DESCRIPTION') }}
        </span>
        <input
          id="notebook-unlock-password"
          ref="unlockInputRef"
          v-model="unlockPassword"
          type="password"
          autocomplete="current-password"
          data-testid="notebook-unlock-password"
          :aria-invalid="!!unlockError"
          :aria-describedby="unlockError ? 'notebook-unlock-error' : undefined"
          class="w-full max-w-[16rem] px-2 py-1.5 text-sm rounded border border-n-border-field bg-n-background focus:outline-none focus:ring-2 focus:ring-n-brand"
        />
        <p
          v-if="unlockError"
          id="notebook-unlock-error"
          role="alert"
          data-testid="notebook-unlock-error"
          class="text-xs text-n-ruby-11"
        >
          {{ t(unlockError) }}
        </p>
        <button
          type="submit"
          data-testid="notebook-unlock-submit"
          class="px-3 py-1.5 text-sm rounded bg-n-brand text-white hover:opacity-90 disabled:opacity-50"
          :disabled="!unlockPassword || isUnlocking"
        >
          {{ t('NOTEBOOK.LOCK.UNLOCK') }}
        </button>
      </form>

      <template v-if="!isMinimized && !store.locked">
        <div
          v-if="showLockMenu"
          data-testid="notebook-lock-options"
          class="flex flex-wrap gap-2 px-3 py-2 text-xs border-b bg-n-solid-1 border-n-weak"
        >
          <button
            v-if="!store.passwordProtected"
            type="button"
            data-testid="notebook-lock-protect"
            class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
            @click="openPasswordDialog('set')"
          >
            {{ t('NOTEBOOK.LOCK.PROTECT') }}
          </button>
          <template v-else>
            <button
              type="button"
              data-testid="notebook-lock-change"
              class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
              @click="openPasswordDialog('change')"
            >
              {{ t('NOTEBOOK.LOCK.CHANGE') }}
            </button>
            <button
              type="button"
              data-testid="notebook-lock-remove"
              class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
              @click="openPasswordDialog('remove')"
            >
              {{ t('NOTEBOOK.LOCK.REMOVE') }}
            </button>
          </template>
        </div>

        <form
          v-if="passwordDialog"
          data-testid="notebook-password-dialog"
          role="dialog"
          :aria-label="
            t(
              {
                set: 'NOTEBOOK.LOCK.PROTECT',
                change: 'NOTEBOOK.LOCK.CHANGE',
                remove: 'NOTEBOOK.LOCK.REMOVE',
              }[passwordDialog]
            )
          "
          class="flex flex-col gap-2 p-3 text-xs border-b bg-n-solid-1 border-n-weak"
          @submit.prevent="submitPasswordDialog"
        >
          <strong class="text-n-slate-12">
            {{
              t(
                {
                  set: 'NOTEBOOK.LOCK.PROTECT',
                  change: 'NOTEBOOK.LOCK.CHANGE',
                  remove: 'NOTEBOOK.LOCK.REMOVE',
                }[passwordDialog]
              )
            }}
          </strong>
          <span class="text-n-slate-11">
            {{
              t(
                passwordDialog === 'remove'
                  ? 'NOTEBOOK.LOCK.REMOVE_MESSAGE'
                  : 'NOTEBOOK.LOCK.WARNING'
              )
            }}
          </span>
          <label
            v-if="passwordDialog !== 'set'"
            class="flex flex-col gap-1 text-n-slate-11"
          >
            {{ t('NOTEBOOK.LOCK.CURRENT_PASSWORD') }}
            <input
              v-model="passwordForm.current"
              type="password"
              autocomplete="current-password"
              data-testid="notebook-password-current"
              class="px-2 py-1 rounded border border-n-border-field bg-n-background text-n-slate-12 focus:outline-none focus:ring-2 focus:ring-n-brand"
            />
          </label>
          <template v-if="passwordDialog !== 'remove'">
            <label class="flex flex-col gap-1 text-n-slate-11">
              {{ t('NOTEBOOK.LOCK.NEW_PASSWORD') }}
              <input
                v-model="passwordForm.next"
                type="password"
                autocomplete="new-password"
                data-testid="notebook-password-new"
                class="px-2 py-1 rounded border border-n-border-field bg-n-background text-n-slate-12 focus:outline-none focus:ring-2 focus:ring-n-brand"
              />
            </label>
            <label class="flex flex-col gap-1 text-n-slate-11">
              {{ t('NOTEBOOK.LOCK.CONFIRM_PASSWORD') }}
              <input
                v-model="passwordForm.confirm"
                type="password"
                autocomplete="new-password"
                data-testid="notebook-password-confirm"
                class="px-2 py-1 rounded border border-n-border-field bg-n-background text-n-slate-12 focus:outline-none focus:ring-2 focus:ring-n-brand"
              />
            </label>
          </template>
          <p
            v-if="passwordError"
            role="alert"
            data-testid="notebook-password-error"
            class="text-n-ruby-11"
          >
            {{ t(passwordError) }}
          </p>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
              @click="closePasswordDialog"
            >
              {{ t('NOTEBOOK.CANCEL') }}
            </button>
            <button
              type="submit"
              data-testid="notebook-password-submit"
              class="px-2 py-1 rounded text-white hover:opacity-90 disabled:opacity-50"
              :class="
                passwordDialog === 'remove' ? 'bg-n-ruby-9' : 'bg-n-brand'
              "
              :disabled="isSavingPassword"
            >
              {{
                t(
                  passwordDialog === 'remove'
                    ? 'NOTEBOOK.LOCK.CONFIRM_REMOVE'
                    : 'NOTEBOOK.LOCK.SAVE'
                )
              }}
            </button>
          </div>
        </form>

        <p
          v-if="lockNotice"
          data-testid="notebook-lock-notice"
          role="status"
          class="px-3 py-1.5 text-xs border-b text-n-slate-11 bg-n-solid-1 border-n-weak"
        >
          {{ t(lockNotice) }}
        </p>

        <div
          class="flex items-center gap-1 px-2 overflow-x-auto border-b border-n-weak bg-n-solid-1"
          role="tablist"
        >
          <div
            v-for="tab in store.tabs"
            :key="tab.id"
            role="tab"
            :aria-selected="tab.id === store.activeTabId"
            class="flex items-center gap-1 px-2 py-1 text-xs border-b-2"
            :class="
              tab.id === store.activeTabId && !showList
                ? 'border-n-brand text-n-slate-12'
                : 'border-transparent text-n-slate-11'
            "
          >
            <input
              v-if="editingTabId === tab.id"
              :ref="
                el => {
                  if (el) titleInputRef = el;
                }
              "
              v-model="editingTitle"
              type="text"
              :maxlength="store.maxTitleLength"
              class="w-28 px-1 py-0.5 text-xs rounded bg-n-background border border-n-weak focus:outline-none"
              @blur="commitRename"
              @keydown.enter.prevent="commitRename"
              @keydown.esc.prevent="cancelRename"
            />
            <button
              v-else
              type="button"
              :data-testid="`notebook-tab-${tab.id}`"
              class="max-w-[9rem] truncate"
              @click="selectTab(tab.id)"
              @dblclick="startRename(tab)"
            >
              {{ tab.title }}
            </button>
            <button
              type="button"
              :data-testid="`notebook-tab-close-${tab.id}`"
              class="p-0.5 rounded hover:bg-n-alpha-2"
              :aria-label="t('NOTEBOOK.CLOSE_TAB')"
              :title="t('NOTEBOOK.CLOSE_TAB')"
              @click.stop="requestCloseTab(tab)"
            >
              <span class="i-lucide-x size-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="notebook-new-tab"
            class="inline-flex shrink-0 items-center justify-center !size-11 !p-0 md:!size-6 md:!p-1 rounded hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
            :disabled="!store.canAddTab"
            :aria-label="t('NOTEBOOK.NEW_TAB')"
            :title="
              store.canAddTab
                ? t('NOTEBOOK.NEW_TAB')
                : t(
                    store.hasNoteRoom
                      ? 'NOTEBOOK.TAB_LIMIT'
                      : 'NOTEBOOK.NOTE_LIMIT'
                  )
            "
            @click="createTab"
          >
            <span class="i-lucide-plus size-4" />
          </button>
        </div>

        <p
          v-if="notice"
          data-testid="notebook-notice"
          role="status"
          class="px-3 py-1.5 text-xs border-b text-n-ruby-11 bg-n-solid-1 border-n-weak"
        >
          {{ t(notice) }}
        </p>

        <div
          v-if="pendingDeleteNote"
          data-testid="notebook-confirm-delete"
          role="alertdialog"
          :aria-label="
            t('NOTEBOOK.CONFIRM_DELETE_TITLE', {
              title: pendingDeleteNote.title,
            })
          "
          class="flex flex-col gap-2 p-3 text-xs border-b bg-n-solid-1 border-n-weak"
        >
          <strong class="text-n-slate-12 break-words">
            {{
              t('NOTEBOOK.CONFIRM_DELETE_TITLE', {
                title: pendingDeleteNote.title,
              })
            }}
          </strong>
          <span class="text-n-slate-11">
            {{ t('NOTEBOOK.CONFIRM_DELETE_MESSAGE') }}
          </span>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
              @click="pendingDeleteNote = null"
            >
              {{ t('NOTEBOOK.CANCEL') }}
            </button>
            <button
              type="button"
              data-testid="notebook-confirm-delete-button"
              class="px-2 py-1 rounded bg-n-ruby-9 text-white hover:opacity-90"
              @click="confirmDeleteNote"
            >
              {{ t('NOTEBOOK.CONFIRM_DELETE') }}
            </button>
          </div>
        </div>

        <div
          v-if="store.isLoading"
          class="flex items-center justify-center flex-1 text-sm text-n-slate-11"
        >
          {{ t('NOTEBOOK.LOADING') }}
        </div>

        <div
          v-else-if="showList"
          data-testid="notebook-list"
          class="flex-1 min-h-0 overflow-y-auto"
        >
          <section
            v-for="group in noteGroups"
            :key="group.key"
            :data-testid="`notebook-list-${group.key}`"
            :aria-label="t(group.label)"
          >
            <h3
              class="sticky top-0 px-3 pt-3 pb-1 text-[11px] font-medium tracking-wide uppercase bg-n-background text-n-slate-10"
            >
              {{ t(group.label) }} · {{ group.notes.length }}
            </h3>
            <p
              v-if="!group.notes.length"
              class="px-3 pb-3 text-xs text-n-slate-10"
            >
              {{ t(group.empty) }}
            </p>
            <ul v-else>
              <li
                v-for="note in group.notes"
                :key="note.id"
                class="flex items-start gap-1 px-2 border-b border-n-weak hover:bg-n-alpha-1"
                :class="
                  !group.archived && note.id === store.activeTabId
                    ? 'bg-n-alpha-1'
                    : ''
                "
              >
                <button
                  type="button"
                  :data-testid="`notebook-note-${note.id}`"
                  class="flex flex-col flex-1 min-w-0 gap-0.5 px-1 py-2 text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-n-brand"
                  :aria-label="t('NOTEBOOK.OPEN_NOTE', { title: note.title })"
                  @click="openNote(note, group.archived)"
                >
                  <span class="flex items-center min-w-0 gap-2">
                    <span
                      class="i-lucide-file-text size-3.5 shrink-0 text-n-slate-10"
                    />
                    <span class="text-sm truncate text-n-slate-12">
                      {{ note.title }}
                    </span>
                  </span>
                  <span class="text-[11px] text-n-slate-10">
                    {{ formatDate(note.updated_at) }}
                  </span>
                  <span
                    v-if="note.excerpt"
                    class="text-xs truncate text-n-slate-11"
                  >
                    {{ note.excerpt }}
                  </span>
                </button>
                <button
                  type="button"
                  :data-testid="`notebook-note-delete-${note.id}`"
                  class="p-1.5 mt-1.5 rounded text-n-slate-10 hover:bg-n-alpha-2 hover:text-n-ruby-11"
                  :aria-label="t('NOTEBOOK.DELETE')"
                  :title="t('NOTEBOOK.DELETE')"
                  @click="requestDeleteNote(note)"
                >
                  <span class="i-lucide-trash-2 size-3.5" />
                </button>
              </li>
            </ul>
          </section>
        </div>

        <div
          v-else-if="!activeTab"
          class="flex flex-col items-center justify-center flex-1 gap-3 p-6 text-sm text-center text-n-slate-11"
        >
          <span>{{ t('NOTEBOOK.EMPTY') }}</span>
          <div class="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              class="px-3 py-1.5 text-sm rounded bg-n-brand text-white hover:opacity-90"
              @click="createTab"
            >
              {{ t('NOTEBOOK.NEW_TAB') }}
            </button>
            <button
              v-if="store.archivedTabs.length"
              type="button"
              class="px-3 py-1.5 text-sm rounded border border-n-weak hover:bg-n-alpha-2"
              @click="toggleList"
            >
              {{ t('NOTEBOOK.SHOW_LIST') }}
            </button>
          </div>
        </div>

        <template v-else>
          <textarea
            ref="textareaRef"
            data-testid="notebook-textarea"
            :value="activeTab.content"
            :maxlength="store.maxContentLength"
            :placeholder="t('NOTEBOOK.PLACEHOLDER')"
            :readonly="isArchivingActiveTab"
            :aria-busy="isArchivingActiveTab"
            class="flex-1 w-full min-h-0 p-4 overflow-auto text-sm leading-6 bg-transparent resize-none text-n-slate-12 placeholder:text-n-slate-9 focus:outline-none"
            :class="isArchivingActiveTab ? 'opacity-60 cursor-wait' : ''"
            @input="onContentInput"
          />
          <footer
            class="flex items-center justify-between gap-2 px-3 py-2 text-[11px] border-t border-n-weak"
            aria-live="polite"
          >
            <span v-if="store.saveError" class="text-n-ruby-9">
              {{ t('NOTEBOOK.SAVE_ERROR') }}
            </span>
            <span v-else-if="store.isSaving" class="text-n-slate-10">
              {{ t('NOTEBOOK.SAVING') }}
            </span>
            <span v-else-if="savedAtLabel" class="text-n-slate-10">
              {{ t('NOTEBOOK.SAVED_AT', { time: savedAtLabel }) }}
            </span>
            <span v-else-if="hasDirtyActiveTab" class="text-n-slate-10">
              {{ t('NOTEBOOK.UNSAVED_DRAFT') }}
            </span>
            <span v-else />
            <span v-if="editedAtLabel" class="text-n-slate-10">
              {{ t('NOTEBOOK.LAST_EDITED', { time: editedAtLabel }) }}
            </span>
          </footer>
        </template>
      </template>
    </section>
  </div>
</template>
