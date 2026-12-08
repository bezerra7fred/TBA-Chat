<script setup>
import { computed } from 'vue';
import { useMessageContext } from '../../provider.js';

import MessageFormatter from 'shared/helpers/MessageFormatter.js';
import { MESSAGE_VARIANTS } from '../../constants';

const props = defineProps({
  content: {
    type: String,
    required: true,
  },
  mentionNames: {
    type: Array,
    default: () => [],
  },
});

const { variant } = useMessageContext();

const escapeHtml = value =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// The formatter already escaped the text, so each "@Name" is matched on its
// escaped form and wrapped in a span without touching any other markup.
const highlightMentions = (html, names) =>
  names.reduce((result, name) => {
    const token = escapeHtml(`@${name}`);
    return result
      .split(token)
      .join(`<span class="mention-highlight">${token}</span>`);
  }, html);

const formattedContent = computed(() => {
  if (variant.value === MESSAGE_VARIANTS.ACTIVITY) {
    return props.content;
  }

  const html = new MessageFormatter(props.content).formattedMessage;
  if (!props.mentionNames.length) return html;

  return highlightMentions(html, props.mentionNames);
});
</script>

<template>
  <span v-dompurify-html="formattedContent" class="prose prose-bubble" />
</template>

<style scoped>
:deep(.mention-highlight) {
  @apply font-medium rounded-sm px-0.5 bg-n-blue-3/50 text-n-blue-11 dark:bg-n-blue-3/30 dark:text-n-blue-3;
}
</style>
