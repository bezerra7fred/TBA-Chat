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
  // [{ id, name, type: 'user' | 'contact' }]
  mentionTargets: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits(['mentionClick']);

const { variant } = useMessageContext();

const escapeHtml = value =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// The formatter already escaped the text, so each "@Name" is matched on its
// escaped form and wrapped in a span without touching any other markup. The
// name is escaped too, never injected as raw HTML.
// A contact mention is only clickable when it has a contact id; an unsaved
// participant is mentioned by phone and stays a plain highlight.
const mentionAttributes = target => {
  if (target.type === 'contact') {
    return target.id
      ? ` data-mention-type="contact" data-mention-id="${escapeHtml(target.id)}"`
      : '';
  }
  return ' data-mention-type="user"';
};

const highlightMentions = (html, targets) =>
  targets.reduce((result, target) => {
    if (!target?.name) return result;

    const token = escapeHtml(`@${target.name}`);
    const attributes = mentionAttributes(target);
    const span = `<span class="mention-highlight"${attributes}>${token}</span>`;

    return result.split(token).join(span);
  }, html);

const formattedContent = computed(() => {
  if (variant.value === MESSAGE_VARIANTS.ACTIVITY) {
    return props.content;
  }

  const html = new MessageFormatter(props.content).formattedMessage;
  if (!props.mentionTargets.length) return html;

  return highlightMentions(html, props.mentionTargets);
});

const onContentClick = event => {
  const target = event.target?.closest?.(
    '[data-mention-type="contact"][data-mention-id]'
  );
  if (!target) return;

  const contactId = target.getAttribute('data-mention-id');
  // An unsaved group participant has no contact id: the highlight stays a
  // plain label and clicking it does nothing.
  if (!contactId) return;

  emit('mentionClick', contactId);
};
</script>

<template>
  <span
    v-dompurify-html="formattedContent"
    class="prose prose-bubble"
    @click="onContentClick"
  />
</template>

<style scoped>
:deep(.mention-highlight) {
  /* Radix blue 3/12 in light and dark: the pair measures 11.3:1 and 11.4:1,
     so the mention stays blue and readable on every bubble background. */
  @apply font-medium rounded-sm px-0.5 bg-n-blue-3 text-n-blue-12 dark:bg-n-blue-4 dark:text-n-blue-12;
}

:deep(.mention-highlight[data-mention-type='contact']) {
  @apply cursor-pointer hover:underline;
}
</style>
