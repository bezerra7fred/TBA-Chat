<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import Button from 'dashboard/components-next/button/Button.vue';

const props = defineProps({
  messages: { type: Array, default: () => [] },
  activeId: { type: String, default: null },
  isLoading: { type: Boolean, default: false },
  hasMore: { type: Boolean, default: false },
  isOutgoingFolder: { type: Boolean, default: false },
});

const emit = defineEmits(['open', 'loadMore']);
const { t, locale } = useI18n();

const dateFormatter = computed(
  () =>
    new Intl.DateTimeFormat(locale.value.replace('_', '-'), {
      dateStyle: 'short',
      timeStyle: 'short',
    })
);

const formatDate = value => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? dateFormatter.value.format(date)
    : '';
};

const correspondent = message => {
  const name = message.from?.name || message.from?.address;
  if (!name) return t('EMAIL.LIST.NO_SENDER');
  return props.isOutgoingFolder ? t('EMAIL.LIST.TO', { name }) : name;
};
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <p
      v-if="!isLoading && messages.length === 0"
      class="p-6 text-center text-sm text-n-slate-11"
      data-test-id="email-list-empty"
    >
      {{ $t('EMAIL.LIST.EMPTY') }}
    </p>
    <ul class="min-h-0 flex-1 divide-y divide-n-weak overflow-y-auto">
      <li v-for="message in messages" :key="message.id">
        <button
          type="button"
          class="flex w-full flex-col gap-0.5 px-4 py-3 text-start hover:bg-n-alpha-1"
          :class="{ 'bg-n-alpha-2': message.id === activeId }"
          :data-test-id="`email-item-${message.id}`"
          @click="emit('open', message.id)"
        >
          <span class="flex items-center gap-2">
            <span
              v-if="!message.is_read"
              class="size-2 flex-shrink-0 rounded-full bg-n-brand"
              :title="$t('EMAIL.LIST.UNREAD')"
            />
            <span
              class="flex-1 truncate text-sm"
              :class="
                message.is_read
                  ? 'text-n-slate-11'
                  : 'font-semibold text-n-slate-12'
              "
            >
              {{ correspondent(message) }}
            </span>
            <span
              v-if="message.has_attachments"
              class="i-lucide-paperclip size-3.5 flex-shrink-0 text-n-slate-10"
              :title="$t('EMAIL.LIST.HAS_ATTACHMENTS')"
            />
            <span class="flex-shrink-0 text-xs text-n-slate-10">
              {{ formatDate(message.received_at) }}
            </span>
          </span>
          <span
            class="truncate text-sm"
            :class="
              message.is_read
                ? 'text-n-slate-11'
                : 'font-medium text-n-slate-12'
            "
          >
            {{ message.subject || $t('EMAIL.LIST.NO_SUBJECT') }}
          </span>
          <span class="truncate text-xs text-n-slate-10">
            {{ message.preview }}
          </span>
        </button>
      </li>
    </ul>
    <div v-if="hasMore || isLoading" class="flex justify-center p-2">
      <Button
        variant="ghost"
        size="sm"
        :label="$t('EMAIL.LIST.LOAD_MORE')"
        :is-loading="isLoading"
        :disabled="isLoading"
        @click="emit('loadMore')"
      />
    </div>
  </div>
</template>
