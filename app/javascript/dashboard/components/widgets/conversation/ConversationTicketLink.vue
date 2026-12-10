<script setup>
import { computed, nextTick, ref, toRef, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import Button from 'dashboard/components-next/button/Button.vue';
import Icon from 'dashboard/components-next/icon/Icon.vue';
import Input from 'dashboard/components-next/input/Input.vue';
import Popover from 'dashboard/components-next/popover/Popover.vue';
import { useMovideskTicket } from 'dashboard/composables/useMovideskTicket';

const props = defineProps({
  conversationId: { type: [Number, String], required: true },
  ticketNumber: { type: String, default: null },
});

const { t } = useI18n();
const panelId = useId();
const fieldId = useId();
const errorId = `${fieldId}-error`;
const triggerRef = ref(null);

const { draft, isSaving, error, ticketUrl, reset, save, remove } =
  useMovideskTicket({
    conversationId: toRef(props, 'conversationId'),
    ticketNumber: toRef(props, 'ticketNumber'),
    allowEmptyToClear: false,
  });

const hasTicket = computed(() => Boolean(props.ticketNumber));
const linkedLabel = computed(
  () => `${t('CONVERSATION.MOVIDESK_TICKET.LINKED')}: ${props.ticketNumber}`
);

const focusTrigger = () => {
  nextTick(() => {
    const element = triggerRef.value?.$el || triggerRef.value;
    element?.focus?.();
  });
};

const closeWithFocus = hide => {
  hide();
  focusTrigger();
};

const closeAfter = async (action, hide) => {
  await action();
  if (!error.value) closeWithFocus(hide);
};

const cancel = hide => {
  reset();
  closeWithFocus(hide);
};
</script>

<template>
  <div class="flex items-center gap-1 min-w-0">
    <a
      v-if="ticketUrl"
      :href="ticketUrl"
      target="_blank"
      rel="noopener noreferrer"
      :aria-label="linkedLabel"
      :title="t('CONVERSATION.MOVIDESK_TICKET.OPEN_SHORT')"
      class="inline-flex items-center h-7 min-w-0 gap-1 px-2 text-xs font-medium rounded-lg text-n-slate-12 bg-n-alpha-2 hover:bg-n-alpha-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-n-brand"
    >
      <Icon icon="i-lucide-ticket" class="flex-shrink-0 size-3.5" />
      <span class="truncate max-w-24">{{ ticketNumber }}</span>
    </a>
    <span
      v-else-if="hasTicket"
      :aria-label="linkedLabel"
      :title="t('CONVERSATION.MOVIDESK_TICKET.INVALID_LINK')"
      class="inline-flex items-center h-7 min-w-0 gap-1 px-2 text-xs font-medium truncate rounded-lg text-n-slate-11 bg-n-alpha-2"
    >
      <Icon icon="i-lucide-ticket" class="flex-shrink-0 size-3.5" />
      <span class="truncate max-w-24">{{ ticketNumber }}</span>
    </span>

    <Popover align="end">
      <template #default="{ isOpen }">
        <Button
          v-if="hasTicket"
          ref="triggerRef"
          icon="i-lucide-pencil"
          variant="ghost"
          color="slate"
          size="sm"
          class="!size-7"
          :aria-label="t('CONVERSATION.MOVIDESK_TICKET.EDIT')"
          aria-haspopup="dialog"
          :aria-expanded="isOpen"
          :aria-controls="panelId"
        />
        <Button
          v-else
          ref="triggerRef"
          icon="i-lucide-ticket"
          variant="faded"
          color="slate"
          size="sm"
          :label="t('CONVERSATION.MOVIDESK_TICKET.LINK')"
          aria-haspopup="dialog"
          :aria-expanded="isOpen"
          :aria-controls="panelId"
        />
      </template>

      <template #content="{ hide }">
        <form
          :id="panelId"
          class="flex flex-col w-72 max-w-[calc(100vw-2rem)] gap-2 p-3"
          @submit.prevent="closeAfter(save, hide)"
          @keydown.esc.prevent.stop="cancel(hide)"
        >
          <p class="mb-0 text-xs font-medium text-n-slate-12">
            {{
              hasTicket ? linkedLabel : t('CONVERSATION.MOVIDESK_TICKET.LINK')
            }}
          </p>
          <Input
            :id="fieldId"
            v-model="draft"
            size="sm"
            autofocus
            :label="t('CONVERSATION.MOVIDESK_TICKET.FIELD_LABEL')"
            :placeholder="t('CONVERSATION.MOVIDESK_TICKET.EMPTY')"
            :readonly="isSaving"
            :aria-busy="isSaving"
            :aria-invalid="Boolean(error)"
            :aria-describedby="error ? errorId : undefined"
          />
          <p
            v-if="error"
            :id="errorId"
            role="alert"
            class="mb-0 text-xs text-n-ruby-11"
          >
            {{ error }}
          </p>
          <div class="flex items-center justify-between gap-2">
            <Button
              v-if="hasTicket"
              type="button"
              variant="faded"
              color="ruby"
              size="sm"
              class="max-md:!h-11"
              :label="t('CONVERSATION.MOVIDESK_TICKET.REMOVE')"
              :is-loading="isSaving"
              @click="closeAfter(remove, hide)"
            />
            <div class="flex gap-2 ms-auto">
              <Button
                type="button"
                variant="faded"
                color="slate"
                size="sm"
                class="max-md:!h-11"
                :label="t('CONVERSATION.MOVIDESK_TICKET.CANCEL')"
                @click="cancel(hide)"
              />
              <Button
                type="submit"
                size="sm"
                class="max-md:!h-11"
                :label="t('CONVERSATION.MOVIDESK_TICKET.SAVE')"
                :is-loading="isSaving"
              />
            </div>
          </div>
        </form>
      </template>
    </Popover>
  </div>
</template>
