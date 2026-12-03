<script setup>
import { computed, ref } from 'vue';
import { usePreferredReducedMotion } from '@vueuse/core';
import { useRouter } from 'vue-router';
import { useMapGetter } from 'dashboard/composables/store';
import BaseBubble from 'next/message/bubbles/Base.vue';
import FormattedContent from './FormattedContent.vue';
import AttachmentChips from 'next/message/chips/AttachmentChips.vue';
import TranslationToggle from 'dashboard/components-next/message/TranslationToggle.vue';
import { MESSAGE_TYPES } from '../../constants';
import { MESSAGE_STATUS } from 'shared/constants/messages';
import { useMessageContext } from '../../provider.js';
import { useTranslations } from 'dashboard/composables/useTranslations';
import {
  buildMentionTargets,
  parseGroupSender,
  stripGroupSender,
} from 'dashboard/helper/mentionTargets';

const TEXT_SHIMMER_CLASS =
  'bg-clip-text bg-gradient-to-r from-n-iris-9 from-25% via-n-iris-12 to-n-iris-9 to-75% dark:from-n-slate-12 dark:from-35% dark:via-n-iris-10 dark:to-n-slate-12 dark:to-65% bg-[length:300%_100%] animate-text-shimmer motion-reduce:animate-none [&_*]:!text-transparent [&_*]:!bg-transparent';
const HEIGHT_MORPH = {
  duration: 300,
  easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
};

const {
  id,
  content,
  attachments,
  contentAttributes,
  messageType,
  contactSide,
  status,
  showingOriginal,
  isCaptainMessage,
  sender,
} = useMessageContext();

const { hasTranslations, translationContent } = useTranslations(
  contentAttributes,
  contactSide
);
const reducedMotion = usePreferredReducedMotion();

const translationState = useMapGetter('getMessageTranslationState');
const isTranslating = computed(() => translationState.value(id.value).pending);

// Only names listed in the message metadata are highlighted, resolved to the
// agent's current name so a rename still matches the same person. Contact
// mentions travel with their own key: a contact id and a user id can be the
// same number and must never resolve to each other.
const getAgentById = useMapGetter('agents/getAgentById');
const getContactById = useMapGetter('contacts/getContact');
const router = useRouter();
const currentAccountId = useMapGetter('getCurrentAccountId');

const mentionTargets = computed(() =>
  buildMentionTargets({
    attributes: contentAttributes.value || {},
    resolveUserName: userId => getAgentById.value(userId)?.name,
    resolveContactName: contactId => getContactById.value(contactId)?.name,
  })
);

// Group messages arrive as "**phone - Name:** text". The prefix is part of the
// stored content; it is only hidden from the rendering, never rewritten.
const groupParticipant = computed(() => {
  const author = sender.value;
  if (!author?.groupParticipant && !author?.group_participant) return null;

  const parsed = parseGroupSender(content.value);
  if (!parsed) return null;

  return { ...parsed, contactId: author.id || null };
});

const openContact = contactId => {
  if (!contactId) return;
  router.push({
    name: 'contacts_edit',
    params: { accountId: currentAccountId.value, contactId },
  });
};

// A RouterLink navigates on a single click on its own, even inside the message
// row whose pointer handlers exist for the long press and the double click.
const groupSenderTarget = computed(() => {
  if (!groupParticipant.value) return null;

  if (groupParticipant.value.contactId) {
    return {
      name: 'contacts_edit',
      params: {
        accountId: currentAccountId.value,
        contactId: groupParticipant.value.contactId,
      },
    };
  }

  // Unsaved participant: the contacts page, already searching the phone, where
  // the create action is offered with that number.
  return {
    name: 'contacts_dashboard_index',
    params: { accountId: currentAccountId.value },
    query: { search: groupParticipant.value.phone },
  };
});

const contentWrapper = ref(null);
let heightBeforeChange = 0;

