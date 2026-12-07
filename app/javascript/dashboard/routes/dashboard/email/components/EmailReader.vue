<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAlert } from 'dashboard/composables';
import Button from 'dashboard/components-next/button/Button.vue';
import EmailAPI from 'dashboard/api/email';
import {
  sanitizeEmailHtml,
  revealEmailImages,
  formatBytes,
} from '../emailHtml';

const props = defineProps({
  message: { type: Object, required: true },
});

const emit = defineEmits(['compose', 'markUnread', 'close']);

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const { t, locale } = useI18n();
const bodyRef = ref(null);
const imagesShown = ref(false);
const isRevealing = ref(false);
const downloadingId = ref(null);
let objectUrls = [];

const safeHtml = computed(() => sanitizeEmailHtml(props.message.body_html));
const fileAttachments = computed(() =>
  (props.message.attachments || []).filter(attachment => attachment.name)
);

const releaseObjectUrls = () => {
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls = [];
};

watch(
  () => props.message.id,
  () => {
    releaseObjectUrls();
    imagesShown.value = false;
  }
);
onBeforeUnmount(releaseObjectUrls);

const formatAddress = entry =>
  entry?.name && entry?.address
    ? `${entry.name} <${entry.address}>`
    : entry?.address || entry?.name || '';
const formatList = list => (list || []).map(formatAddress).join(', ');

const receivedAt = computed(() => {
  const date = new Date(props.message.received_at);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale.value.replace('_', '-'), {
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(date);
});

const showImages = async () => {
  isRevealing.value = true;
  try {
    await nextTick();
    const urls = await revealEmailImages(bodyRef.value, async token => {
      const { data } = await EmailAPI.getImage(token);
      return data;
    });
    objectUrls.push(...urls);
    imagesShown.value = true;
  } finally {
    isRevealing.value = false;
  }
};

const download = async attachment => {
  if (attachment.size > MAX_ATTACHMENT_BYTES) {
    useAlert(t('EMAIL.READER.ATTACHMENT_TOO_LARGE'));
    return;
  }
  downloadingId.value = attachment.id;
  try {
    const { data } = await EmailAPI.getAttachment(
      props.message.id,
      attachment.id
    );
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.name;
    link.rel = 'noopener';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    useAlert(t('EMAIL.READER.ATTACHMENT_ERROR'));
  } finally {
    downloadingId.value = null;
  }
};
</script>

<template>
  <article class="flex min-h-0 flex-1 flex-col" data-test-id="email-reader">
    <header class="flex flex-col gap-2 border-b border-n-weak p-4">
      <div class="flex items-start gap-2">
        <h2 class="flex-1 break-words text-lg font-medium text-n-slate-12">
          {{ message.subject || $t('EMAIL.LIST.NO_SUBJECT') }}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          icon="i-lucide-x"
          :title="$t('EMAIL.READER.CLOSE')"
          @click="emit('close')"
        />
      </div>
      <dl class="grid grid-cols-[auto_1fr] gap-x-2 text-sm text-n-slate-11">
        <dt>{{ $t('EMAIL.READER.FROM') }}</dt>
        <dd class="break-all text-n-slate-12">
          {{ formatAddress(message.from) }}
        </dd>
        <dt>{{ $t('EMAIL.READER.TO') }}</dt>
        <dd class="break-all">{{ formatList(message.to) }}</dd>
        <template v-if="message.cc && message.cc.length">
          <dt>{{ $t('EMAIL.READER.CC') }}</dt>
          <dd class="break-all">{{ formatList(message.cc) }}</dd>
        </template>
        <dt>{{ $t('EMAIL.READER.DATE') }}</dt>
        <dd>{{ receivedAt }}</dd>
      </dl>
      <div class="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          icon="i-lucide-reply"
          :label="$t('EMAIL.READER.REPLY')"
          @click="emit('compose', 'reply')"
        />
        <Button
          size="sm"
          variant="outline"
          icon="i-lucide-reply-all"
          :label="$t('EMAIL.READER.REPLY_ALL')"
          @click="emit('compose', 'reply_all')"
        />
        <Button
          size="sm"
          variant="outline"
          icon="i-lucide-forward"
          :label="$t('EMAIL.READER.FORWARD')"
          @click="emit('compose', 'forward')"
        />
        <Button
          size="sm"
          variant="ghost"
          icon="i-lucide-mail"
          :label="$t('EMAIL.READER.MARK_UNREAD')"
          @click="emit('markUnread')"
        />
      </div>
    </header>

    <div
      v-if="message.blocked_images > 0 && !imagesShown"
      class="flex items-center gap-2 border-b border-n-weak bg-n-amber-2 px-4 py-2 text-sm text-n-amber-11"
      data-test-id="email-images-blocked"
    >
      <span class="i-lucide-image-off size-4 flex-shrink-0" />
      <span class="flex-1">{{ $t('EMAIL.READER.IMAGES_BLOCKED') }}</span>
      <Button
        size="sm"
        variant="link"
        :label="$t('EMAIL.READER.SHOW_IMAGES')"
        :is-loading="isRevealing"
        @click="showImages"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-auto p-4">
      <!-- eslint-disable vue/no-v-html -->
      <div
        ref="bodyRef"
        class="isolate max-w-full overflow-x-auto break-words text-sm text-n-slate-12 [contain:content] [&_a]:text-n-blue-11 [&_a]:underline [&_img]:inline-block [&_img]:h-auto [&_img]:max-w-full [&_table]:max-w-full"
        data-test-id="email-body"
        v-html="safeHtml"
      />
      <!-- eslint-enable vue/no-v-html -->

      <section v-if="fileAttachments.length" class="mt-6 flex flex-col gap-2">
        <h3 class="text-sm font-medium text-n-slate-12">
          {{ $t('EMAIL.READER.ATTACHMENTS') }}
        </h3>
        <ul class="flex flex-wrap gap-2">
          <li
            v-for="attachment in fileAttachments"
            :key="attachment.id"
            class="flex items-center gap-2 rounded-lg border border-n-weak px-3 py-2 text-sm"
          >
            <span class="i-lucide-paperclip size-4 text-n-slate-10" />
            <span class="max-w-[12rem] truncate text-n-slate-12">{{
              attachment.name
            }}</span>
            <span class="text-xs text-n-slate-10">{{
              formatBytes(attachment.size)
            }}</span>
            <Button
              size="xs"
              variant="ghost"
              icon="i-lucide-download"
              :title="$t('EMAIL.READER.DOWNLOAD')"
              :disabled="attachment.size > MAX_ATTACHMENT_BYTES"
              :is-loading="downloadingId === attachment.id"
              @click="download(attachment)"
            />
          </li>
        </ul>
      </section>
    </div>
  </article>
</template>
