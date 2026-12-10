import { computed } from 'vue';
import { useMapGetter } from 'dashboard/composables/store';
import { useAccount } from 'dashboard/composables/useAccount';
import { FEATURE_FLAGS } from 'dashboard/featureFlags';

/**
 * Reads the account rule that makes a Movidesk ticket mandatory before a
 * conversation can be resolved. The backend is the source of truth; this
 * composable only drives the disabled button and the reminder banner.
 */
export function useTicketRequirement() {
  const { accountId } = useAccount();
  const isFeatureEnabledonAccount = useMapGetter(
    'accounts/isFeatureEnabledonAccount'
  );

  const isEnabled = computed(() =>
    isFeatureEnabledonAccount.value(
      accountId.value,
      FEATURE_FLAGS.TICKET_REQUIRED_TO_RESOLVE
    )
  );

  const hasTicket = conversation =>
    Boolean(conversation?.movidesk_ticket_number?.trim());

  const isTicketRequired = conversation =>
    isEnabled.value && Boolean(conversation?.id) && !hasTicket(conversation);

  return { isEnabled, hasTicket, isTicketRequired };
}
