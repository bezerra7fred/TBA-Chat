<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAlert } from 'dashboard/composables';
import Button from 'dashboard/components-next/button/Button.vue';
import Dialog from 'dashboard/components-next/dialog/Dialog.vue';
import { useMsTeamsStore, TEAMS_POLL_INTERVAL } from 'dashboard/stores/msTeams';
import TeamsConnectPanel from './components/TeamsConnectPanel.vue';
import TeamsChatList from './components/TeamsChatList.vue';
import TeamsThread from './components/TeamsThread.vue';

const store = useMsTeamsStore();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const isConnecting = ref(false);
const isDisconnecting = ref(false);
const isSyncing = ref(false);
const isLoadingConnection = ref(true);
const hasConnectionError = ref(false);
const disconnectDialog = ref(null);
let refreshTimer = null;
// Set on unmount: answers that arrive later must not start a timer nobody clears.
let isUnmounted = false;

const showChats = computed(() => store.isConnected && !store.isExpired);

const ERROR_KEYS = {
  connection_expired: 'MS_TEAMS.ERRORS.EXPIRED',
  throttled: 'MS_TEAMS.ERRORS.THROTTLED',
  graph_error: 'MS_TEAMS.ERRORS.GRAPH',
};

// Errors are notices: nothing here signs the user out of TBA-Chat.
const alertError = error => {
  const code = error?.response?.data?.error;
  if (code === 'connection_expired') store.expire();
  useAlert(t(ERROR_KEYS[code] || 'MS_TEAMS.ERRORS.GENERIC'));
};

const handleOAuthResult = () => {
  const result = route.query.teams;
  if (!result) return;
  const keys = {
    connected: 'MS_TEAMS.CONNECT.CONNECTED',
    denied: 'MS_TEAMS.CONNECT.DENIED',
    failed: 'MS_TEAMS.CONNECT.FAILED',
  };
  if (keys[result]) useAlert(t(keys[result]));
  const query = { ...route.query };
  delete query.teams;
  router.replace({ query });
};

const connect = async () => {
  isConnecting.value = true;
  try {
    await store.connect();
  } catch (error) {
    isConnecting.value = false;
    alertError(error);
  }
};

const disconnect = async () => {
  isDisconnecting.value = true;
  try {
    await store.disconnect();
    disconnectDialog.value?.close();
  } catch (error) {
    alertError(error);
  } finally {
    isDisconnecting.value = false;
  }
};

const syncNow = async () => {
  isSyncing.value = true;
  try {
    const accepted = await store.requestSync();
    useAlert(
      t(accepted ? 'MS_TEAMS.SYNC.STARTED' : 'MS_TEAMS.ERRORS.THROTTLED')
    );
  } catch (error) {
    alertError(error);
  } finally {
    isSyncing.value = false;
  }
};

const openChat = chatId => store.openChat(chatId);

// Exit for the "not available" state, where retrying the same read is useless.
const goHome = () => {
  const accountId = route.params?.accountId;
  router.push(
    accountId ? { name: 'home', params: { accountId } } : { name: 'home' }
  );
};

// The list is local data and cheap to re-read; the store reads the open
// thread from Microsoft again only when its last message changed.
const startRefresh = () => {
  if (isUnmounted || refreshTimer) return;
  refreshTimer = setInterval(() => {
    if (document.hidden || !showChats.value) return;
    store.refresh().catch(() => {});
  }, TEAMS_POLL_INTERVAL);
};

const loadConnection = async () => {
  isLoadingConnection.value = true;
  hasConnectionError.value = false;
  try {
    await store.fetchConnection();
  } catch (error) {
    if (!isUnmounted) {
      const code = error?.response?.data?.error;
      // An expired connection has its own panel with reconnect; a build
      // without the Microsoft app cannot succeed by retrying the same read.
      if (code === 'connection_expired') store.expire();
      else if (code === 'not_configured') store.markNotConfigured();
      else hasConnectionError.value = true;
    }
    return;
  } finally {
    if (!isUnmounted) isLoadingConnection.value = false;
  }
  if (isUnmounted) return;
  if (showChats.value) {
    try {
      await store.fetchChats();
    } catch (error) {
      if (!isUnmounted) alertError(error);
    }
    if (isUnmounted) return;
    store.fetchUnreadCount();
  }
  startRefresh();
};

