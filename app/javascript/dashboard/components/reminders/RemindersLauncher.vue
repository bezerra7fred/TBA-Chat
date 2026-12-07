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
import { useWindowSize } from '@vueuse/core';
import { useMapGetter } from 'dashboard/composables/store';
import { useRemindersStore } from 'dashboard/stores/reminders';
import {
  formatReminderDate,
  formatReminderTime,
  playReminderChime,
  reminderKey,
  resolveTimeZone,
} from 'dashboard/helper/reminders';
import ReminderForm from './ReminderForm.vue';
import ReminderPopup from './ReminderPopup.vue';

// Due reminders are checked every 30 s and the list is fetched again at most
// once a minute, so reminders made on another device also show up. No
// websocket is needed for this.
const CHECK_INTERVAL_MS = 30_000;
const REFRESH_INTERVAL_MS = 60_000;

const { t, locale } = useI18n();
const store = useRemindersStore();
const currentUserId = useMapGetter('getCurrentUserID');
const { width: viewportWidth } = useWindowSize();

const timeZone = resolveTimeZone();
const now = ref(Date.now());
const showForm = ref(false);
const formReminder = ref(null);
const isSaving = ref(false);
const isBusy = ref(false);
const notice = ref('');
const pendingDeleteId = ref(null);
const showCompleted = ref(false);
const newButtonRef = ref(null);
const notificationPermission = ref(
  typeof window !== 'undefined' && 'Notification' in window
    ? window.Notification.permission
    : 'unsupported'
);
let checkTimer = null;

// Same corner and sizes as the notebook window.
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

const dateOf = reminder =>
  formatReminderDate(reminder.remind_at, timeZone, locale.value);
const timeOf = reminder =>
  formatReminderTime(reminder.remind_at, timeZone, locale.value);
const isOverdue = reminder =>
  reminder.status === 'pending' && Date.parse(reminder.remind_at) <= now.value;

const errorMessage = error =>
  error?.response?.data?.message || t('REMINDERS.ACTION_ERROR');

