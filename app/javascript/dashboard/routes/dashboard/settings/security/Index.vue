<script setup>
import { computed } from 'vue';
import { parseBoolean } from '@chatwoot/utils';
import BaseSettingsHeader from '../components/BaseSettingsHeader.vue';
import SettingsLayout from '../SettingsLayout.vue';
import EnforceMfa from './components/EnforceMfa.vue';

const isMfaAvailable = computed(() =>
  parseBoolean(window.chatwootConfig?.isMfaEnabled)
);
</script>

<template>
  <SettingsLayout :loading-message="$t('ATTRIBUTES_MGMT.LOADING')">
    <template #header>
      <BaseSettingsHeader
        :title="$t('SECURITY_SETTINGS.TITLE')"
        :description="$t('SECURITY_SETTINGS.DESCRIPTION')"
      />
    </template>
    <template #body>
      <div class="flex flex-col gap-4">
        <EnforceMfa v-if="isMfaAvailable" />
        <p v-else class="text-body-main text-n-slate-11">
          {{ $t('SECURITY_SETTINGS.NO_SETTINGS_AVAILABLE') }}
        </p>
      </div>
    </template>
  </SettingsLayout>
</template>
