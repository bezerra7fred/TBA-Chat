<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useEmitter } from 'dashboard/composables/emitter';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import BaseActionCableConnector from 'shared/helpers/BaseActionCableConnector';
import { useEventListener } from '@vueuse/core';

import Button from 'dashboard/components-next/button/Button.vue';

const { t } = useI18n();

const RECONNECTED_BANNER_TIMEOUT = 2000;
// A repair in flight gets this long to finish before the outage is reported.
const CONNECTION_CHECK_DELAY = 500;
// While the connector repairs a drop the user never saw, the banner stays
// quiet and looks again once; a repair that really fails still gets a banner.
const SILENT_REPAIR_RECHECK_DELAY = 3000;

const showNotification = ref(!navigator.onLine && !document.hidden);
const isDisconnected = ref(false);
const isReconnecting = ref(false);
const isReconnected = ref(false);

let checkTimer = null;
let reconnectTimer = null;
// The user has seen "Disconnected"; the next successful connection earns the
// success banner. It is the only state the banner keeps between events.
let sawOutage = false;
// A silent repair must not paint "Conectado" when it finishes.
let silentReconnect = false;
// A silent repair cannot hide a real outage forever: after this deadline the
// banner reports the drop even if the connector still flags a silent repair.
let silentRepairDeadline = 0;

const bannerText = computed(() => {
  if (isReconnecting.value) return t('NETWORK.NOTIFICATION.RECONNECTING');
  if (isReconnected.value) return t('NETWORK.NOTIFICATION.RECONNECT_SUCCESS');
  return t('NETWORK.NOTIFICATION.OFFLINE');
});

const iconName = computed(() => (isReconnected.value ? 'wifi' : 'wifi-off'));
const canRefresh = computed(
  () => !isReconnecting.value && !isReconnected.value
);

const refreshPage = () => {
  // A full reload re-evaluates the socket and catches up on load.
  window.location.reload();
};

const clearCheckTimer = () => {
  if (checkTimer) {
    clearTimeout(checkTimer);
    checkTimer = null;
  }
};

const hideNotification = () => {
  clearCheckTimer();
  clearTimeout(reconnectTimer);
  showNotification.value = false;
  isDisconnected.value = false;
  isReconnecting.value = false;
  isReconnected.value = false;
  sawOutage = false;
  silentReconnect = false;
  silentRepairDeadline = 0;
};

const showDisconnected = () => {
  if (document.hidden) return;
  sawOutage = true;
  isDisconnected.value = true;
  isReconnecting.value = false;
  isReconnected.value = false;
  showNotification.value = true;
};

const showReconnected = () => {
  isDisconnected.value = false;
  isReconnecting.value = false;
  isReconnected.value = true;
  showNotification.value = true;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(hideNotification, RECONNECTED_BANNER_TIMEOUT);
  silentRepairDeadline = 0;
};

// Single decision point: the UI depends on the cable's real state, never on the
// last event. Offline reports at once; a down socket waits one window for a
// repair already in flight so a return does not flash a banner.
const evaluateConnection = () => {
  clearCheckTimer();
  if (document.hidden) return;

  if (!navigator.onLine) {
    showDisconnected();
    return;
  }

  if (BaseActionCableConnector.isSilentRepairInFlight()) {
    const now = Date.now();
    if (!silentRepairDeadline) {
      silentRepairDeadline = now + SILENT_REPAIR_RECHECK_DELAY;
    }
    if (now < silentRepairDeadline) {
      checkTimer = setTimeout(() => {
        checkTimer = null;
        evaluateConnection();
      }, silentRepairDeadline - now);
      return;
    }
    // The repair had its chance: a socket that is still down is a real outage.
    if (BaseActionCableConnector.isConnected()) {
      if (sawOutage) showReconnected();
      else hideNotification();
      return;
    }
    showDisconnected();
    return;
  }

  silentRepairDeadline = 0;

  if (BaseActionCableConnector.isConnected()) {
    if (sawOutage) showReconnected();
    else hideNotification();
    return;
  }

  checkTimer = setTimeout(() => {
    checkTimer = null;
    if (document.hidden) return;
    if (BaseActionCableConnector.isConnected()) {
      if (sawOutage) showReconnected();
      else hideNotification();
      return;
    }
    showDisconnected();
  }, CONNECTION_CHECK_DELAY);
};

const handleDisconnect = () => {
  evaluateConnection();
};

const handleReconnect = payload => {
  // A repair the user never saw must not paint anything.
  silentReconnect = Boolean(payload?.silent);
  if (silentReconnect) return;
  if (!sawOutage || document.hidden) return;
  isReconnecting.value = true;
  isReconnected.value = false;
  showNotification.value = true;
};

const handleReconnectCompleted = () => {
  if (silentReconnect) {
    hideNotification();
    return;
  }
  if (!sawOutage) {
    hideNotification();
    return;
  }
  if (BaseActionCableConnector.isConnected()) {
    showReconnected();
    return;
  }
  // Catch-up finished while the socket is still down: keep the outage visible.
  isReconnecting.value = false;
  isReconnected.value = false;
  showNotification.value = true;
};

const updateOnlineStatus = event => {
  if (event.type === 'offline') {
    if (!document.hidden) showDisconnected();
    return;
  }
  if (event.type === 'online') evaluateConnection();
};

const handleVisibilityChange = () => {
  if (document.hidden) {
    clearCheckTimer();
    return;
  }
  evaluateConnection();
};

const handleWindowFocus = () => {
  if (!document.hidden) evaluateConnection();
};

onMounted(evaluateConnection);

const stopVisibility = useEventListener(
  document,
  'visibilitychange',
  handleVisibilityChange
);
const stopFocus = useEventListener('focus', handleWindowFocus);
const stopOnline = useEventListener('online', updateOnlineStatus);
const stopOffline = useEventListener('offline', updateOnlineStatus);

useEmitter(BUS_EVENTS.WEBSOCKET_DISCONNECT, handleDisconnect);
useEmitter(BUS_EVENTS.WEBSOCKET_RECONNECT, handleReconnect);
useEmitter(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED, handleReconnectCompleted);

onBeforeUnmount(() => {
  stopVisibility();
  stopFocus();
  stopOnline();
  stopOffline();
  clearCheckTimer();
  clearTimeout(reconnectTimer);
});
</script>

<template>
  <transition name="network-notification-fade" tag="div">
    <div v-show="showNotification" class="fixed z-50 top-2 left-2 group">
      <div
        class="relative flex items-center justify-between w-full px-2 py-1 bg-n-amber-4 dark:bg-n-amber-8 rounded-lg shadow-lg"
      >
        <fluent-icon :icon="iconName" class="text-n-amber-12" size="18" />
        <span class="px-2 text-xs font-medium tracking-wide text-n-amber-12">
          {{ bannerText }}
        </span>
        <Button
          v-if="canRefresh"
          ghost
          sm
          amber
          icon="i-lucide-refresh-ccw"
          :title="$t('NETWORK.BUTTON.REFRESH')"
          class="!text-n-amber-12 dark:!text-n-amber-9"
          @click="refreshPage"
        />

        <Button
          ghost
          sm
          amber
          icon="i-lucide-x"
          class="!text-n-amber-12 dark:!text-n-amber-9"
          @click="hideNotification"
        />
      </div>
    </div>
  </transition>
</template>
