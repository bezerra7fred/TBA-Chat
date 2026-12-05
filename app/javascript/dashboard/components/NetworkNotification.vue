<script setup>
import { ref, computed, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useEmitter } from 'dashboard/composables/emitter';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import {
  isAConversationRoute,
  isAInboxViewRoute,
} from 'dashboard/helper/routeHelpers';
import { useEventListener } from '@vueuse/core';

import Button from 'dashboard/components-next/button/Button.vue';

const { t } = useI18n();
const route = useRoute();

const RECONNECTED_BANNER_TIMEOUT = 2000;

const showNotification = ref(!navigator.onLine && !document.hidden);
const isDisconnected = ref(false);
const isReconnecting = ref(false);
const isReconnected = ref(false);
let reconnectTimeout = null;
// A reconnect we forced after the tab was hidden must not flash the banner.
let silentReconnect = false;
// The user only gets the success banner if they saw the outage: a banner for
// the drop, or an offline state while the window was on screen.
let sawOutage = false;
// Only a real websocket reconnect (or the network coming back with the socket
// alive) may turn the outage into a "Reconnected" banner.
let reconnectObserved = false;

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
  window.location.reload();
};

const resetOutage = () => {
  showNotification.value = false;
  isDisconnected.value = false;
  isReconnecting.value = false;
  isReconnected.value = false;
  sawOutage = false;
  reconnectObserved = false;
  clearTimeout(reconnectTimeout);
};

const closeNotification = () => {
  showNotification.value = false;
  isReconnected.value = false;
  sawOutage = false;
  reconnectObserved = false;
  clearTimeout(reconnectTimeout);
};

const isInAnyOfTheRoutes = routeName => {
  return (
    isAConversationRoute(routeName, true) || isAInboxViewRoute(routeName, true)
  );
};

const updateWebsocketStatus = () => {
  silentReconnect = false;
  isDisconnected.value = true;
  // A drop while the tab is hidden is repaired silently.
  if (document.hidden) {
    showNotification.value = false;
    return;
  }
  sawOutage = true;
  reconnectObserved = false;
  showNotification.value = true;
};

const handleReconnectionCompleted = () => {
  // Only a reconnect the user witnessed earns the success banner. A catch-up
  // that finishes while the cable is still down must keep "Disconnected".
  if (silentReconnect || !sawOutage) {
    silentReconnect = false;
    resetOutage();
    return;
  }
  if (!reconnectObserved) {
    isReconnecting.value = false;
    isReconnected.value = false;
    showNotification.value = true;
    return;
  }
  silentReconnect = false;
  isDisconnected.value = false;
  isReconnecting.value = false;
  isReconnected.value = true;
  showNotification.value = true;
  clearTimeout(reconnectTimeout);
  reconnectTimeout = setTimeout(closeNotification, RECONNECTED_BANNER_TIMEOUT);
};

const handleReconnecting = ({ silent } = {}) => {
  // A repair we forced after the tab was hidden, or one that completes while
  // hidden, has no banner to show and no pending outage to keep.
  if (silent || document.hidden) {
    silentReconnect = true;
    resetOutage();
    return;
  }
  if (!sawOutage) return;
  reconnectObserved = true;
  if (isInAnyOfTheRoutes(route.name)) {
    isReconnecting.value = true;
    isReconnected.value = false;
    showNotification.value = true;
  } else {
    handleReconnectionCompleted();
  }
};

const updateOnlineStatus = event => {
  // Case: Websocket is not disconnected
  // If the app goes offline, show the notification
  // If the app goes online, close the notification

  // Case: Websocket is disconnected
  // If the app goes offline, show the notification
  // If the app goes online but the websocket is disconnected, don't close the notification
  // If the app goes online and the websocket is not disconnected, close the notification

  if (event.type === 'offline') {
    if (document.hidden) return;
    sawOutage = true;
    reconnectObserved = false;
    showNotification.value = true;
    return;
  }

  if (event.type !== 'online') return;
  // Coming back online while hidden must not queue a banner for later.
  if (document.hidden) {
    if (!isDisconnected.value) resetOutage();
    return;
  }
  // The socket is still down: wait for the websocket reconnect instead.
  if (isDisconnected.value) return;
  if (!sawOutage) {
    resetOutage();
    return;
  }
  reconnectObserved = true;
  handleReconnectionCompleted();
};

useEventListener('online', updateOnlineStatus);
useEventListener('offline', updateOnlineStatus);
useEmitter(BUS_EVENTS.WEBSOCKET_DISCONNECT, updateWebsocketStatus);
useEmitter(
  BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED,
  handleReconnectionCompleted
);
useEmitter(BUS_EVENTS.WEBSOCKET_RECONNECT, handleReconnecting);

onBeforeUnmount(() => {
  clearTimeout(reconnectTimeout);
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
          @click="closeNotification"
        />
      </div>
    </div>
  </transition>
</template>