const renderContent = computed(() => {
  if (showingOriginal.value) {
    return content.value;
  }

  if (hasTranslations.value) {
    return translationContent.value;
  }

  return content.value;
});

// The group prefix is metadata for the sender label, not part of the message.
const renderBody = computed(() => {
  if (!groupParticipant.value) return renderContent.value;
  return stripGroupSender(renderContent.value);
});

const isTemplate = computed(() => {
  return messageType.value === MESSAGE_TYPES.TEMPLATE;
});

const contactInfoRequestState = computed(() => {
  if (status.value === MESSAGE_STATUS.FAILED) return null;

  return contentAttributes.value?.whatsappContactInfo?.state;
});

const isEmpty = computed(() => {
  return !content.value && !attachments.value?.length;
});

const handleSeeOriginal = () => {
  showingOriginal.value = !showingOriginal.value;
};

const measureHeight = () => {
  heightBeforeChange = contentWrapper.value.offsetHeight;
};

const morphHeight = () => {
  if (reducedMotion.value === 'reduce') return;

  const wrapper = contentWrapper.value;
  wrapper.animate(
    { height: [`${heightBeforeChange}px`, `${wrapper.offsetHeight}px`] },
    HEIGHT_MORPH
  );
};
</script>

<template>
  <BaseBubble class="px-4 py-3" data-bubble-name="text">
    <div class="gap-3 flex flex-col">
      <span v-if="isEmpty" class="text-n-slate-11">
        {{ $t('CONVERSATION.NO_CONTENT') }}
      </span>
      <RouterLink
        v-if="groupParticipant && groupSenderTarget"
        :to="groupSenderTarget"
        class="group-sender-label self-start text-xs font-medium text-n-blue-11 hover:underline dark:text-n-blue-3"
        @click.stop
      >
        {{
          groupParticipant.contactId
            ? groupParticipant.name
            : groupParticipant.phone
        }}
      </RouterLink>
      <div
        v-if="renderContent"
        ref="contentWrapper"
        class="overflow-hidden"
        :aria-busy="isTranslating"
      >
        <Transition
          mode="out-in"
          enter-from-class="opacity-0 blur-[0.125rem]"
          enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
          leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
          leave-to-class="opacity-0 blur-[0.125rem]"
          @before-leave="measureHeight"
          @enter="morphHeight"
        >
          <div :key="renderBody">
            <div :class="{ [TEXT_SHIMMER_CLASS]: isTranslating }">
              <FormattedContent
                :content="renderBody"
                :mention-targets="mentionTargets"
                @mention-click="openContact"
              />
            </div>
            <TranslationToggle
              v-if="!isCaptainMessage"
              class="mt-0.5"
              :showing-original="showingOriginal"
              @toggle="handleSeeOriginal"
            />
          </div>
        </Transition>
      </div>
      <span
        v-if="contactInfoRequestState === 'pending'"
        class="text-xs font-medium text-n-slate-11"
      >
        {{ $t('CONVERSATION.REQUEST_CONTACT_INFO.STATES.PENDING') }}
      </span>
      <span
        v-else-if="contactInfoRequestState === 'shared'"
        class="text-xs font-medium text-n-slate-11"
      >
        {{ $t('CONVERSATION.REQUEST_CONTACT_INFO.STATES.SHARED') }}
      </span>
      <span
        v-else-if="contactInfoRequestState === 'identity_conflict'"
        class="text-xs font-medium text-n-slate-11"
      >
        {{ $t('CONVERSATION.REQUEST_CONTACT_INFO.STATES.IDENTITY_CONFLICT') }}
      </span>
      <AttachmentChips :attachments="attachments" class="gap-2" />
      <template v-if="isTemplate">
        <div
          v-if="contentAttributes.submittedEmail"
          class="px-2 py-1 rounded-lg bg-n-alpha-3"
        >
          {{ contentAttributes.submittedEmail }}
        </div>
      </template>
    </div>
  </BaseBubble>
</template>

<style>
p:last-child {
  margin-bottom: 0;
}
</style>
