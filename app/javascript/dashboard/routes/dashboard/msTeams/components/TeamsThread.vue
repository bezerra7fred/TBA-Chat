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
import { useAlert } from 'dashboard/composables';
import Button from 'dashboard/components-next/button/Button.vue';
import MsTeamsAPI from 'dashboard/api/msTeams';
import { useMsTeamsStore, TEAMS_MAX_LENGTH } from 'dashboard/stores/msTeams';
import { sanitizeTeamsHtml, loadTeamsImages, safeLink } from '../teamsHtml';

const emit = defineEmits(['back']);
const NEAR_BOTTOM_DISTANCE = 120;

const store = useMsTeamsStore();
const { t, locale } = useI18n();
const listRef = ref(null);
const draft = ref('');
const busyRef = ref(null);
const isNearBottom = ref(true);
const hasNewMessages = ref(false);
const newMessagesCount = ref(0);
const stickToBottom = ref(true);
let lastSeenMessageId = null;
let lastSeenAt = null;
let objectUrls = [];

const chat = computed(() => store.activeChat);
const tooLong = computed(() => draft.value.length > TEAMS_MAX_LENGTH);
const composerError = computed(() => {
  if (tooLong.value)
    return t('MS_TEAMS.COMPOSER.TOO_LONG', { max: TEAMS_MAX_LENGTH });
  if (store.hasOpenSend && !store.isSending)
    return t('MS_TEAMS.COMPOSER.LOCKED');
  return '';
});
const sendDisabled = computed(
  () => !store.canSend || !draft.value.trim() || tooLong.value
);
const rendered = computed(() =>
  store.messages.map(message => ({
    ...message,
    safeHtml:
      message.type === 'message' ? sanitizeTeamsHtml(message.body_html) : '',
    links: (message.attachments || [])
      .map(attachment => ({ ...attachment, url: safeLink(attachment.url) }))
      .filter(attachment => attachment.url),
  }))
);

const releaseObjectUrls = () => {
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls = [];
};

// Images load through the proxy after the messages render, so their height
// arrives later; wait for them before pinning the thread to its newest message.
const waitForImages = root =>
  Promise.all(
    [...root.querySelectorAll('img')]
      .filter(image => !image.complete)
      .map(
        image =>
          new Promise(resolve => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
            if (image.complete) resolve();
          })
      )
  );

const markSeen = () => {
  const last = store.messages.at(-1);
  lastSeenMessageId = last?.id ?? null;
  lastSeenAt = last?.created_at ?? null;
  hasNewMessages.value = false;
  newMessagesCount.value = 0;
};

const countNewMessages = () => {
  const index = store.messages.findIndex(
    message => message.id === lastSeenMessageId
  );
  if (index >= 0) return store.messages.length - index - 1;
  const seen = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
  if (Number.isNaN(seen)) return store.messages.length;
  return store.messages.filter(message => Date.parse(message.created_at) > seen)
    .length;
};

const scrollToLatest = () => {
  stickToBottom.value = true;
  if (listRef.value) listRef.value.scrollTop = listRef.value.scrollHeight;
  isNearBottom.value = true;
  markSeen();
};

const goToLatest = async () => {
  scrollToLatest();
  await nextTick();
  // The button is removed once messages are seen; keep the keyboard user on
  // the message list instead of dropping focus to the page.
  listRef.value?.focus();
};

const onScroll = () => {
  const list = listRef.value;
  if (!list) return;
  isNearBottom.value =
    list.scrollHeight - list.scrollTop - list.clientHeight <=
    NEAR_BOTTOM_DISTANCE;
  stickToBottom.value = isNearBottom.value;
  if (isNearBottom.value) markSeen();
};

