<script setup>
import { toRef, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import Icon from 'dashboard/components-next/icon/Icon.vue';
import Input from 'dashboard/components-next/input/Input.vue';
import Spinner from 'dashboard/components-next/spinner/Spinner.vue';
import {
  MOVIDESK_TICKET_MAX_LENGTH,
  useMovideskTicket,
} from 'dashboard/composables/useMovideskTicket';

const props = defineProps({
  conversationId: { type: [Number, String], required: true },
  ticketNumber: { type: String, default: null },
});

const { t } = useI18n();
const fieldId = useId();
const errorId = `${fieldId}-error`;

const { draft, isSaving, error, ticketUrl, save, reset } = useMovideskTicket({
  conversationId: toRef(props, 'conversationId'),
  ticketNumber: toRef(props, 'ticketNumber'),
});
</script>

<template>
  <div class="px-4 py-3 border-b border-n-weak">
    <div class="flex items-end gap-2">
      <Input
        :id="fieldId"
        v-model="draft"
        size="sm"
        class="flex-1"
        data-movidesk-ticket-input
        :label="t('CONVERSATION.MOVIDESK_TICKET.LABEL')"
        :placeholder="t('CONVERSATION.MOVIDESK_TICKET.EMPTY')"
        :maxlength="MOVIDESK_TICKET_MAX_LENGTH"
        :readonly="isSaving"
        :aria-busy="isSaving"
        :aria-invalid="Boolean(error)"
        :aria-describedby="error ? errorId : undefined"
        :message-type="error ? 'error' : 'info'"
        @blur="save"
        @enter="save"
        @keydown.esc.prevent.stop="reset"
      />
      <Spinner v-if="isSaving" class="mb-2 size-4" aria-hidden="true" />
    </div>
    <a
      v-if="ticketUrl"
      :href="ticketUrl"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center gap-1 mt-1 text-xs text-n-slate-11 hover:text-n-slate-12 hover:underline"
    >
      <Icon icon="i-lucide-external-link" class="size-3" />
      {{ t('CONVERSATION.MOVIDESK_TICKET.OPEN') }}
    </a>
    <span class="sr-only" role="status">
      {{ isSaving ? t('CONVERSATION.MOVIDESK_TICKET.SAVING') : '' }}
    </span>
    <p
      v-if="error"
      :id="errorId"
      role="alert"
      class="mt-1 mb-0 text-xs text-n-ruby-11"
    >
      {{ error }}
    </p>
  </div>
</template>
