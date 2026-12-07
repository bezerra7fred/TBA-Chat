<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  nextFullHour,
  toUtcIso,
  toZonedInputs,
} from 'dashboard/helper/reminders';

const props = defineProps({
  // null for a new reminder.
  reminder: { type: Object, default: null },
  timeZone: { type: String, required: true },
  maxLength: { type: Number, default: 500 },
  isSaving: { type: Boolean, default: false },
});

const emit = defineEmits(['submit', 'cancel']);

const { t } = useI18n();

const initial = toZonedInputs(
  props.reminder?.remind_at || nextFullHour(),
  props.timeZone
);
const message = ref(props.reminder?.message || '');
const date = ref(initial.date);
const time = ref(initial.time);
const remindEnabled = ref(props.reminder?.remind_enabled ?? true);
const status = ref(props.reminder?.status || 'pending');
const error = ref('');
const messageRef = ref(null);

const isEditing = computed(() => Boolean(props.reminder));
const length = computed(() => message.value.trim().length);

const validate = () => {
  if (!length.value) return 'REMINDERS.FORM.MESSAGE_REQUIRED';
  if (length.value > props.maxLength) return 'REMINDERS.FORM.MESSAGE_TOO_LONG';
  if (!date.value || !time.value) return 'REMINDERS.FORM.DATE_REQUIRED';
  return '';
};

const onSubmit = () => {
  error.value = validate();
  if (error.value) return;
  emit('submit', {
    message: message.value.trim(),
    remind_at: toUtcIso(date.value, time.value, props.timeZone),
    remind_enabled: remindEnabled.value,
    status: status.value,
  });
};

onMounted(async () => {
  await nextTick();
  messageRef.value?.focus();
});
</script>

<template>
  <form
    data-testid="reminder-form"
    class="flex flex-col gap-3 p-3 overflow-y-auto"
    novalidate
    @submit.prevent="onSubmit"
    @keydown.esc.stop.prevent="emit('cancel')"
  >
    <h3 class="text-sm font-medium">
      {{
        isEditing
          ? t('REMINDERS.FORM.TITLE_EDIT')
          : t('REMINDERS.FORM.TITLE_NEW')
      }}
    </h3>
    <label class="flex flex-col gap-1 text-xs text-n-slate-11">
      {{ t('REMINDERS.FORM.MESSAGE') }}
      <textarea
        ref="messageRef"
        v-model="message"
        data-testid="reminder-message"
        rows="3"
        required
        :maxlength="maxLength"
        :aria-invalid="error.startsWith('REMINDERS.FORM.MESSAGE')"
        class="w-full px-2 py-1.5 text-sm rounded-lg border border-n-weak bg-n-background text-n-slate-12 resize-none focus:outline-none focus:ring-1 focus:ring-n-brand"
      />
      <span class="self-end text-xxs tabular-nums">
        {{ t('REMINDERS.FORM.COUNTER', { count: length, max: maxLength }) }}
      </span>
    </label>
    <div class="grid grid-cols-2 gap-2">
      <label class="flex flex-col gap-1 text-xs text-n-slate-11">
        {{ t('REMINDERS.FORM.DATE') }}
        <input
          v-model="date"
          data-testid="reminder-date"
          type="date"
          required
          class="px-2 py-1.5 text-sm rounded-lg border border-n-weak bg-n-background text-n-slate-12 focus:outline-none focus:ring-1 focus:ring-n-brand"
        />
      </label>
      <label class="flex flex-col gap-1 text-xs text-n-slate-11">
        {{ t('REMINDERS.FORM.TIME') }}
        <input
          v-model="time"
          data-testid="reminder-time"
          type="time"
          required
          class="px-2 py-1.5 text-sm rounded-lg border border-n-weak bg-n-background text-n-slate-12 focus:outline-none focus:ring-1 focus:ring-n-brand"
        />
      </label>
    </div>
    <p class="text-xxs text-n-slate-10">
      {{ t('REMINDERS.FORM.TIME_ZONE', { zone: timeZone }) }}
    </p>
    <label class="flex items-center gap-2 text-sm">
      <input
        v-model="remindEnabled"
        data-testid="reminder-enabled"
        type="checkbox"
        class="size-4"
      />
      {{ t('REMINDERS.FORM.REMIND') }}
    </label>
    <label class="flex flex-col gap-1 text-xs text-n-slate-11">
      {{ t('REMINDERS.FORM.STATUS') }}
      <select
        v-model="status"
        data-testid="reminder-status"
        class="px-2 py-1.5 text-sm rounded-lg border border-n-weak bg-n-background text-n-slate-12 focus:outline-none focus:ring-1 focus:ring-n-brand"
      >
        <option value="pending">
          {{ t('REMINDERS.FORM.STATUS_PENDING') }}
        </option>
        <option value="done">{{ t('REMINDERS.FORM.STATUS_DONE') }}</option>
      </select>
    </label>
    <p
      v-if="error"
      data-testid="reminder-form-error"
      role="alert"
      class="text-xs text-n-ruby-11"
    >
      {{ t(error, { max: maxLength }) }}
    </p>
    <div class="flex justify-end gap-2">
      <button
        type="button"
        data-testid="reminder-cancel"
        class="px-3 py-1.5 text-sm rounded-lg hover:bg-n-alpha-2"
        @click="emit('cancel')"
      >
        {{ t('REMINDERS.FORM.CANCEL') }}
      </button>
      <button
        type="submit"
        data-testid="reminder-save"
        :disabled="isSaving"
        class="px-3 py-1.5 text-sm text-white rounded-lg bg-n-brand hover:opacity-90 disabled:opacity-50"
      >
        {{ t('REMINDERS.FORM.SAVE') }}
      </button>
    </div>
  </form>
</template>
