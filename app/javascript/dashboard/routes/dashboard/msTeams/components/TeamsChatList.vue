<script setup>
import { useI18n } from 'vue-i18n';

defineProps({
  chats: { type: Array, default: () => [] },
  activeId: { type: Number, default: null },
  isLoading: { type: Boolean, default: false },
});

const emit = defineEmits(['open']);
const { t, locale } = useI18n();

const formatTime = value => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(
    locale.value.replace('_', '-'),
    sameDay ? { timeStyle: 'short' } : { dateStyle: 'short' }
  ).format(date);
};

const preview = chat => {
  const text = chat.last_message_preview || '';
  return chat.last_message_from_me && text
    ? t('MS_TEAMS.LIST.YOU', { text })
    : text;
};
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto" data-test-id="teams-chat-list">
    <p
      v-if="isLoading"
      role="status"
      class="p-6 text-center text-sm text-n-slate-11"
      data-test-id="teams-chats-loading"
    >
      {{ t('MS_TEAMS.LIST.LOADING') }}
    </p>
    <p
      v-if="!chats.length && !isLoading"
      class="p-6 text-center text-sm text-n-slate-11"
    >
      {{ t('MS_TEAMS.LIST.EMPTY') }}
    </p>
    <ul v-if="chats.length">
      <li v-for="chat in chats" :key="chat.id">
        <button
          type="button"
          class="flex w-full flex-col gap-1 border-b border-n-weak px-4 py-3 text-start hover:bg-n-alpha-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand"
          :class="{ 'bg-n-alpha-2': chat.id === activeId }"
          :aria-current="chat.id === activeId ? 'true' : undefined"
          :data-test-id="`teams-chat-${chat.id}`"
          @click="emit('open', chat.id)"
        >
          <span class="flex items-center gap-2">
            <span
              v-if="chat.unread"
              class="size-2 flex-shrink-0 rounded-full bg-n-brand"
              :title="t('MS_TEAMS.LIST.UNREAD')"
              data-test-id="teams-chat-unread"
            />
            <span
              class="min-w-0 flex-1 truncate text-sm text-n-slate-12"
              :class="{ 'font-semibold': chat.unread }"
            >
              {{ chat.title || t('MS_TEAMS.LIST.UNTITLED') }}
            </span>
            <span
              v-if="chat.chat_type === 'group'"
              class="rounded bg-n-alpha-2 px-1.5 text-xs text-n-slate-11"
            >
              {{ t('MS_TEAMS.LIST.GROUP') }}
            </span>
            <span class="flex-shrink-0 text-xs text-n-slate-10">
              {{ formatTime(chat.last_message_at) }}
            </span>
          </span>
          <span class="truncate text-xs text-n-slate-11">
            {{ preview(chat) }}
          </span>
        </button>
      </li>
    </ul>
  </div>
</template>
