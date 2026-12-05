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
import BaseActionCableConnector from 'shared/helpers/BaseActionCableConnector';
import { useEventListener } from '@vueuse/core';

import Button from 'dashboard/components-next/button/Button.vue';

const { t } = useI18n();
const route = useRoute();

const RECONNECTED_BANNER_TIMEOUT = 2000;
// Give an in-flight repair this long to finish before reporting the outage on
// return. An offline browser shows at once, since no repair can succeed.
const RETURN_CONNECTION_CHECK_DELAY = 500;

const showNotification = ref(!navigator.onLine && !document.hidden);
const isDisconnected = ref(false);
const isReconnecting = ref(false);
const isReconnected = ref(false);
let reconnectTimeout = null;
let returnCheckTimeout = null;
// A reconnect we forced after the tab was hidden must not flash the banner.
let silentReconnect = false;
// The user only gets the success banner if they saw the outage: a banner for
// the drop, or an offline state while the window was on screen.
let sawOutage = false;
// Only a real websocket reconnect (or the network coming back with the socket
// alive) may turn the outage into a "Reconnected" banner.
let reconnectObserved = false;
// Set when the window comes back and the socket is really down: the user is
// looking at "Disconnected", so the late repair must report its recovery.
let returnOutageShown = false;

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

const clearReturnCheck = () => {
  if (returnCheckTimeout) {
    clearTimeout(returnCheckTimeout);
    returnCheckTimeout = null;
  }
};

// The tab can come back with a socket that died while it was hidden and no
// disconnect event ever reached the UI. Ask the cable for its real state
// instead of trusting what the last event said.
const isCableDown = () =>
  !navigator.onLine || !BaseActionCableConnector.isCableConnected();

const resetOutage = () => {
  clearReturnCheck();
  showNotification.value = false;
  isDisconnected.value = false;
  isReconnecting.value = false;
  isReconnected.value = false;
  sawOutage = false;
  reconnectObserved = false;
  silentReconnect = false;
  returnOutageShown = false;
  clearTimeout(reconnectTimeout);
};

const closeNotification = () => {
  showNotification.value = false;
  isReconnected.value = false;
  sawOutage = false;
  reconnectObserved = false;
  returnOutageShown = false;
  clearTimeout(reconnectTimeout);
};

const isInAnyOfTheRoutes = routeName => {
  return (
    isAConversationRoute(routeName, true) || isAInboxViewRoute(routeName, true)
  );
};

const updateWebsocketStatus = () => {
  silentReconnect = false;
  returnOutageShown = false;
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

const showDisconnected = () => {
  if (document.hidden) return;
  returnOutageShown = true;
  silentReconnect = false;
  sawOutage = true;
  reconnectObserved = false;
  isDisconnected.value = true;
  isReconnecting.value = false;
  isReconnected.value = false;
  showNotification.value = true;
};

const evaluateReturnedConnection = () => {
  returnCheckTimeout = null;
  if (document.hidden) return;
  // The repair succeeded while we waited: the return stays silent.
  if (!isCableDown()) {
    if (!sawOutage) resetOutage();
    return;
  }
  showDisconnected();
};

const scheduleReturnCheck = () => {
  if (document.hidden) return;
  clearReturnCheck();
  returnCheckTimeout = setTimeout(
    evaluateReturnedConnection,
    navigator.onLine ? RETURN_CONNECTION_CHECK_DELAY : 0
  );
};

const handleReconnectionCompleted = () => {
  clearReturnCheck();
  // Only a reconnect the user witnessed earns the success banner. A catch-up
  // that finishes while the cable is still down must keep "Disconnected".
  if (silentReconnect || !sawOutage) {
    silentReconnect = false;
    resetOutage();
    return;
  }
  if (!reconnectObserved && !returnOutageShown) {
    isReconnecting.value = false;
    isReconnected.value = false;
    showNotification.value = true;
    return;
  }
  silentReconnect = false;
  returnOutageShown = false;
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
    // The user returned to a visible "Disconnected" banner: this repair is the
    // recovery they are waiting for, so keep it until the success banner.
    if (returnOutageShown && !document.hidden) {
      silentReconnect = false;
      reconnectObserved = true;
      return;
    }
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
    returnOutageShown = false;
    sawOutage = true;
    reconnectObserved = false;
    showNotification.value = true;
    return;
  }

  if (event.type !== 'online') return;
  // Coming back online while hidden must not queue a banner for later; the
  // visibility check reports the real state when the window returns.
  if (document.hidden) {
    if (!isDisconnected.value) resetOutage();
    return;
  }
  // The socket is still down: give the reconnect a moment, then report it.
  if (isCableDown()) {
    scheduleReturnCheck();
    return;
  }
  if (!sawOutage) {
    resetOutage();
    return;
  }
  reconnectObserved = true;
  handleReconnectionCompleted();
};

const handleVisibilityChange = () => {
  if (document.hidden) {
    clearReturnCheck();
    return;
  }
  if (isCableDown()) {
    scheduleReturnCheck();
    return;
  }
  if (!sawOutage) resetOutage();
};

const handleWindowFocus = () => {
  if (document.hidden) return;
  if (isCableDown()) scheduleReturnCheck();
};

useEventListener('online', updateOnlineStatus);
useEventListener('offline', updateOnlineStatus);
useEventListener('focus', handleWindowFocus);
useEventListener(document, 'visibilitychange', handleVisibilityChange);
useEmitter(BUS_EVENTS.WEBSOCKET_DISCONNECT, updateWebsocketStatus);
useEmitter(
  BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED,
  handleReconnectionCompleted
);
useEmitter(BUS_EVENTS.WEBSOCKET_RECONNECT, handleReconnecting);

onBeforeUnmount(() => {
  clearReturnCheck();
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
