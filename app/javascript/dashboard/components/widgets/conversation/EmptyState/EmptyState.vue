<script>
import { mapGetters } from 'vuex';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useMapGetter } from 'dashboard/composables/store';
import { useAssigneeTabs } from 'dashboard/composables/chatlist/useAssigneeTabs';
import { useAdmin } from 'dashboard/composables/useAdmin';
import { useAccount } from 'dashboard/composables/useAccount';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import OnboardingView from '../OnboardingView.vue';
import EmptyStateMessage from './EmptyStateMessage.vue';

export default {
  components: {
    OnboardingView,
    EmptyStateMessage,
  },
  props: {
    isOnExpandedLayout: {
      type: Boolean,
      default: false,
    },
  },
  setup() {
    const { isAdmin } = useAdmin();
    const route = useRoute();
    const tabs = useAssigneeTabs();
    const filters = useMapGetter('getChatListFilters');
    const appliedFilters = useMapGetter('getAppliedConversationFiltersV2');
    const otherConversationTab = computed(() => {
      // Saved views and advanced filters do not display assignee tabs.
      if (
        appliedFilters.value.length ||
        ['folder_conversations', 'conversations_through_folders'].includes(
          route.name
        )
      )
        return null;
      const activeTab = tabs.value.find(
        tab => tab.key === filters.value.assigneeType
      );
      if (!activeTab || activeTab.count !== 0) return null;
      const otherTabs = tabs.value.filter(
        tab => tab.key !== activeTab.key && tab.count > 0
      );
      return otherTabs.find(tab => tab.key === 'all') || otherTabs[0] || null;
    });

    const { accountScopedUrl } = useAccount();

    return {
      isAdmin,
      otherConversationTab,
      accountScopedUrl,
    };
  },
  data() {
    return {
      sessionExpired: false,
      statusMessage: '',
    };
  },
  computed: {
    ...mapGetters({
      currentChat: 'getSelectedChat',
      allConversations: 'getAllConversations',
      inboxesList: 'inboxes/getInboxes',
      uiFlags: 'inboxes/getUIFlags',
      loadingChatList: 'getChatListLoadingStatus',
    }),
    emptyTabAnnouncement() {
      if (
        this.sessionExpired ||
        this.uiFlags.isFetching ||
        this.loadingChatList ||
        !this.inboxesList.length ||
        !this.otherConversationTab
      )
        return '';
      return [
        this.$t('CONVERSATION.EMPTY_STATE.EMPTY_TAB'),
        this.$t('CONVERSATION.EMPTY_STATE.OTHER_TAB', {
          tab: this.otherConversationTab.name,
        }),
      ].join('. ');
    },
    loadingIndicatorMessage() {
      if (this.sessionExpired) {
        return this.$t('CONVERSATION.SESSION_EXPIRED');
      }
      if (this.uiFlags.isFetching) {
        return this.$t('CONVERSATION.LOADING_INBOXES');
      }
      return this.$t('CONVERSATION.LOADING_CONVERSATIONS');
    },
    conversationMissingMessage() {
      if (!this.isOnExpandedLayout) {
        return this.$t('CONVERSATION.SELECT_A_CONVERSATION');
      }
      return this.$t('CONVERSATION.404');
    },
    newInboxURL() {
      return this.accountScopedUrl('settings/inboxes/new');
    },
    emptyClassName() {
      if (
        !this.inboxesList.length &&
        !this.uiFlags.isFetching &&
        !this.loadingChatList &&
        this.isAdmin
      ) {
        return 'h-full overflow-auto w-full';
      }
      return 'flex-1 min-w-0 px-0 flex flex-col items-center justify-center h-full bg-n-surface-1';
    },
  },
  watch: {
    emptyTabAnnouncement: {
      immediate: true,
      handler(message) {
        // Mount the empty live region before publishing its first text.
        this.$nextTick(() => {
          this.statusMessage = message;
        });
      },
    },
  },
  created() {
    emitter.on(BUS_EVENTS.SESSION_EXPIRED, this.markSessionExpired);
  },
  beforeUnmount() {
    emitter.off(BUS_EVENTS.SESSION_EXPIRED, this.markSessionExpired);
  },
  methods: {
    markSessionExpired() {
      this.sessionExpired = true;
    },
  },
};
</script>

<template>
  <div :class="emptyClassName">
    <div class="sr-only" role="status" aria-atomic="true">
      {{ statusMessage }}
    </div>
    <woot-loading-state
      v-if="sessionExpired || uiFlags.isFetching || loadingChatList"
      :message="loadingIndicatorMessage"
    />
    <!-- No inboxes attached -->
    <div
      v-if="
        !sessionExpired &&
        !inboxesList.length &&
        !uiFlags.isFetching &&
        !loadingChatList
      "
      class="clearfix mx-auto"
    >
      <OnboardingView v-if="isAdmin" />
      <EmptyStateMessage v-else :message="$t('CONVERSATION.NO_INBOX_AGENT')" />
    </div>
    <!-- Show empty state images if not loading -->

    <div
      v-else-if="!sessionExpired && !uiFlags.isFetching && !loadingChatList"
      class="flex flex-col items-center justify-center h-full"
    >
      <!-- No conversations available -->
      <EmptyStateMessage
        v-if="otherConversationTab || !allConversations.length"
        :message="
          otherConversationTab
            ? $t('CONVERSATION.EMPTY_STATE.EMPTY_TAB')
            : $t('CONVERSATION.NO_MESSAGE_1')
        "
        :description="
          otherConversationTab
            ? $t('CONVERSATION.EMPTY_STATE.OTHER_TAB', {
                tab: otherConversationTab.name,
              })
            : ''
        "
      />
      <EmptyStateMessage
        v-else-if="allConversations.length && !currentChat.id"
        :message="conversationMissingMessage"
      />
    </div>
  </div>
</template>
