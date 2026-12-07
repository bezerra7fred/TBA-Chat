<script setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAlert } from 'dashboard/composables';
import Button from 'dashboard/components-next/button/Button.vue';
import Input from 'dashboard/components-next/input/Input.vue';
import { useEmailStore } from 'dashboard/stores/email';
import { parseAddressList, isValidAddress } from '../emailHtml';

const props = defineProps({
  // new | reply | reply_all | forward
  mode: { type: String, default: 'new' },
  message: { type: Object, default: null },
});

const emit = defineEmits(['sent', 'cancel']);

const MAX_RECIPIENTS = 50;
const MAX_SUBJECT = 255;
const MAX_BODY = 100000;

const { t } = useI18n();
const store = useEmailStore();

const to = ref('');
const cc = ref('');
const bcc = ref('');
const subject = ref('');
const body = ref('');
const isSending = ref(false);

const needsRecipients = computed(() => ['new', 'forward'].includes(props.mode));
const needsSubject = computed(() => props.mode === 'new');

const TITLES = {
  new: 'EMAIL.COMPOSER.NEW_TITLE',
  reply: 'EMAIL.COMPOSER.REPLY_TITLE',
  reply_all: 'EMAIL.COMPOSER.REPLY_ALL_TITLE',
  forward: 'EMAIL.COMPOSER.FORWARD_TITLE',
};

const recipients = computed(() => ({
  to: parseAddressList(to.value),
  cc: props.mode === 'new' ? parseAddressList(cc.value) : [],
  bcc: props.mode === 'new' ? parseAddressList(bcc.value) : [],
}));

const validationError = computed(() => {
  if (needsRecipients.value) {
    const all = [
      ...recipients.value.to,
      ...recipients.value.cc,
      ...recipients.value.bcc,
    ];
    if (recipients.value.to.length === 0)
      return 'EMAIL.COMPOSER.ERRORS.TO_REQUIRED';
    if (all.some(address => !isValidAddress(address))) {
      return 'EMAIL.COMPOSER.ERRORS.INVALID_ADDRESS';
    }
    if (all.length > MAX_RECIPIENTS) return 'EMAIL.COMPOSER.ERRORS.TOO_MANY';
  }
  if (needsSubject.value && subject.value.length > MAX_SUBJECT) {
    return 'EMAIL.COMPOSER.ERRORS.SUBJECT_TOO_LONG';
  }
  if (body.value.length > MAX_BODY)
    return 'EMAIL.COMPOSER.ERRORS.BODY_TOO_LONG';
  return null;
});

const submit = async () => {
  if (validationError.value) {
    useAlert(t(validationError.value));
    return;
  }
  isSending.value = true;
  try {
    if (props.mode === 'new') {
      await store.send({
        ...recipients.value,
        subject: subject.value,
        body: body.value,
      });
    } else {
      const payload = { body: body.value };
      if (props.mode === 'forward') payload.to = recipients.value.to;
      await store.respond(props.message.id, props.mode, payload);
    }
    useAlert(t('EMAIL.COMPOSER.SENT'));
    emit('sent');
  } catch (error) {
    const status = error?.response?.status;
    useAlert(
      t(
        status === 429
          ? 'EMAIL.ERRORS.THROTTLED'
          : 'EMAIL.COMPOSER.ERRORS.SEND_FAILED'
      )
    );
  } finally {
    isSending.value = false;
  }
};
</script>

<template>
  <form
    class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
    data-test-id="email-composer"
    @submit.prevent="submit"
  >
    <h2 class="text-lg font-medium text-n-slate-12">{{ $t(TITLES[mode]) }}</h2>
    <p
      v-if="message && mode !== 'new'"
      class="truncate text-sm text-n-slate-11"
    >
      {{ message.subject || $t('EMAIL.LIST.NO_SUBJECT') }}
    </p>
    <template v-if="needsRecipients">
      <Input
        v-model="to"
        :label="$t('EMAIL.COMPOSER.TO')"
        :placeholder="$t('EMAIL.COMPOSER.ADDRESS_PLACEHOLDER')"
        data-test-id="email-composer-to"
      />
      <template v-if="mode === 'new'">
        <Input v-model="cc" :label="$t('EMAIL.COMPOSER.CC')" />
        <Input v-model="bcc" :label="$t('EMAIL.COMPOSER.BCC')" />
      </template>
    </template>
    <Input
      v-if="needsSubject"
      v-model="subject"
      :label="$t('EMAIL.COMPOSER.SUBJECT')"
      data-test-id="email-composer-subject"
    />
    <label class="flex min-h-0 flex-1 flex-col gap-1 text-sm text-n-slate-12">
      {{ $t('EMAIL.COMPOSER.BODY') }}
      <textarea
        v-model="body"
        :maxlength="MAX_BODY"
        rows="10"
        class="min-h-40 flex-1 resize-y rounded-lg border border-n-weak bg-n-solid-1 p-3 text-sm text-n-slate-12 outline-none focus:border-n-brand"
        data-test-id="email-composer-body"
      />
    </label>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        variant="ghost"
        :label="$t('EMAIL.COMPOSER.CANCEL')"
        @click="emit('cancel')"
      />
      <Button
        type="submit"
        icon="i-lucide-send"
        :label="$t('EMAIL.COMPOSER.SEND')"
        :is-loading="isSending"
        :disabled="isSending"
        data-test-id="email-composer-send"
      />
    </div>
  </form>
</template>