const loadImages = async ({ pin = false } = {}) => {
  await nextTick();
  if (!listRef.value) return;
  const root = listRef.value;
  const urls = await loadTeamsImages(root, async token => {
    const { data } = await MsTeamsAPI.getHostedContent(token);
    return data;
  });
  objectUrls.push(...urls);
  await nextTick();
  if (!listRef.value) return;
  if (pin && stickToBottom.value) scrollToLatest();
  await waitForImages(listRef.value);
  if (pin && listRef.value && stickToBottom.value) scrollToLatest();
};

watch(
  [
    () => store.activeChatId,
    () => store.messages.at(-1)?.id,
    () => store.outgoing.at(-1)?.client_ref,
  ],
  ([chatId, lastMessageId], [previousChatId]) => {
    if (chatId !== previousChatId || isNearBottom.value) {
      scrollToLatest();
    } else if (lastMessageId && lastMessageId !== lastSeenMessageId) {
      newMessagesCount.value = countNewMessages();
      hasNewMessages.value = newMessagesCount.value > 0;
    }
  },
  { flush: 'post' }
);
watch(() => store.activeChatId, releaseObjectUrls);
// Re-pin after images load only when the newest message changed; prepending
// history or repeating the same page must not move a reader who scrolled up.
watch(
  () => store.messages,
  (messages, previous) =>
    loadImages({
      pin: messages.at(-1)?.id !== previous?.at(-1)?.id,
    })
);
onMounted(() => {
  loadImages({ pin: true });
  scrollToLatest();
});
onBeforeUnmount(releaseObjectUrls);

const formatTime = value => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale.value.replace('_', '-'), {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
};

const outgoingText = item => {
  if (item.status === 'pending') return t('MS_TEAMS.OUTGOING.PENDING');
  if (item.status === 'uncertain') return t('MS_TEAMS.OUTGOING.UNCERTAIN');
  if (item.error_code === 'throttled') return t('MS_TEAMS.OUTGOING.THROTTLED');
  if (item.error_code === 'permission')
    return t('MS_TEAMS.OUTGOING.PERMISSION');
  return t('MS_TEAMS.OUTGOING.FAILED');
};

const send = async () => {
  if (sendDisabled.value) return;
  scrollToLatest();
  const text = draft.value;
  draft.value = '';
  const status = await store.sendMessage(text);
  if (status === 'blocked') draft.value = text;
  if (status === 'connection_expired') useAlert(t('MS_TEAMS.ERRORS.EXPIRED'));
};

const onKeydown = event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  send();
};

const verify = async item => {
  busyRef.value = item.client_ref;
  try {
    await store.verifyOutgoing();
    const still = store.outgoing.some(
      entry =>
        entry.client_ref === item.client_ref && entry.status === 'uncertain'
    );
    if (still) useAlert(t('MS_TEAMS.OUTGOING.STILL_UNCERTAIN'));
  } finally {
    busyRef.value = null;
  }
};

// Dismissing gives the text back to the composer; sending it again is the
// user's decision, warned that it may duplicate an uncertain message.
const dismiss = async item => {
  busyRef.value = item.client_ref;
  try {
    const text = await store.dismissOutgoing(item.client_ref);
    if (text && !draft.value) draft.value = text;
  } catch {
    useAlert(t('MS_TEAMS.ERRORS.GENERIC'));
  } finally {
    busyRef.value = null;
  }
};
</script>

