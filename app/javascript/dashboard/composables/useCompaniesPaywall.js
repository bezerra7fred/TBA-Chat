import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAccount } from 'dashboard/composables/useAccount';
import { FEATURE_FLAGS } from 'dashboard/featureFlags';

// Account data arrives after the first render, so loading waits for it.
// When the companies flag is off the page never requests data (the API
// answers 403) and sends the user back to the inbox instead.
export function useCompaniesPaywall() {
  const { currentAccount, isCloudFeatureEnabled } = useAccount();
  const router = useRouter();

  const isAccountLoaded = computed(() => Boolean(currentAccount.value?.id));
  const isEnabled = computed(
    () =>
      isAccountLoaded.value && isCloudFeatureEnabled(FEATURE_FLAGS.COMPANIES)
  );
  const isReady = computed(() => isEnabled.value);

  watch(
    [isAccountLoaded, isEnabled],
    ([loaded, enabled]) => {
      if (loaded && !enabled) router.replace({ name: 'home' });
    },
    { immediate: true }
  );

  return { isReady, isEnabled };
}
