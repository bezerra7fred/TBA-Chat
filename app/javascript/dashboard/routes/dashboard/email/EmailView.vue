<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAlert } from 'dashboard/composables';
import Button from 'dashboard/components-next/button/Button.vue';
import Dialog from 'dashboard/components-next/dialog/Dialog.vue';
import { useEmailStore, EMAIL_POLL_INTERVAL } from 'dashboard/stores/email';
import EmailConnectPanel from './components/EmailConnectPanel.vue';
import EmailFolderNav, { FOLDER_LABELS } from './components/EmailFolderNav.vue';
import EmailMessageList from './components/EmailMessageList.vue';
import EmailReader from './components/EmailReader.vue';
import EmailComposer from './components/EmailComposer.vue';

const store = useEmailStore();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const isConnecting = ref(false);
const isDisconnecting = ref(false);
const disconnectDialog = ref(null);
const isSyncing = ref(false);
const composeMode = ref(null);
const searchInput = ref('');
let refreshTimer = null;

const OUTGOING = ['sentitems', 'drafts'];
const isOutgoingFolder = computed(() => OUTGOING.includes(store.activeFolder));
const showMailbox = computed(() => store.isConnected && !store.isExpired);
const showDetail = computed(() =>
  Boolean(composeMode.value || store.activeMessage)
);

const ERROR_KEYS = {
  connection_expired: 'EMAIL.ERRORS.EXPIRED',
  throttled: 'EMAIL.ERRORS.THROTTLED',
  graph_error: 'EMAIL.ERRORS.GRAPH',
};

const alertError = error => {
  const code = error?.response?.data?.error;
  if (code === 'connection_expired') store.connection.status = 'expired';
  useAlert(t(ERROR_KEYS[code] || 'EMAIL.ERRORS.GENERIC'));
};

const loadMailbox = async () => {
  try {
    await Promise.all([store.fetchFolders(), store.fetchMessages()]);
  } catch (error) {
    alertError(error);
  }
};

const handleOAuthResult = () => {
  const result = route.query.outlook;
  if (!result) return;
  const keys = {
    connected: 'EMAIL.CONNECT.CONNECTED',
    denied: 'EMAIL.CONNECT.DENIED',
    failed: 'EMAIL.CONNECT.FAILED',
  };
  if (keys[result]) useAlert(t(keys[result]));
  const query = { ...route.query };
  delete query.outlook;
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
    composeMode.value = null;
    disconnectDialog.value?.close();
  } catch (error) {
    alertError(error);
  } finally {
    isDisconnecting.value = false;
  }
};

const selectFolder = async folder => {
  store.setFolder(folder);
  searchInput.value = '';
  composeMode.value = null;
  try {
    await store.fetchMessages();
  } catch (error) {
    alertError(error);
  }
};

const runSearch = async () => {
  composeMode.value = null;
  try {
    await store.search(searchInput.value);
  } catch (error) {
    alertError(error);
  }
};

const loadMore = async () => {
  try {
    await store.fetchMessages({ append: true });
  } catch (error) {
    alertError(error);
  }
};

const openMessage = async messageId => {
  composeMode.value = null;
  try {
    await store.openMessage(messageId);
  } catch (error) {
    alertError(error);
  }
};

const markUnread = async () => {
  try {
    await store.setRead(store.activeMessage.id, false);
    store.closeMessage();
  } catch (error) {
    alertError(error);
  }
};

const syncNow = async () => {
  isSyncing.value = true;
  try {
    const accepted = await store.requestSync();
    useAlert(t(accepted ? 'EMAIL.SYNC.STARTED' : 'EMAIL.ERRORS.THROTTLED'));
  } catch (error) {
    alertError(error);
  } finally {
    isSyncing.value = false;
  }
};

const onSent = () => {
  composeMode.value = null;
  setTimeout(() => store.refresh().catch(() => {}), 6000);
};

// The open tab re-reads the cached list; the server keeps the cache in sync.
const startRefresh = () => {
  refreshTimer = setInterval(() => {
    if (document.hidden || !showMailbox.value) return;
    store.refresh().catch(() => {});
  }, EMAIL_POLL_INTERVAL);
};

onMounted(async () => {
  handleOAuthResult();
  try {
    await store.fetchConnection();
  } catch (error) {
    alertError(error);
    return;
  }
  if (showMailbox.value) {
    await loadMailbox();
    store.startBadgePolling();
  }
  startRefresh();
});

onBeforeUnmount(() => clearInterval(refreshTimer));
</script>