<template>
  <article class="flex min-h-0 flex-1 flex-col" data-test-id="teams-thread">
    <header class="flex items-center gap-2 border-b border-n-weak px-4 py-3">
      <Button
        class="md:hidden"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        :title="t('MS_TEAMS.THREAD.BACK')"
        @click="emit('back')"
      />
      <h2 class="min-w-0 flex-1 truncate text-base font-medium text-n-slate-12">
        {{ chat?.title || t('MS_TEAMS.LIST.UNTITLED') }}
      </h2>
    </header>

    <div
      v-if="store.threadNotice"
      role="status"
      class="flex items-center gap-2 border-b border-n-weak bg-n-amber-2 px-4 py-2 text-sm text-n-amber-11"
      data-test-id="teams-thread-notice"
    >
      <span class="i-lucide-triangle-alert size-4 flex-shrink-0" />
      <span class="flex-1">{{
        t(`MS_TEAMS.NOTICES.${store.threadNotice}`)
      }}</span>
      <Button
        size="sm"
        variant="link"
        :label="t('MS_TEAMS.NOTICES.RETRY')"
        :is-loading="store.isLoadingThread"
        @click="store.loadThread()"
      />
    </div>

    <div class="relative flex min-h-0 flex-1 flex-col">
      <div
        ref="listRef"
        tabindex="-1"
        class="min-h-0 flex-1 overflow-auto p-4"
        data-test-id="teams-messages"
        @scroll.passive="onScroll"
      >
        <div v-if="store.nextPageToken" class="mb-4 flex justify-center">
          <Button
            size="sm"
            variant="outline"
            :label="t('MS_TEAMS.THREAD.LOAD_OLDER')"
            :is-loading="store.isLoadingOlder"
            @click="store.loadThread({ older: true })"
          />
        </div>
        <p
          v-if="store.isLoadingThread && !rendered.length"
          class="text-center text-sm text-n-slate-11"
        >
          {{ t('MS_TEAMS.THREAD.LOADING') }}
        </p>
        <p
          v-else-if="!rendered.length && !store.threadNotice"
          class="text-center text-sm text-n-slate-11"
        >
          {{ t('MS_TEAMS.THREAD.NO_MESSAGES') }}
        </p>
        <ol class="flex flex-col gap-3">
          <li
            v-for="message in rendered"
            :key="message.id"
            class="flex flex-col gap-1"
            :class="message.from_me ? 'items-end' : 'items-start'"
            :data-test-id="`teams-message-${message.id}`"
          >
            <span class="text-xs text-n-slate-11">
              <template v-if="!message.from_me && message.from?.name">
                {{ message.from.name }} ·
              </template>
              {{ formatTime(message.created_at) }}
              <template v-if="message.edited_at">
                · {{ t('MS_TEAMS.THREAD.EDITED') }}
              </template>
            </span>
            <p
              v-if="message.type === 'deleted'"
              class="text-sm italic text-n-slate-11"
            >
              {{ t('MS_TEAMS.THREAD.DELETED') }}
            </p>
            <p
              v-else-if="message.type === 'system'"
              class="text-xs text-n-slate-11"
            >
              {{ t('MS_TEAMS.THREAD.SYSTEM') }}
            </p>
            <div
              v-else
              class="max-w-[85%] rounded-xl px-3 py-2"
              :class="message.from_me ? 'bg-n-brand/10' : 'bg-n-alpha-2'"
            >
              <!-- eslint-disable vue/no-v-html -->
              <div
                class="isolate max-w-full overflow-x-auto break-words text-sm text-n-slate-12 [contain:content] [&_a]:text-n-blue-11 [&_a]:underline [&_img]:inline-block [&_img]:h-auto [&_img]:max-w-full"
                data-test-id="teams-message-body"
                v-html="message.safeHtml"
              />
              <!-- eslint-enable vue/no-v-html -->
              <ul v-if="message.links.length" class="mt-2 flex flex-col gap-1">
                <li v-for="link in message.links" :key="link.url">
                  <a
                    :href="link.url"
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    class="inline-flex items-center gap-1 text-sm text-n-blue-11 underline"
                  >
                    <span class="i-lucide-paperclip size-4" />
                    {{ link.name || t('MS_TEAMS.THREAD.ATTACHMENT') }}
                  </a>
                </li>
              </ul>
              <p
                v-if="message.unsupported > 0"
                class="mt-1 text-xs text-n-slate-11"
              >
                {{
                  t('MS_TEAMS.THREAD.UNSUPPORTED', {
                    count: message.unsupported,
                  })
                }}
              </p>
            </div>
          </li>
        </ol>

        <ul v-if="store.outgoing.length" class="mt-4 flex flex-col gap-2">
          <li
            v-for="item in store.outgoing"
            :key="item.client_ref"
            class="ms-auto flex max-w-[85%] flex-col gap-2 rounded-xl border px-3 py-2 text-sm"
            :class="
              item.status === 'pending'
                ? 'border-n-weak text-n-slate-11'
                : 'border-n-amber-6 bg-n-amber-2 text-n-amber-11'
            "
            :data-test-id="`teams-outgoing-${item.status}`"
          >
            <p
              v-if="item.text"
              class="whitespace-pre-wrap break-words text-n-slate-12"
            >
              {{ item.text }}
            </p>
            <p class="flex items-center gap-2">
              <span
                v-if="item.status === 'pending'"
                class="i-lucide-loader-circle size-4 animate-spin"
              />
              {{ outgoingText(item) }}
            </p>
            <p v-if="item.status === 'uncertain'" class="text-xs">
              {{ t('MS_TEAMS.OUTGOING.UNCERTAIN_HELP') }}
            </p>
            <div v-if="item.status !== 'pending'" class="flex gap-2">
              <Button
                v-if="item.status === 'uncertain'"
                size="xs"
                variant="outline"
                :label="t('MS_TEAMS.OUTGOING.VERIFY')"
                :is-loading="
                  busyRef === item.client_ref && store.isLoadingThread
                "
                data-test-id="teams-outgoing-verify"
                @click="verify(item)"
              />
              <Button
                size="xs"
                variant="ghost"
                :label="t('MS_TEAMS.OUTGOING.DISMISS')"
                :disabled="busyRef === item.client_ref"
                data-test-id="teams-outgoing-dismiss"
                @click="dismiss(item)"
              />
            </div>
          </li>
        </ul>
      </div>

      <div
        v-if="hasNewMessages"
        role="status"
        class="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center"
      >
        <Button
          size="sm"
          variant="ghost"
          icon="i-lucide-arrow-down"
          :label="
            t('MS_TEAMS.THREAD.NEW_MESSAGES_COUNT', {
              count: newMessagesCount,
            })
          "
          class="pointer-events-auto min-h-11 border border-n-weak bg-n-solid-2 shadow-md"
          data-test-id="teams-new-messages"
          @click="goToLatest"
        />
      </div>
    </div>

    <form
      class="flex flex-col gap-1 border-t border-n-weak p-3"
      @submit.prevent="send"
    >
      <div class="flex items-end gap-2">
        <textarea
          v-model="draft"
          rows="2"
          class="min-h-[2.5rem] min-w-0 flex-1 resize-none rounded-lg border border-n-border-field bg-n-solid-1 px-3 py-2 text-sm text-n-slate-12 outline-none focus:border-n-brand focus-visible:ring-2 focus-visible:ring-n-brand"
          :placeholder="t('MS_TEAMS.COMPOSER.PLACEHOLDER')"
          :aria-label="t('MS_TEAMS.COMPOSER.PLACEHOLDER')"
          aria-describedby="teams-composer-hint"
          :aria-invalid="tooLong"
          data-test-id="teams-composer"
          @keydown="onKeydown"
        />
        <Button
          type="submit"
          icon="i-lucide-send-horizontal"
          :label="t('MS_TEAMS.COMPOSER.SEND')"
          :disabled="sendDisabled"
          :is-loading="store.isSending"
          data-test-id="teams-send"
        />
      </div>
      <p
        id="teams-composer-hint"
        class="text-xs"
        :class="composerError ? 'text-n-ruby-11' : 'text-n-slate-11'"
        aria-live="polite"
        aria-atomic="true"
      >
        {{ composerError || t('MS_TEAMS.COMPOSER.HINT') }}
      </p>
    </form>
  </article>
</template>
