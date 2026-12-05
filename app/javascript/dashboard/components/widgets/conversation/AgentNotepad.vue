<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useEventListener } from '@vueuse/core';

import AgentNotepadAPI from 'dashboard/api/agentNotepad';
import Button from 'dashboard/components-next/button/Button.vue';
import Spinner from 'dashboard/components-next/spinner/Spinner.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);

const { t } = useI18n();

const AUTOSAVE_DELAY = 600;
const MAX_CONTENT_LENGTH = 100000;

const content = ref('');
const isLoading = ref(false);
const isSaving = ref(false);
const isSaved = ref(false);
const saveError = ref('');
const textarea = ref(null);

let saveTimer = null;
let pendingSave = false;

const characterCount = computed(
  () => `${content.value.length}/${MAX_CONTENT_LENGTH}`
);

const clearSaveTimer = () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
};

const save = async () => {
  clearSaveTimer();
  if (isSaving.value) {
    // Keep only the latest value; the running save will pick it up.
    pendingSave = true;
    return;
  }

  isSaving.value = true;
  isSaved.value = false;
  saveError.value = '';
  const valueToSave = content.value;

  try {
    await AgentNotepadAPI.update(valueToSave);
    // A newer keystroke already scheduled another save; keep "saving".
    if (!pendingSave && valueToSave === content.value) isSaved.value = true;
  } catch (error) {
    saveError.value = t('CONVERSATION.NOTEPAD.ERROR');
  } finally {
    isSaving.value = false;
    if (pendingSave) {
      pendingSave = false;
      save();
    }
  }
};

const scheduleSave = () => {
  isSaved.value = false;
  saveError.value = '';
  clearSaveTimer();
  saveTimer = setTimeout(save, AUTOSAVE_DELAY);
};

const load = async () => {
  isLoading.value = true;
  saveError.value = '';
  isSaved.value = false;
  clearSaveTimer();
  try {
    const { data } = await AgentNotepadAPI.get();
    content.value = data?.content || '';
  } catch (error) {
    content.value = '';
    saveError.value = t('CONVERSATION.NOTEPAD.ERROR');
  } finally {
    isLoading.value = false;
    await nextTick();
    textarea.value?.focus();
  }
};

const requestClose = () => {
  // Do not lose the last keystrokes when the panel closes.
  if (saveTimer) save();
  emit('close');
};

watch(
  () => props.open,
  open => {
    if (open) load();
    else clearSaveTimer();
  }
);

useEventListener(window, 'keydown', event => {
  if (!props.open || event.key !== 'Escape') return;
  event.preventDefault();
  requestClose();
});

onBeforeUnmount(clearSaveTimer);
</script>

<template>
  <transition name="agent-notepad-fade">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      :aria-label="t('CONVERSATION.NOTEPAD.TITLE')"
    >
      <div class="absolute inset-0 bg-n-alpha-black2" @click="requestClose" />
      <aside
        class="relative flex flex-col h-full w-full max-w-md bg-n-background border-l border-n-weak shadow-xl"
      >
        <header
          class="flex items-start justify-between gap-3 px-5 py-4 border-b border-n-weak"
        >
          <div class="min-w-0">
            <h2 class="text-base font-medium text-n-slate-12">
              {{ t('CONVERSATION.NOTEPAD.TITLE') }}
            </h2>
            <p class="mt-1 text-xs text-n-slate-10">
              {{ t('CONVERSATION.NOTEPAD.HINT') }}
            </p>
          </div>
          <Button
            ghost
            sm
            icon="i-lucide-x"
            :title="t('CONVERSATION.NOTEPAD.CLOSE')"
            @click="requestClose"
          />
        </header>

        <div
          v-if="isLoading"
          class="flex items-center justify-center flex-1 text-n-slate-11"
        >
          <Spinner />
          <span class="ms-2 text-sm">{{
            t('CONVERSATION.NOTEPAD.LOADING')
          }}</span>
        </div>

        <div v-else class="flex flex-col flex-1 min-h-0">
          <textarea
            ref="textarea"
            v-model="content"
            :maxlength="MAX_CONTENT_LENGTH"
            :placeholder="t('CONVERSATION.NOTEPAD.PLACEHOLDER')"
            class="flex-1 w-full p-5 overflow-auto text-sm leading-6 bg-transparent resize-none text-n-slate-12 placeholder:text-n-slate-9 focus:outline-none"
            @input="scheduleSave"
          />
          <footer
            class="flex items-center justify-between gap-3 px-5 py-3 text-xs border-t border-n-weak"
          >
            <span v-if="saveError" role="alert" class="text-n-ruby-9">
              {{ saveError }}
            </span>
            <span v-else-if="isSaving" class="text-n-slate-10">
              {{ t('CONVERSATION.NOTEPAD.SAVING') }}
            </span>
            <span v-else-if="isSaved" class="text-n-slate-10">
              {{ t('CONVERSATION.NOTEPAD.SAVED') }}
            </span>
            <span v-else />
            <span class="text-n-slate-10">{{ characterCount }}</span>
          </footer>
        </div>
      </aside>
    </div>
  </transition>
</template>

<style scoped>
.agent-notepad-fade-enter-active,
.agent-notepad-fade-leave-active {
  transition: opacity 0.15s ease;
}
.agent-notepad-fade-enter-from,
.agent-notepad-fade-leave-to {
  opacity: 0;
}
</style>
