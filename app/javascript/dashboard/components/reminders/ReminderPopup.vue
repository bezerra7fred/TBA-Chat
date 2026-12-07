<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  formatReminderDate,
  formatReminderTime,
} from 'dashboard/helper/reminders';

const props = defineProps({
  reminder: { type: Object, required: true },
  timeZone: { type: String, required: true },
  // Reminders still waiting behind this one.
  waiting: { type: Number, default: 0 },
  isBusy: { type: Boolean, default: false },
  error: { type: String, default: '' },
});

const emit = defineEmits(['resolve', 'edit', 'delete', 'close']);

const { t, locale } = useI18n();

const dialogRef = ref(null);
const resolveRef = ref(null);
const confirmingDelete = ref(false);

const dateLabel = computed(() =>
  formatReminderDate(props.reminder.remind_at, props.timeZone, locale.value)
);
const timeLabel = computed(() =>
  formatReminderTime(props.reminder.remind_at, props.timeZone, locale.value)
);

const focusResolve = async () => {
  await nextTick();
  resolveRef.value?.focus();
};

const focusables = () => [
  ...(dialogRef.value?.querySelectorAll('button:not([disabled])') || []),
];

// Enter resolves (as in the desktop agenda) unless another button has the
// focus; Esc closes without resolving; Tab stays inside the popup.
const onKeydown = event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    if (confirmingDelete.value) confirmingDelete.value = false;
    else emit('close');
    return;
  }
  if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') {
    event.preventDefault();
    if (!confirmingDelete.value) emit('resolve');
    return;
  }
  if (event.key !== 'Tab') return;
  const items = focusables();
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
};

const askDelete = () => {
  confirmingDelete.value = true;
};

const cancelDelete = () => {
  confirmingDelete.value = false;
  focusResolve();
};

watch(
  () => props.reminder.id,
  () => {
    confirmingDelete.value = false;
    focusResolve();
  }
);

onMounted(focusResolve);
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-n-alpha-black1"
  >
    <div
      ref="dialogRef"
      data-testid="reminder-popup"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reminder-popup-title"
      aria-describedby="reminder-popup-message"
      class="flex flex-col w-full max-w-sm gap-3 p-4 border shadow-2xl bg-n-background border-n-weak rounded-xl text-n-slate-12"
      @keydown="onKeydown"
    >
      <header class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="i-lucide-bell-ring size-5 text-n-brand" />
          <h2 id="reminder-popup-title" class="text-base font-medium">
            {{ t('REMINDERS.POPUP.TITLE') }}
          </h2>
        </div>
        <button
          type="button"
          data-testid="reminder-popup-close"
          class="p-1 rounded hover:bg-n-alpha-2"
          :aria-label="t('REMINDERS.POPUP.CLOSE')"
          :title="t('REMINDERS.POPUP.CLOSE')"
          @click="emit('close')"
        >
          <span class="i-lucide-x size-4" />
        </button>
      </header>
      <p
        data-testid="reminder-popup-when"
        class="text-sm text-n-slate-11 tabular-nums"
      >
        {{ t('REMINDERS.WHEN', { date: dateLabel, time: timeLabel }) }}
      </p>
      <p
        id="reminder-popup-message"
        data-testid="reminder-popup-message"
        class="text-sm break-words whitespace-pre-line max-h-60 overflow-y-auto"
      >
        {{ reminder.message }}
      </p>
      <p
        v-if="waiting > 0"
        data-testid="reminder-popup-queue"
        class="text-xs text-n-slate-10"
      >
        {{ t('REMINDERS.POPUP.QUEUE', { count: waiting }) }}
      </p>
      <p
        v-if="error"
        data-testid="reminder-popup-error"
        role="alert"
        class="text-xs text-n-ruby-11"
      >
        {{ error }}
      </p>
      <div
        v-if="confirmingDelete"
        class="flex flex-wrap items-center justify-end gap-2"
      >
        <span class="text-sm me-auto">{{ t('REMINDERS.DELETE_CONFIRM') }}</span>
        <button
          type="button"
          data-testid="reminder-popup-cancel-delete"
          class="px-3 py-1.5 text-sm rounded-lg hover:bg-n-alpha-2"
          @click="cancelDelete"
        >
          {{ t('REMINDERS.FORM.CANCEL') }}
        </button>
        <button
          type="button"
          data-testid="reminder-popup-confirm-delete"
          :disabled="isBusy"
          class="px-3 py-1.5 text-sm text-white rounded-lg bg-n-ruby-9 hover:opacity-90 disabled:opacity-50"
          @click="emit('delete')"
        >
          {{ t('REMINDERS.ACTIONS.DELETE') }}
        </button>
      </div>
      <div v-else class="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          data-testid="reminder-popup-delete"
          class="px-3 py-1.5 text-sm rounded-lg text-n-ruby-11 hover:bg-n-alpha-2"
          @click="askDelete"
        >
          {{ t('REMINDERS.ACTIONS.DELETE') }}
        </button>
        <button
          type="button"
          data-testid="reminder-popup-edit"
          class="px-3 py-1.5 text-sm rounded-lg hover:bg-n-alpha-2"
          @click="emit('edit')"
        >
          {{ t('REMINDERS.ACTIONS.EDIT') }}
        </button>
        <button
          ref="resolveRef"
          type="button"
          data-testid="reminder-popup-resolve"
          :disabled="isBusy"
          class="px-3 py-1.5 text-sm text-white rounded-lg bg-n-brand hover:opacity-90 disabled:opacity-50"
          @click="emit('resolve')"
        >
          {{ t('REMINDERS.ACTIONS.RESOLVE') }}
        </button>
      </div>
    </div>
  </div>
</template>
