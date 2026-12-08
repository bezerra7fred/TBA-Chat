<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import Button from 'dashboard/components-next/button/Button.vue';

const props = defineProps({
  isConfigured: { type: Boolean, default: true },
  isExpired: { type: Boolean, default: false },
  isConnecting: { type: Boolean, default: false },
});

const emit = defineEmits(['connect', 'back']);
const { t } = useI18n();

const title = computed(() => {
  if (!props.isConfigured) return t('MS_TEAMS.CONNECT.UNAVAILABLE_TITLE');
  return props.isExpired
    ? t('MS_TEAMS.CONNECT.EXPIRED_TITLE')
    : t('MS_TEAMS.CONNECT.TITLE');
});

const description = computed(() => {
  if (!props.isConfigured) return t('MS_TEAMS.CONNECT.UNAVAILABLE_DESCRIPTION');
  return props.isExpired
    ? t('MS_TEAMS.CONNECT.EXPIRED_DESCRIPTION')
    : t('MS_TEAMS.CONNECT.DESCRIPTION');
});
</script>

<template>
  <div class="flex flex-1 overflow-auto p-6">
    <div
      class="m-auto flex max-w-lg flex-col items-center gap-4 rounded-xl border border-n-weak bg-n-solid-2 p-8 text-center"
    >
      <span class="i-lucide-messages-square size-10 text-n-brand" />
      <h2 class="text-lg font-medium text-n-slate-12">
        {{ title }}
      </h2>
      <p class="text-sm text-n-slate-11">
        {{ description }}
      </p>
      <section
        v-if="isConfigured"
        class="flex w-full flex-col gap-2 rounded-lg border border-n-weak bg-n-solid-1 p-4 text-start text-sm text-n-slate-11"
        data-test-id="teams-privacy-notice"
      >
        <h3 class="flex items-center gap-2 font-medium text-n-slate-12">
          <span class="i-lucide-shield-check size-4 text-n-teal-10" />
          {{ t('MS_TEAMS.CONNECT.PRIVACY_TITLE') }}
        </h3>
        <p>{{ t('MS_TEAMS.CONNECT.PRIVACY_VISIBLE') }}</p>
        <p>{{ t('MS_TEAMS.CONNECT.PRIVACY_STORAGE') }}</p>
        <p>{{ t('MS_TEAMS.CONNECT.PRIVACY_REVOKE') }}</p>
      </section>
      <Button
        v-if="isConfigured"
        :label="
          isExpired
            ? t('MS_TEAMS.CONNECT.RECONNECT')
            : t('MS_TEAMS.CONNECT.BUTTON')
        "
        icon="i-lucide-plug"
        :is-loading="isConnecting"
        data-test-id="teams-connect"
        @click="emit('connect')"
      />
      <Button
        v-else
        variant="link"
        :label="t('MS_TEAMS.CONNECT.BACK')"
        data-test-id="teams-unavailable-back"
        @click="emit('back')"
      />
    </div>
  </div>
</template>
