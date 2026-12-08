<script setup>
import { ref, watch, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStore } from 'dashboard/composables/store';
import ConversationApi from 'dashboard/api/conversations';
import Input from 'dashboard/components-next/input/Input.vue';
import Spinner from 'dashboard/components-next/spinner/Spinner.vue';

const props = defineProps({
  conversationId: { type: [Number, String], required: true },
  ticketNumber: { type: String, default: null },
});

const MAX_LENGTH = 32;
const { t } = useI18n();
const store = useStore();
const fieldId = useId();
const errorId = `${fieldId}-error`;
const draft = ref(props.ticketNumber || '');
const isSaving = ref(false);
const error = ref('');

const reset = () => {
  draft.value = props.ticketNumber || '';
  error.value = '';
};

watch([() => props.conversationId, () => props.ticketNumber], reset);

const save = async () => {
  if (isSaving.value) return;
  error.value = '';
  if (draft.value.length > MAX_LENGTH || /\s/u.test(draft.value)) {
    error.value = t('CONVERSATION.MOVIDESK_TICKET.INVALID');
    return;
  }

  const ticketNumber = draft.value || null;
  if (ticketNumber === props.ticketNumber) return;

  const conversationId = props.conversationId;
  isSaving.value = true;
  try {
    const { data } = await ConversationApi.update(conversationId, {
      movidesk_ticket_number: ticketNumber,
    });
    store.dispatch('updateConversation', data);
    if (props.conversationId === conversationId) {
      draft.value = data.movidesk_ticket_number || '';
    }
  } catch {
    if (props.conversationId === conversationId) {
      error.value = t('CONVERSATION.MOVIDESK_TICKET.SAVE_ERROR');
    }
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <div class="px-4 py-3 border-b border-n-weak">
    <div class="flex items-end gap-2">
      <Input
        :id="fieldId"
        v-model="draft"
        size="sm"
        class="flex-1"
        :label="t('CONVERSATION.MOVIDESK_TICKET.LABEL')"
        :placeholder="t('CONVERSATION.MOVIDESK_TICKET.EMPTY')"
        :maxlength="MAX_LENGTH"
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
