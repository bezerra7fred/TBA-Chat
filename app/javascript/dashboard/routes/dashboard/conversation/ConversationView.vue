<script>
import { provide } from 'vue';
import { mapGetters } from 'vuex';
import { useUISettings } from 'dashboard/composables/useUISettings';
import {
  CONTACT_CONVERSATION_NAVIGATION,
  useContactConversationNavigation,
} from 'dashboard/composables/useContactConversationNavigation';
import { useAccount } from 'dashboard/composables/useAccount';
import ChatList from '../../../components/ChatList.vue';
import ConversationBox from '../../../components/widgets/conversation/ConversationBox.vue';
import wootConstants from 'dashboard/constants/globals';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import { deepLinkMessageId } from 'dashboard/helper/deepLink';
import CmdBarConversationSnooze from 'dashboard/routes/dashboard/commands/CmdBarConversationSnooze.vue';
import { emitter } from 'shared/helpers/mitt';
import SidepanelSwitch from 'dashboard/components-next/Conversation/SidepanelSwitch.vue';
import ConversationSidebar from 'dashboard/components/widgets/conversation/ConversationSidebar.vue';
import {
  LIST_MIN_WIDTH,
  defaultListWidth,
  listWidthBounds,
  clampListWidth,
  resolveListWidth,
} from 'dashboard/helper/resizableConversationList';

const LIST_WIDTH_KEY = 'tba_conversation_list_width';

export default {
  components: {
    ChatList,
    ConversationBox,
    CmdBarConversationSnooze,
    SidepanelSwitch,
    ConversationSidebar,
  },
  beforeRouteLeave(to, from, next) {
    // Clear selected state if navigating away from a conversation to a route without a conversationId to prevent stale data issues
    // and resolves timing issues during navigation with conversation view and other screens
    if (this.conversationId) {
      this.$store.dispatch('clearSelectedState');
    }
    next(); // Continue with navigation
  },
  props: {
    inboxId: {
      type: [String, Number],
      default: 0,
    },
    conversationId: {
      type: [String, Number],
      default: 0,
    },
    label: {
      type: String,
      default: '',
    },
    teamId: {
      type: String,
      default: '',
    },
    conversationType: {
      type: String,
      default: '',
    },
    foldersId: {
      type: [String, Number],
      default: 0,
    },
  },
  setup() {
    const { uiSettings, updateUISettings, isOnExpandedLayout } =
      useUISettings();
    const { accountId } = useAccount();
    provide(
      CONTACT_CONVERSATION_NAVIGATION,
      useContactConversationNavigation()
    );

    return {
      uiSettings,
      updateUISettings,
      isOnExpandedLayout,
      accountId,
    };
  },
  data() {
    return {
      showSearchModal: false,
      listWidth: null,
      viewportWidth: window.innerWidth,
      resizingList: false,
      resizeStartX: 0,
      resizeStartWidth: 0,
    };
  },
  computed: {
    ...mapGetters({
      chatList: 'getAllConversations',
      currentChat: 'getSelectedChat',
    }),
    showConversationList() {
      return this.isOnExpandedLayout ? !this.conversationId : true;
    },
    showMessageView() {
      return this.conversationId ? true : !this.isOnExpandedLayout;
    },
    shouldShowSidebar() {
      if (!this.currentChat.id) {
        return false;
      }

      const { is_contact_sidebar_open: isContactSidebarOpen } = this.uiSettings;
      return isContactSidebarOpen;
    },
    defaultListWidth() {
      // Matches the previous fixed widths: 340px, 412px on 2xl.
      return defaultListWidth(this.viewportWidth);
    },
    listMinWidth() {
      return LIST_MIN_WIDTH;
    },
    listMaxWidth() {
      return listWidthBounds(this.viewportWidth).max;
    },
    resolvedListWidth() {
      if (this.listWidth === null) return this.defaultListWidth;
      return clampListWidth(this.listWidth, this.viewportWidth);
    },
    listStyle() {
      return { width: `${this.resolvedListWidth}px` };
    },
    isDividerVisible() {
      return (
        !this.isOnExpandedLayout &&
        this.showConversationList &&
        this.showMessageView
      );
    },
  },
  watch: {
    conversationId() {
      this.fetchConversationIfUnavailable();
    },
  },

  created() {
    this.restoreListWidth();
    // Clear selected state early if no conversation is selected
    // This prevents child components from accessing stale data
    // and resolves timing issues during navigation
    // with conversation view and other screens
    if (!this.conversationId) {
      this.$store.dispatch('clearSelectedState');
    }
  },

  mounted() {
    window.addEventListener('resize', this.handleViewportResize);
    this.$store.dispatch('agents/get');
    this.$store.dispatch('portals/index');
    this.initialize();
    this.$watch('$store.state.route', () => this.initialize());
    this.$watch('chatList.length', () => {
      this.setActiveChat();
    });
  },

  beforeUnmount() {
    window.removeEventListener('resize', this.handleViewportResize);
  },

  methods: {
    restoreListWidth() {
      this.listWidth = resolveListWidth(
        window.localStorage.getItem(LIST_WIDTH_KEY),
        this.viewportWidth
      );
    },
    saveListWidth() {
      window.localStorage.setItem(
        LIST_WIDTH_KEY,
        String(Math.round(this.resolvedListWidth))
      );
    },
    handleViewportResize() {
      this.viewportWidth = window.innerWidth;
      if (
        this.listWidth !== null &&
        (this.listWidth < this.listMinWidth ||
          this.listWidth > this.listMaxWidth)
      ) {
        this.listWidth = null;
        window.localStorage.removeItem(LIST_WIDTH_KEY);
      }
    },
    startListResize(event) {
      if (event.button !== 0) return;

      this.resizingList = true;
      this.resizeStartX = event.clientX;
      this.resizeStartWidth = this.resolvedListWidth;
      event.currentTarget?.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    },
    moveListResize(event) {
      if (!this.resizingList) return;

      const next = this.resizeStartWidth + (event.clientX - this.resizeStartX);
      this.listWidth = clampListWidth(next, this.viewportWidth);
    },
    endListResize(event) {
      if (!this.resizingList) return;

      this.resizingList = false;
      event?.currentTarget?.releasePointerCapture?.(event.pointerId);
      this.saveListWidth();
    },
    resetListWidth() {
      this.listWidth = null;
      window.localStorage.removeItem(LIST_WIDTH_KEY);
    },
    nudgeListWidth(delta) {
      this.listWidth = clampListWidth(
        this.resolvedListWidth + delta,
        this.viewportWidth
      );
      this.saveListWidth();
    },
    onDividerKeydown(event) {
      const keys = {
        ArrowLeft: () => this.nudgeListWidth(-16),
        ArrowRight: () => this.nudgeListWidth(16),
        Home: () => {
          this.listWidth = this.listMinWidth;
          this.saveListWidth();
        },
        End: () => {
          this.listWidth = this.listMaxWidth;
          this.saveListWidth();
        },
        Enter: () => this.resetListWidth(),
        ' ': () => this.resetListWidth(),
      };

      const action = keys[event.key];
      if (!action) return;

      event.preventDefault();
      action();
    },
    onConversationLoad() {
      this.fetchConversationIfUnavailable();
    },
    initialize() {
      this.$store.dispatch('setActiveInbox', this.inboxId);
      this.setActiveChat();
    },
    toggleConversationLayout() {
      const { LAYOUT_TYPES } = wootConstants;
      const {
        conversation_display_type:
          conversationDisplayType = LAYOUT_TYPES.CONDENSED,
      } = this.uiSettings;
      const newViewType =
        conversationDisplayType === LAYOUT_TYPES.CONDENSED
          ? LAYOUT_TYPES.EXPANDED
          : LAYOUT_TYPES.CONDENSED;
      this.updateUISettings({
        conversation_display_type: newViewType,
        previously_used_conversation_display_type: newViewType,
      });
    },
    fetchConversationIfUnavailable() {
      if (!this.conversationId) {
        return;
      }
      const chat = this.findConversation();
      if (!chat) {
        this.$store.dispatch('getConversation', this.conversationId);
      }
    },
    findConversation() {
      const conversationId = parseInt(this.conversationId, 10);
      const [chat] = this.chatList.filter(c => c.id === conversationId);
      return chat;
    },
    setActiveChat() {
      if (this.conversationId) {
        const selectedConversation = this.findConversation();
        // If conversation doesn't exist, don't set active conversation.
        if (!selectedConversation) {
          return;
        }
        const messageId = deepLinkMessageId(this.$route.query);
        if (selectedConversation.id === this.currentChat.id) {
          // Reopening the conversation that is already active must still honour
          // the deep link (and its "not found" notice).
          if (messageId) {
            emitter.emit(BUS_EVENTS.SCROLL_TO_MESSAGE, { messageId });
          }
          return;
        }
        this.$store
          .dispatch('setActiveChat', {
            data: selectedConversation,
            after: messageId,
          })
          .then(() => {
            emitter.emit(BUS_EVENTS.SCROLL_TO_MESSAGE, { messageId });
          });
      } else {
        this.$store.dispatch('clearSelectedState');
      }
    },
    onSearch() {
      this.showSearchModal = true;
    },
    closeSearch() {
      this.showSearchModal = false;
    },
  },
};
</script>

