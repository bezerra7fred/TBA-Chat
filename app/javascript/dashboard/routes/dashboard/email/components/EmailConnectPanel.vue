<script setup>
import Button from 'dashboard/components-next/button/Button.vue';

defineProps({
  isConfigured: { type: Boolean, default: true },
  isExpired: { type: Boolean, default: false },
  isConnecting: { type: Boolean, default: false },
});

const emit = defineEmits(['connect']);
</script>

<template>
  <div class="flex flex-1 items-center justify-center p-6">
    <div
      class="flex max-w-md flex-col items-center gap-4 rounded-xl border border-n-weak bg-n-solid-2 p-8 text-center"
    >
      <span class="i-lucide-mail size-10 text-n-brand" />
      <h2 class="text-lg font-medium text-n-slate-12">
        {{
          isExpired
            ? $t('EMAIL.CONNECT.EXPIRED_TITLE')
            : $t('EMAIL.CONNECT.TITLE')
        }}
      </h2>
      <p class="text-sm text-n-slate-11">
        {{
          isExpired
            ? $t('EMAIL.CONNECT.EXPIRED_DESCRIPTION')
            : $t('EMAIL.CONNECT.DESCRIPTION')
        }}
      </p>
      <p v-if="!isConfigured" class="text-sm text-n-ruby-11">
        {{ $t('EMAIL.CONNECT.NOT_CONFIGURED') }}
      </p>
      <Button
        :label="
          isExpired ? $t('EMAIL.CONNECT.RECONNECT') : $t('EMAIL.CONNECT.BUTTON')
        "
        icon="i-lucide-plug"
        :disabled="!isConfigured"
        :is-loading="isConnecting"
        data-test-id="email-connect"
        @click="emit('connect')"
      />
    </div>
  </div>
</template>
