<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import Button from 'dashboard/components-next/button/Button.vue';
import {
  quotedMessageSender,
  quotedMessageSnippet,
} from 'dashboard/helper/quotedMessagePreview';

const props = defineProps({
  message: {
    type: Object,
    required: true,
  },
});

const emit = defineEmits(['dismiss']);
const { t } = useI18n();

const senderName = computed(() => quotedMessageSender(props.message));
const snippet = computed(() => quotedMessageSnippet(props.message, t));
</script>

<template>
  <div
    class="reply-editor bg-n-slate-9/10 rounded-md py-1 ps-2 pe-1 text-xs tracking-wide mt-2 flex items-center gap-1.5"
  >
    <fluent-icon class="flex-shrink-0 icon" icon="arrow-reply" size="14" />
    <div class="flex-grow min-w-0 mt-px text-xs">
      <div class="flex items-baseline gap-1">
        <span class="font-medium truncate">
          {{ senderName || $t('CONVERSATION.REPLYBOX.REPLYING_TO') }}
        </span>
        <span v-if="senderName" class="text-n-slate-11 whitespace-nowrap">
          · {{ $t('CONVERSATION.REPLYBOX.REPLYING_TO') }}
        </span>
      </div>
      <div class="line-clamp-2 break-words text-n-slate-11">
        {{ snippet }}
      </div>
    </div>
    <Button
      v-tooltip="$t('CONVERSATION.REPLYBOX.DISMISS_REPLY')"
      ghost
      xs
      slate
      icon="i-lucide-x"
      class="flex-shrink-0"
      @click.stop="emit('dismiss')"
    />
  </div>
</template>
