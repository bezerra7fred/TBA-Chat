import { computed } from 'vue';
import { useAccount } from 'dashboard/composables/useAccount';

// Account data arrives after the first render, so loading waits for it.
export function useCompaniesPaywall() {
  const { currentAccount } = useAccount();

  const isReady = computed(() => Boolean(currentAccount.value?.id));

  return { isReady };
}
