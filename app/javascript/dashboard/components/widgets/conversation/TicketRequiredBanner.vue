<script setup>
import { computed, nextTick } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUISettings } from 'dashboard/composables/useUISettings';
import { useTicketRequirement } from 'dashboard/composables/useTicketRequirement';
import Button from 'dashboard/components-next/button/Button.vue';
import Icon from 'dashboard/components-next/icon/Icon.vue';

const props = defineProps({
  conversation: { type: Object, required: true },
});

const { t } = useI18n();
const { updateUISettings } = useUISettings();
const { isTicketRequired } = useTicketRequirement();

const isVisible = computed(() => isTicketRequired(props.conversation));

const focusTicketField = () => {
  document.querySelector('input[data-movidesk-ticket-input]')?.focus();
};

const openTicketField = async () => {
  updateUISettings({ is_contact_sidebar_open: true });
  await nextTick();
  if (!document.querySelector('input[data-movidesk-ticket-input]')) {
    requestAnimationFrame(focusTicketField);
    return;
  }
  focusTicketField();
};
</script>

<template>
  <div
    v-if="isVisible"
    role="status"
    data-testid="ticket-required-banner"
    class="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-n-ruby-6 bg-n-ruby-3"
  >
    <p
      class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-0 text-sm text-n-ruby-11"
    >
      <Icon
        icon="i-lucide-triangle-alert"
        class="flex-shrink-0 size-4"
        aria-hidden="true"
      />
      <span class="font-semibold tracking-wide">
        {{ t('CONVERSATION.TICKET_REQUIRED.TITLE') }}
      </span>
      <span>{{ t('CONVERSATION.TICKET_REQUIRED.MESSAGE') }}</span>
    </p>
    <Button
      color="ruby"
      size="sm"
      icon="i-lucide-ticket"
      :label="t('CONVERSATION.TICKET_REQUIRED.ACTION')"
      @click="openTicketField"
    />
  </div>
  <template v-else />
</template>