<template>
  <section class="flex h-full w-full min-w-0 flex-col bg-n-background">
    <header class="flex items-center gap-3 border-b border-n-weak px-4 py-3">
      <span class="i-lucide-mail size-5 text-n-slate-11" />
      <h1 class="flex-1 truncate text-base font-medium text-n-slate-12">
        {{ $t('EMAIL.TITLE') }}
        <span
          v-if="store.connection.email"
          class="ms-2 text-sm font-normal text-n-slate-11"
        >
          {{ store.connection.email }}
        </span>
      </h1>
      <template v-if="showMailbox">
        <Button
          size="sm"
          icon="i-lucide-pen-square"
          :label="$t('EMAIL.NEW_MESSAGE')"
          data-test-id="email-new"
          @click="composeMode = 'new'"
        />
        <Button
          size="sm"
          variant="ghost"
          icon="i-lucide-refresh-cw"
          :title="$t('EMAIL.SYNC.BUTTON')"
          :is-loading="isSyncing"
          @click="syncNow"
        />
        <Button
          size="sm"
          variant="ghost"
          color="ruby"
          icon="i-lucide-unplug"
          :title="$t('EMAIL.CONNECT.DISCONNECT')"
          @click="disconnectDialog?.open()"
        />
      </template>
    </header>

    <EmailConnectPanel
      v-if="store.isConnectionLoaded && !showMailbox"
      :is-configured="store.isConfigured"
      :is-expired="store.isExpired"
      :is-connecting="isConnecting"
      @connect="connect"
    />

    <div v-else-if="showMailbox" class="flex min-h-0 flex-1">
      <aside class="hidden w-52 flex-shrink-0 border-e border-n-weak md:block">
        <EmailFolderNav
          :folders="store.folders"
          :active-folder="store.activeFolder"
          @select="selectFolder"
        />
      </aside>

      <div
        class="flex min-h-0 w-full flex-col border-e border-n-weak md:w-96 md:flex-shrink-0"
        :class="{ 'hidden md:flex': showDetail }"
      >
        <form
          class="flex gap-2 border-b border-n-weak p-2"
          role="search"
          @submit.prevent="runSearch"
        >
          <select
            class="rounded-lg border border-n-weak bg-n-solid-1 px-2 text-sm text-n-slate-12 md:hidden"
            :value="store.activeFolder"
            :aria-label="$t('EMAIL.FOLDERS.TITLE')"
            @change="selectFolder($event.target.value)"
          >
            <option
              v-for="folder in store.folders"
              :key="folder.key"
              :value="folder.key"
            >
              {{ $t(FOLDER_LABELS[folder.key]) }}
            </option>
          </select>
          <input
            v-model="searchInput"
            type="search"
            maxlength="200"
            class="min-w-0 flex-1 rounded-lg border border-n-weak bg-n-solid-1 px-3 py-1.5 text-sm text-n-slate-12 outline-none focus:border-n-brand"
            :placeholder="$t('EMAIL.SEARCH.PLACEHOLDER')"
            :aria-label="$t('EMAIL.SEARCH.PLACEHOLDER')"
            data-test-id="email-search"
          />
        </form>
        <EmailMessageList
          :messages="store.messages"
          :active-id="store.activeMessage?.id || null"
          :is-loading="store.isLoadingList"
          :has-more="store.hasMore"
          :is-outgoing-folder="isOutgoingFolder"
          @open="openMessage"
          @load-more="loadMore"
        />
      </div>

      <div
        class="min-w-0 flex-1 flex-col"
        :class="showDetail ? 'flex' : 'hidden md:flex'"
      >
        <EmailComposer
          v-if="composeMode"
          :key="composeMode"
          :mode="composeMode"
          :message="store.activeMessage"
          @sent="onSent"
          @cancel="composeMode = null"
        />
        <EmailReader
          v-else-if="store.activeMessage"
          :message="store.activeMessage"
          @compose="mode => (composeMode = mode)"
          @mark-unread="markUnread"
          @close="store.closeMessage()"
        />
        <p v-else class="m-auto p-6 text-sm text-n-slate-11">
          {{
            store.isLoadingMessage
              ? $t('EMAIL.READER.LOADING')
              : $t('EMAIL.READER.EMPTY')
          }}
        </p>
      </div>
    </div>
    <Dialog
      ref="disconnectDialog"
      type="alert"
      :title="$t('EMAIL.CONNECT.DISCONNECT')"
      :description="$t('EMAIL.CONNECT.DISCONNECT_CONFIRM')"
      :confirm-button-label="$t('EMAIL.CONNECT.DISCONNECT')"
      :is-loading="isDisconnecting"
      @confirm="disconnect"
    />
  </section>
</template>
