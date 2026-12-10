import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStore } from 'dashboard/composables/store';
import ConversationApi from 'dashboard/api/conversations';

export const MOVIDESK_TICKET_MAX_LENGTH = 32;
const MOVIDESK_DEFAULT_BASE_URL = 'https://tbatecnologia.movidesk.com';

export const movideskBaseUrl = () => {
  const configured = window.chatwootConfig?.movideskBaseURL;
  return (configured || MOVIDESK_DEFAULT_BASE_URL).replace(/\/+$/, '');
};

export const movideskTicketUrl = ticketNumber => {
  if (!ticketNumber) return '';
  return `${movideskBaseUrl()}/Ticket/Edit/${encodeURIComponent(ticketNumber)}`;
};

export const isValidMovideskTicket = value =>
  typeof value === 'string' &&
  value.length <= MOVIDESK_TICKET_MAX_LENGTH &&
  !/\s/u.test(value);

export const useMovideskTicket = ({
  conversationId,
  ticketNumber,
  allowEmptyToClear = true,
}) => {
  const { t } = useI18n();
  const store = useStore();
  const draft = ref(ticketNumber.value || '');
  const isSaving = ref(false);
  const error = ref('');

  const ticketUrl = computed(() => movideskTicketUrl(ticketNumber.value));

  const reset = () => {
    draft.value = ticketNumber.value || '';
    error.value = '';
  };

  watch([conversationId, ticketNumber], reset);

  const persist = async value => {
    const conversationIdAtSave = conversationId.value;
    isSaving.value = true;
    error.value = '';
    try {
      const { data } = await ConversationApi.update(conversationIdAtSave, {
        movidesk_ticket_number: value,
      });
      store.dispatch('updateConversation', data);
      if (conversationId.value === conversationIdAtSave) {
        draft.value = data.movidesk_ticket_number || '';
      }
      return true;
    } catch {
      if (conversationId.value === conversationIdAtSave) {
        error.value = t('CONVERSATION.MOVIDESK_TICKET.SAVE_ERROR');
      }
      return false;
    } finally {
      isSaving.value = false;
    }
  };

  const save = async () => {
    if (isSaving.value) return false;
    error.value = '';
    const value = draft.value.trim();
    if (!value) {
      if (!allowEmptyToClear) {
        error.value = t('CONVERSATION.MOVIDESK_TICKET.INVALID');
        return false;
      }
      return ticketNumber.value ? persist(null) : false;
    }
    if (!isValidMovideskTicket(value)) {
      error.value = t('CONVERSATION.MOVIDESK_TICKET.INVALID');
      return false;
    }
    if (value === ticketNumber.value) return false;

    return persist(value);
  };

  const remove = async () => {
    if (isSaving.value) return false;
    if (!ticketNumber.value) return false;
    return persist(null);
  };

  return { draft, isSaving, error, ticketUrl, reset, save, remove };
};