onMounted(() => {
  handleOAuthResult();
  loadConnection();
});

onBeforeUnmount(() => {
  isUnmounted = true;
  clearInterval(refreshTimer);
  refreshTimer = null;
  store.closeChat();
});
</script>

<template>
  <section class="flex h-full w-full min-w-0 flex-col bg-n-background">
    <header class="flex items-center gap-3 border-b border-n-weak px-4 py-3">
      <span class="i-lucide-messages-square size-5 text-n-slate-11" />
      <h1 class="flex-1 truncate text-base font-medium text-n-slate-12">
        {{ t('MS_TEAMS.TITLE') }}
        <span
          v-if="store.connection.email"
          class="ms-2 text-sm font-normal text-n-slate-11"
        >
          {{ store.connection.email }}
        </span>
        <span
          v-if="showChats && store.unreadCount > 0"
          class="ms-2 rounded-full bg-n-brand px-2 py-0.5 text-xs font-medium text-white"
          :title="t('MS_TEAMS.UNREAD_BADGE', { count: store.unreadCount })"
          data-test-id="teams-unread-count"
        >
          {{ store.unreadCount }}
        </span>
      </h1>
      <template v-if="showChats">
        <Button
          size="sm"
          variant="ghost"
          icon="i-lucide-refresh-cw"
          :title="t('MS_TEAMS.SYNC.BUTTON')"
          :is-loading="isSyncing"
          @click="syncNow"
        />
        <Button
          size="sm"
          variant="ghost"
          color="ruby"
          icon="i-lucide-unplug"
          :title="t('MS_TEAMS.CONNECT.DISCONNECT')"
          data-test-id="teams-disconnect"
          @click="disconnectDialog?.open()"
        />
      </template>
    </header>

    <p
      v-if="isLoadingConnection"
      role="status"
      class="m-auto p-6 text-center text-sm text-n-slate-11"
      data-test-id="teams-connection-loading"
    >
      {{ t('MS_TEAMS.CONNECT.LOADING') }}
    </p>
    <div
      v-else-if="hasConnectionError"
      class="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center"
      data-test-id="teams-connection-error"
    >
      <p role="alert" class="text-sm text-n-ruby-11">
        {{ t('MS_TEAMS.CONNECT.LOAD_ERROR') }}
      </p>
      <Button
        :label="t('MS_TEAMS.NOTICES.RETRY')"
        icon="i-lucide-refresh-cw"
        data-test-id="teams-connection-retry"
        @click="loadConnection"
      />
    </div>
    <TeamsConnectPanel
      v-else-if="store.isConnectionLoaded && !showChats"
      :is-configured="store.isConfigured"
      :is-expired="store.isExpired"
      :is-connecting="isConnecting"
      @connect="connect"
      @back="goHome"
    />

    <div v-else-if="showChats" class="flex min-h-0 flex-1">
      <div
        class="flex min-h-0 w-full flex-col border-e border-n-weak md:w-80 md:flex-shrink-0"
        :class="{ 'hidden md:flex': store.activeChatId !== null }"
      >
        <TeamsChatList
          :chats="store.chats"
          :active-id="store.activeChatId"
          :is-loading="store.isLoadingChats"
          @open="openChat"
        />
      </div>
      <div
        class="min-w-0 flex-1 flex-col"
        :class="store.activeChatId !== null ? 'flex' : 'hidden md:flex'"
      >
        <TeamsThread
          v-if="store.activeChatId !== null"
          @back="store.closeChat()"
        />
        <p v-else class="m-auto p-6 text-sm text-n-slate-11">
          {{ t('MS_TEAMS.THREAD.EMPTY') }}
        </p>
      </div>
    </div>
    <Dialog
      ref="disconnectDialog"
      type="alert"
      :title="t('MS_TEAMS.CONNECT.DISCONNECT')"
      :description="t('MS_TEAMS.CONNECT.DISCONNECT_CONFIRM')"
      :confirm-button-label="t('MS_TEAMS.CONNECT.DISCONNECT')"
      :is-loading="isDisconnecting"
      @confirm="disconnect"
    />
  </section>
</template>
