import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStore } from 'dashboard/composables/store';
import ConversationApi from 'dashboard/api/conversations';

export const MOVIDESK_TICKET_MAX_LENGTH = 32;
const MOVIDESK_DEFAULT_BASE_URL = 'https://tbatecnologia.movidesk.com';
// Host and optional port only, always over https. A misconfigured base must never turn
// the ticket href into a javascript: URL on the app origin.
const MOVIDESK_BASE_URL_PATTERN =
  /^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/iu;

export const movideskBaseUrl = () => {
  const configured = window.chatwootConfig?.movideskBaseURL;
  const raw =
    typeof configured === 'string' && configured.trim()
      ? configured.trim()
      : MOVIDESK_DEFAULT_BASE_URL;
  const candidate = raw.replace(/\/+$/, '');

  return MOVIDESK_BASE_URL_PATTERN.test(candidate) ? candidate : '';
};

export const isValidMovideskTicket = value =>
  typeof value === 'string' &&
  value.length >= 1 &&
  value.length <= MOVIDESK_TICKET_MAX_LENGTH &&
  [...value].every(char => {
    const code = char.charCodeAt(0);

    return !/\s/u.test(char) && code > 0x1f && code !== 0x7f;
  });

// A stored value is revalidated on every render: legacy rows with spaces or more than
// 32 characters keep the number visible but never become a link.
export const movideskTicketUrl = ticketNumber => {
  const base = movideskBaseUrl();
  if (!base || !isValidMovideskTicket(ticketNumber)) return '';

  return `${base}/Ticket/Edit/${encodeURIComponent(ticketNumber)}`;
};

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
