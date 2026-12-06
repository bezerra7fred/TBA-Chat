<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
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
const pendingCloseTabId = ref(null);
const dirtyTabIds = ref(new Set());

const saveTimers = new Map();
const retryTimers = new Map();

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
const hasDirtyActiveTab = computed(
  () => activeTab.value && dirtyTabIds.value.has(activeTab.value.id)
);

// The floating window must stay inside the viewport with a margin. At 375 px
// it fills the width instead of keeping the desktop 26rem box, which used to
// place it off-screen.
const panelStyle = computed(() => {
  const viewport = viewportWidth.value || 0;
  if (viewport && viewport <= 640) {
    return {
      left: '12px',
      right: '12px',
      width: 'auto',
      maxWidth: `${Math.max(viewport - 24, 240)}px`,
    };
  }
  return { right: '24px', width: '26rem', maxWidth: 'calc(100vw - 3rem)' };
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

const clearTimer = timers => tabId => {
  if (timers.has(tabId)) {
    clearTimeout(timers.get(tabId));
    timers.delete(tabId);
  }
};
const clearSaveTimer = clearTimer(saveTimers);
const clearRetryTimer = clearTimer(retryTimers);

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
  pendingCloseTabId.value = null;
  loadedForUserId.value = null;
  store.resetForUserChange();
};

const focusTextarea = async () => {
  await nextTick();
  textareaRef.value?.focus();
};

const persist = async tabId => {
  clearSaveTimer(tabId);
  clearRetryTimer(tabId);
  const tab = store.tabs.find(item => item.id === tabId);
  if (!tab) return;

  const content = tab.content;
  try {
    await store.saveContent(tabId, content);
    if (store.tabs.find(item => item.id === tabId)?.content === content) {
      dirtyTabIds.value.delete(tabId);
      removeDraft(tabId);
    }
  } catch {
    setDraft(tabId, content);
    clearRetryTimer(tabId);
    retryTimers.set(
      tabId,
      setTimeout(() => persist(tabId), RETRY_DELAY)
    );
  }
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

const applyDrafts = () => {
  const drafts = readDrafts();
  const knownIds = new Set(store.tabs.map(tab => tab.id));
  Object.entries(drafts).forEach(([rawId, draft]) => {
    const tabId = Number(rawId);
    if (!knownIds.has(tabId)) {
      removeDraft(rawId);
      return;
    }
    store.applyContent(tabId, draft.content);
    dirtyTabIds.value.add(tabId);
    schedulePersist(tabId);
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
      applyDrafts();
    } catch {
      store.saveError = true;
    }
  }
  await focusTextarea();
};

const requestCloseWindow = async () => {
  await flush();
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
  if (!store.canAddTab) return;
  try {
    await store.createTab(t('NOTEBOOK.DEFAULT_TITLE'));
    await focusTextarea();
  } catch {
    store.saveError = true;
  }
};

const selectTab = tabId => {
  if (editingTabId.value) return;
  store.setActiveTab(tabId);
  focusTextarea();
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

const deleteTab = async tabId => {
  clearSaveTimer(tabId);
  clearRetryTimer(tabId);
  removeDraft(tabId);
  dirtyTabIds.value.delete(tabId);
  try {
    await store.closeTab(tabId);
  } catch {
    store.saveError = true;
  }
};

const requestCloseTab = tab => {
  if (dirtyTabIds.value.has(tab.id)) {
    pendingCloseTabId.value = tab.id;
    return;
  }
  deleteTab(tab.id);
};

const confirmCloseTab = async () => {
  const tabId = pendingCloseTabId.value;
  pendingCloseTabId.value = null;
  if (tabId) await deleteTab(tabId);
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
  if (event.key === 'Escape' && pendingCloseTabId.value) {
    pendingCloseTabId.value = null;
  }
};

watch(
  () => store.isOpen,
  isOpen => {
    if (isOpen) ensureLoaded();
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
  <div>
    <button
      type="button"
      data-testid="notebook-launcher"
      :aria-label="t('NOTEBOOK.OPEN')"
      :title="t('NOTEBOOK.OPEN')"
      class="fixed bottom-6 right-6 z-40 flex items-center justify-center rounded-full shadow-lg size-12 bg-n-brand text-white hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-n-brand"
      @click="toggleWindow"
    >
      <span class="i-lucide-notebook-pen size-5" />
    </button>

    <section
      v-if="store.isOpen"
      data-testid="notebook-window"
      role="dialog"
      aria-modal="false"
      :aria-label="t('NOTEBOOK.TITLE')"
      :style="panelStyle"
      class="fixed z-40 flex flex-col overflow-hidden border shadow-2xl resize bg-n-background border-n-weak rounded-xl bottom-20 text-n-slate-12"
      :class="isMinimized ? 'h-auto' : 'h-[28rem] max-h-[70vh]'"
    >
      <header
        class="flex items-center justify-between gap-2 px-3 py-2 border-b border-n-weak bg-n-solid-1"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="i-lucide-notebook-pen size-4 text-n-slate-11" />
          <h2 class="text-sm font-medium truncate">
            {{ t('NOTEBOOK.TITLE') }}
          </h2>
        </div>
        <div class="flex items-center gap-1">
          <button
            type="button"
            data-testid="notebook-minimize"
            class="p-1 rounded hover:bg-n-alpha-2"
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
            class="p-1 rounded hover:bg-n-alpha-2"
            :aria-label="t('NOTEBOOK.CLOSE')"
            :title="t('NOTEBOOK.CLOSE')"
            @click="requestCloseWindow"
          >
            <span class="i-lucide-x size-4" />
          </button>
        </div>
      </header>

      <template v-if="!isMinimized">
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
              tab.id === store.activeTabId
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
            class="p-1 rounded hover:bg-n-alpha-2"
            :disabled="!store.canAddTab"
            :aria-label="t('NOTEBOOK.NEW_TAB')"
            :title="
              store.canAddTab ? t('NOTEBOOK.NEW_TAB') : t('NOTEBOOK.TAB_LIMIT')
            "
            @click="createTab"
          >
            <span class="i-lucide-plus size-4" />
          </button>
        </div>

        <div
          v-if="pendingCloseTabId"
          data-testid="notebook-confirm-close"
          class="flex flex-col gap-2 p-3 text-xs border-b bg-n-solid-1 border-n-weak"
        >
          <strong class="text-n-slate-12">
            {{ t('NOTEBOOK.CONFIRM_CLOSE_TITLE') }}
          </strong>
          <span class="text-n-slate-11">
            {{ t('NOTEBOOK.CONFIRM_CLOSE_MESSAGE') }}
          </span>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="px-2 py-1 rounded border border-n-weak hover:bg-n-alpha-2"
              @click="pendingCloseTabId = null"
            >
              {{ t('NOTEBOOK.CANCEL') }}
            </button>
            <button
              type="button"
              class="px-2 py-1 rounded bg-n-ruby-9 text-white hover:opacity-90"
              @click="confirmCloseTab"
            >
              {{ t('NOTEBOOK.DISCARD') }}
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
          v-else-if="!activeTab"
          class="flex flex-col items-center justify-center flex-1 gap-3 p-6 text-sm text-center text-n-slate-11"
        >
          <span>{{ t('NOTEBOOK.EMPTY') }}</span>
          <button
            type="button"
            class="px-3 py-1.5 text-sm rounded bg-n-brand text-white hover:opacity-90"
            @click="createTab"
          >
            {{ t('NOTEBOOK.NEW_TAB') }}
          </button>
        </div>

        <template v-else>
          <textarea
            ref="textareaRef"
            data-testid="notebook-textarea"
            :value="activeTab.content"
            :maxlength="store.maxContentLength"
            :placeholder="t('NOTEBOOK.PLACEHOLDER')"
            class="flex-1 w-full min-h-0 p-4 overflow-auto text-sm leading-6 bg-transparent resize-none text-n-slate-12 placeholder:text-n-slate-9 focus:outline-none"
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