const notifyInBackground = reminders => {
  if (document.visibilityState !== 'hidden') return;
  if (notificationPermission.value !== 'granted') return;
  reminders.forEach(reminder => {
    try {
      const notification = new window.Notification(t('REMINDERS.POPUP.TITLE'), {
        body: `${t('REMINDERS.WHEN', { date: dateOf(reminder), time: timeOf(reminder) })}\n${reminder.message}`,
        tag: `tba-reminder-${reminderKey(reminder)}`,
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    } catch {
      // Some browsers only allow notifications from a service worker; the
      // popup is still waiting in the page.
    }
  });
};

const check = async () => {
  if (!currentUserId.value) return;
  now.value = Date.now();
  if (
    !store.isLoaded ||
    now.value - store.lastFetchedAt >= REFRESH_INTERVAL_MS
  ) {
    try {
      await store.load();
    } catch {
      return;
    }
  }
  notifyInBackground(store.collectDue(now.value));
};

const onVisibilityChange = () => {
  if (document.visibilityState === 'visible') check();
};

const focusPanel = async () => {
  await nextTick();
  newButtonRef.value?.focus();
};

const openForm = (reminder = null) => {
  notice.value = '';
  pendingDeleteId.value = null;
  formReminder.value = reminder;
  showForm.value = true;
};

const closeForm = () => {
  showForm.value = false;
  formReminder.value = null;
  store.editRequest = null;
  focusPanel();
};

const onSubmit = async payload => {
  isSaving.value = true;
  notice.value = '';
  try {
    if (formReminder.value) await store.update(formReminder.value.id, payload);
    else await store.create(payload);
    closeForm();
  } catch (error) {
    notice.value = errorMessage(error);
  } finally {
    isSaving.value = false;
  }
};

const runAction = async action => {
  notice.value = '';
  isBusy.value = true;
  try {
    await action();
    return true;
  } catch (error) {
    notice.value = errorMessage(error);
    return false;
  } finally {
    isBusy.value = false;
  }
};

const confirmDelete = async id => {
  pendingDeleteId.value = null;
  await runAction(() => store.remove(id));
};

const closePanel = () => {
  showForm.value = false;
  pendingDeleteId.value = null;
  store.close();
};

const requestNotifications = async () => {
  try {
    notificationPermission.value =
      await window.Notification.requestPermission();
  } catch {
    notificationPermission.value = window.Notification.permission;
  }
};

// Popup actions. X only closes: the reminder stays pending.
const currentAlert = computed(() => store.currentAlert);
const waiting = computed(() => Math.max(store.queuedCount - 1, 0));

const resolveAlert = () =>
  runAction(() => store.complete(currentAlert.value.id));

const editAlert = () => {
  const reminder = currentAlert.value;
  notice.value = '';
  store.dismissCurrent();
  store.edit(reminder.id);
};

const deleteAlert = () => runAction(() => store.remove(currentAlert.value.id));

const closeAlert = () => {
  notice.value = '';
  store.dismissCurrent();
};

// A reminder counts as shown when its popup appears, so a reload of the tab
// does not show it again. The chime plays once per popup.
watch(
  () => (currentAlert.value ? reminderKey(currentAlert.value) : null),
  key => {
    if (!key) return;
    store.markShown(currentAlert.value);
    if (!store.muted) playReminderChime();
  }
);

watch(
  () => store.showRequest,
  () => {
    if (!store.isLoaded) check();
    if (!showForm.value) focusPanel();
  }
);

watch(
  () => store.editRequest,
  request => {
    if (!request) return;
    const reminder = request.id
      ? store.reminders.find(item => item.id === request.id) || null
      : null;
    openForm(reminder);
  }
);

watch(currentUserId, (next, previous) => {
  if (previous === undefined || next === previous) return;
  showForm.value = false;
  formReminder.value = null;
  store.resetForUserChange();
  if (next !== undefined) check();
});

onMounted(() => {
  check();
  checkTimer = setInterval(check, CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  clearInterval(checkTimer);
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

<template>
  <div class="contents">
    <section
      v-if="store.isOpen"
      data-testid="reminders-window"
      role="dialog"
      aria-modal="false"
      :aria-label="t('REMINDERS.TITLE')"
      :style="panelStyle"
      class="fixed z-40 flex flex-col overflow-hidden border shadow-2xl h-[28rem] bg-n-background border-n-weak rounded-xl text-n-slate-12"
    >
      <header
        class="flex items-center justify-between gap-2 px-3 py-2 border-b border-n-weak bg-n-solid-1"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="i-lucide-bell-ring size-4 text-n-slate-11" />
          <h2 class="text-sm font-medium truncate">
            {{ t('REMINDERS.TITLE') }}
          </h2>
        </div>
        <div class="flex items-center gap-1">
          <button
            ref="newButtonRef"
            type="button"
            data-testid="reminders-new"
            class="p-1 rounded hover:bg-n-alpha-2"
            :aria-label="t('REMINDERS.NEW')"
            :title="t('REMINDERS.NEW')"
            @click="openForm()"
          >
            <span class="i-lucide-plus size-4" />
          </button>
          <button
            type="button"
            data-testid="reminders-mute"
            class="p-1 rounded hover:bg-n-alpha-2"
            :aria-pressed="store.muted"
            :aria-label="
              store.muted ? t('REMINDERS.UNMUTE') : t('REMINDERS.MUTE')
            "
            :title="store.muted ? t('REMINDERS.UNMUTE') : t('REMINDERS.MUTE')"
            @click="store.setMuted(!store.muted)"
          >
            <span
              :class="store.muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
              class="size-4"
            />
          </button>
          <button
            type="button"
            data-testid="reminders-close"
            class="p-1 rounded hover:bg-n-alpha-2"
            :aria-label="t('REMINDERS.CLOSE')"
            :title="t('REMINDERS.CLOSE')"
            @click="closePanel"
          >
            <span class="i-lucide-x size-4" />
          </button>
        </div>
      </header>

      <p
        v-if="notice"
        data-testid="reminders-notice"
        role="alert"
        class="px-3 py-2 text-xs border-b border-n-weak text-n-ruby-11"
      >
        {{ notice }}
      </p>

      <ReminderForm
        v-if="showForm"
        :key="formReminder ? formReminder.id : 'new'"
        :reminder="formReminder"
        :time-zone="timeZone"
        :max-length="store.maxMessageLength"
        :is-saving="isSaving"
        @submit="onSubmit"
        @cancel="closeForm"
      />

      <div v-else class="flex flex-col flex-1 min-h-0 overflow-y-auto">
        <button
          v-if="notificationPermission === 'default'"
          type="button"
          data-testid="reminders-enable-notifications"
          class="flex items-center gap-2 px-3 py-2 text-xs text-start border-b border-n-weak text-n-slate-11 hover:bg-n-alpha-2"
          @click="requestNotifications"
        >
          <span class="i-lucide-bell-plus size-4" />
          {{ t('REMINDERS.ENABLE_NOTIFICATIONS') }}
        </button>
        <p
          v-if="store.loadError && !store.isLoaded"
          class="px-3 py-4 text-sm text-n-ruby-11"
        >
          {{ t('REMINDERS.LOAD_ERROR') }}
        </p>
        <section data-testid="reminders-upcoming" class="flex flex-col">
          <h3 class="px-3 pt-3 pb-1 text-xs font-medium text-n-slate-11">
            {{ t('REMINDERS.UPCOMING') }}
          </h3>
          <p
            v-if="store.isLoaded && !store.upcoming.length"
            class="px-3 py-2 text-sm text-n-slate-10"
          >
            {{ t('REMINDERS.EMPTY') }}
          </p>
          <ul class="flex flex-col m-0 list-none">
            <li
              v-for="reminder in store.upcoming"
              :key="reminder.id"
              :data-testid="`reminder-item-${reminder.id}`"
              class="flex flex-col gap-1 px-3 py-2 border-b border-n-weak"
            >
              <div class="flex items-center gap-2 text-xs tabular-nums">
                <span
                  :class="
                    isOverdue(reminder) ? 'text-n-ruby-11' : 'text-n-slate-11'
                  "
                >
                  {{
                    t('REMINDERS.WHEN', {
                      date: dateOf(reminder),
                      time: timeOf(reminder),
                    })
                  }}
                </span>
                <span v-if="isOverdue(reminder)" class="text-n-ruby-11">
                  {{ t('REMINDERS.OVERDUE') }}
                </span>
                <span
                  v-if="!reminder.remind_enabled"
                  class="i-lucide-bell-off size-3 text-n-slate-10"
                  :title="t('REMINDERS.ALERT_OFF')"
                  :aria-label="t('REMINDERS.ALERT_OFF')"
                  role="img"
                />
              </div>
              <p class="text-sm break-words whitespace-pre-line line-clamp-3">
                {{ reminder.message }}
              </p>
              <div
                v-if="pendingDeleteId === reminder.id"
                class="flex items-center justify-end gap-2 text-xs"
              >
                <span class="me-auto">{{ t('REMINDERS.DELETE_CONFIRM') }}</span>
                <button
                  type="button"
                  class="px-2 py-1 rounded hover:bg-n-alpha-2"
                  @click="pendingDeleteId = null"
                >
                  {{ t('REMINDERS.FORM.CANCEL') }}
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-confirm-delete-${reminder.id}`"
                  class="px-2 py-1 text-white rounded bg-n-ruby-9"
                  @click="confirmDelete(reminder.id)"
                >
                  {{ t('REMINDERS.ACTIONS.DELETE') }}
                </button>
              </div>
              <div v-else class="flex items-center justify-end gap-1">
                <button
                  type="button"
                  :data-testid="`reminder-resolve-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2"
                  :aria-label="t('REMINDERS.ACTIONS.RESOLVE')"
                  :title="t('REMINDERS.ACTIONS.RESOLVE')"
                  :disabled="isBusy"
                  @click="runAction(() => store.complete(reminder.id))"
                >
                  <span class="i-lucide-check size-4" />
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-edit-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2"
                  :aria-label="t('REMINDERS.ACTIONS.EDIT')"
                  :title="t('REMINDERS.ACTIONS.EDIT')"
                  @click="openForm(reminder)"
                >
                  <span class="i-lucide-pencil size-4" />
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-delete-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2 text-n-ruby-11"
                  :aria-label="t('REMINDERS.ACTIONS.DELETE')"
                  :title="t('REMINDERS.ACTIONS.DELETE')"
                  @click="pendingDeleteId = reminder.id"
                >
                  <span class="i-lucide-trash-2 size-4" />
                </button>
              </div>
            </li>
          </ul>
        </section>

        <section data-testid="reminders-completed" class="flex flex-col">
          <button
            type="button"
            data-testid="reminders-toggle-completed"
            class="flex items-center gap-1 px-3 pt-3 pb-1 text-xs font-medium text-start text-n-slate-11"
            :aria-expanded="showCompleted"
            @click="showCompleted = !showCompleted"
          >
            <span
              :class="
                showCompleted
                  ? 'i-lucide-chevron-down'
                  : 'i-lucide-chevron-right'
              "
              class="size-3"
            />
            {{ t('REMINDERS.COMPLETED', { count: store.completed.length }) }}
          </button>
          <ul v-if="showCompleted" class="flex flex-col m-0 list-none">
            <li
              v-for="reminder in store.completed"
              :key="reminder.id"
              :data-testid="`reminder-item-${reminder.id}`"
              class="flex flex-col gap-1 px-3 py-2 border-b border-n-weak text-n-slate-11"
            >
              <span class="text-xs tabular-nums">
                {{
                  t('REMINDERS.WHEN', {
                    date: dateOf(reminder),
                    time: timeOf(reminder),
                  })
                }}
              </span>
              <p
                class="text-sm line-through break-words whitespace-pre-line line-clamp-3"
              >
                {{ reminder.message }}
              </p>
              <div
                v-if="pendingDeleteId === reminder.id"
                class="flex items-center justify-end gap-2 text-xs"
              >
                <span class="me-auto">{{ t('REMINDERS.DELETE_CONFIRM') }}</span>
                <button
                  type="button"
                  class="px-2 py-1 rounded hover:bg-n-alpha-2"
                  @click="pendingDeleteId = null"
                >
                  {{ t('REMINDERS.FORM.CANCEL') }}
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-confirm-delete-${reminder.id}`"
                  class="px-2 py-1 text-white rounded bg-n-ruby-9"
                  @click="confirmDelete(reminder.id)"
                >
                  {{ t('REMINDERS.ACTIONS.DELETE') }}
                </button>
              </div>
              <div v-else class="flex items-center justify-end gap-1">
                <button
                  type="button"
                  :data-testid="`reminder-reopen-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2"
                  :aria-label="t('REMINDERS.ACTIONS.REOPEN')"
                  :title="t('REMINDERS.ACTIONS.REOPEN')"
                  :disabled="isBusy"
                  @click="runAction(() => store.reopen(reminder.id))"
                >
                  <span class="i-lucide-rotate-ccw size-4" />
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-edit-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2"
                  :aria-label="t('REMINDERS.ACTIONS.EDIT')"
                  :title="t('REMINDERS.ACTIONS.EDIT')"
                  @click="openForm(reminder)"
                >
                  <span class="i-lucide-pencil size-4" />
                </button>
                <button
                  type="button"
                  :data-testid="`reminder-delete-${reminder.id}`"
                  class="p-1 rounded hover:bg-n-alpha-2 text-n-ruby-11"
                  :aria-label="t('REMINDERS.ACTIONS.DELETE')"
                  :title="t('REMINDERS.ACTIONS.DELETE')"
                  @click="pendingDeleteId = reminder.id"
                >
                  <span class="i-lucide-trash-2 size-4" />
                </button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </section>

    <ReminderPopup
      v-if="currentAlert"
      :reminder="currentAlert"
      :time-zone="timeZone"
      :waiting="waiting"
      :is-busy="isBusy"
      :error="notice"
      @resolve="resolveAlert"
      @edit="editAlert"
      @delete="deleteAlert"
      @close="closeAlert"
    />
  </div>
</template>
