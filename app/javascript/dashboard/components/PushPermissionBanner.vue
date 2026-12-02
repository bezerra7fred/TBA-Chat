<script setup>
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStore } from 'dashboard/composables/store';
import {
  ensurePushSubscription,
  requestPushPermissions,
} from 'dashboard/helper/pushHelper';
import { setNativePushActive } from 'dashboard/helper/desktopNotification';
import { shouldUseNativePush } from 'dashboard/helper/pushNotificationSettings';
import {
  PUSH_PROMPT_DISMISSED_KEY,
  shouldShowPushPrompt,
} from 'dashboard/helper/pushPermissionBanner';

const { t } = useI18n();
const store = useStore();

const permission = ref('denied');
const dismissed = ref(false);

const supported =
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  Boolean(window.chatwootConfig?.vapidPublicKey);

const visible = computed(() =>
  shouldShowPushPrompt({
    permission: permission.value,
    supported,
    dismissed: dismissed.value,
  })
);

const readPermission = () => {
  permission.value =
    'Notification' in window ? Notification.permission : 'denied';
};

onMounted(() => {
  readPermission();
  try {
    dismissed.value =
      localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) === 'true';
  } catch {
    dismissed.value = false;
  }
});

const dismiss = () => {
  dismissed.value = true;
  try {
    localStorage.setItem(PUSH_PROMPT_DISMISSED_KEY, 'true');
  } catch {
    // Storage can be unavailable; the prompt stays closed for this session.
  }
};

const activate = () => {
  requestPushPermissions({
    onSuccess: async () => {
      readPermission();
      const subscription = await ensurePushSubscription();
      await store.dispatch('userNotificationSettings/get');
      const flags =
        store.getters['userNotificationSettings/getSelectedPushFlags'];
      setNativePushActive(shouldUseNativePush(subscription, flags));
    },
  });
  // The browser decision is final; refresh so a denied prompt disappears.
  setTimeout(readPermission, 1000);
};
</script>

<template>
  <div>
    <div
      v-if="visible"
      class="flex items-center justify-between gap-3 px-4 py-2 text-sm border-b bg-n-alpha-1 border-n-weak text-n-slate-12"
    >
      <span>{{ t('PUSH_PERMISSION.MESSAGE') }}</span>
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="px-3 py-1 rounded-lg text-n-blue-11 hover:bg-n-blue-2"
          @click="activate"
        >
          {{ t('PUSH_PERMISSION.ACTIVATE') }}
        </button>
        <button
          type="button"
          class="px-2 py-1 rounded-lg hover:bg-n-alpha-2"
          :aria-label="t('PUSH_PERMISSION.DISMISS')"
          @click="dismiss"
        >
          <i class="i-ri-close-line" aria-hidden="true" />
        </button>
      </div>
    </div>
  </div>
</template>