<template>
  <section
    class="flex w-full h-full min-w-0"
    :class="{ 'select-none': resizingList }"
  >
    <ChatList
      :style="listStyle"
      :show-conversation-list="showConversationList"
      :conversation-inbox="inboxId"
      :label="label"
      :team-id="teamId"
      :conversation-type="conversationType"
      :folders-id="foldersId"
      :is-on-expanded-layout="isOnExpandedLayout"
      @conversation-load="onConversationLoad"
    />
    <div
      v-if="isDividerVisible"
      role="separator"
      aria-orientation="vertical"
      :aria-label="$t('CONVERSATION.SPLITTER.LABEL')"
      :aria-valuenow="resolvedListWidth"
      :aria-valuemin="listMinWidth"
      :aria-valuemax="listMaxWidth"
      :tabindex="0"
      class="hidden md:flex flex-shrink-0 items-center justify-center w-2 cursor-col-resize touch-none group focus:outline-none focus-visible:bg-n-alpha-2"
      @pointerdown="startListResize"
      @pointermove="moveListResize"
      @pointerup="endListResize"
      @pointercancel="endListResize"
      @keydown="onDividerKeydown"
      @dblclick="resetListWidth"
    >
      <span
        class="w-px h-full transition-colors bg-n-weak group-hover:bg-n-brand group-focus-visible:bg-n-brand"
      />
    </div>
    <ConversationBox
      v-if="showMessageView"
      :inbox-id="inboxId"
      :is-on-expanded-layout="isOnExpandedLayout"
    >
      <SidepanelSwitch v-if="currentChat.id" />
    </ConversationBox>
    <ConversationSidebar v-if="shouldShowSidebar" :current-chat="currentChat" />
    <CmdBarConversationSnooze />
  </section>
</template>
