<script>
import { mapGetters } from 'vuex';
import camelcaseKeys from 'camelcase-keys';
import LoadingState from './components/widgets/LoadingState.vue';
import NetworkNotification from './components/NetworkNotification.vue';
import PushPermissionBanner from './components/PushPermissionBanner.vue';
import UpdateBanner from './components/app/UpdateBanner.vue';
import ImpersonationBanner from './components/app/ImpersonationBanner.vue';
import StatusBanner from './components/app/StatusBanner.vue';
import PaymentPendingBanner from './components/app/PaymentPendingBanner.vue';
import PendingEmailVerificationBanner from './components/app/PendingEmailVerificationBanner.vue';
import LowBackupCodesBanner from './components/app/LowBackupCodesBanner.vue';
import FeatureAnnouncement from './components-next/feature-announcement/FeatureAnnouncement.vue';
import vueActionCable from './helper/actionCable';
import { useRouter } from 'vue-router';
import { useStore } from 'dashboard/composables/store';
import WootSnackbarBox from './components/SnackbarContainer.vue';
import { setColorTheme } from './helper/themeHelper';
import { isOnOnboardingView } from 'v3/helpers/RouteHelper';
import { useAccount } from 'dashboard/composables/useAccount';
import { useFontSize } from 'dashboard/composables/useFontSize';
import {
  ensurePushSubscription,
  verifyServiceWorkerExistence,
} from './helper/pushHelper';
import ReconnectService from 'dashboard/helper/ReconnectService';
import { setNativePushActive } from 'dashboard/helper/desktopNotification';
import { shouldUseNativePush } from 'dashboard/helper/pushNotificationSettings';
import { applyPushMessage as applyPushMessageToStore } from 'dashboard/helper/pushSync';
import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import { registerSessionTeardown } from 'dashboard/helper/sessionExpiry';
import { ensureLocale } from 'dashboard/i18n/lazy';
import { useUISettings } from 'dashboard/composables/useUISettings';
import { useAlert } from 'dashboard/composables';
import ContactAPI from 'dashboard/api/contacts';
import {
  getPhoneNumberSearchTerms,
  normalizePhoneNumber,
} from 'dashboard/helper/phoneNumberHelper';

export default {
  name: 'App',

  components: {
    LoadingState,
    NetworkNotification,
    PushPermissionBanner,
    ImpersonationBanner,
    UpdateBanner,
    StatusBanner,
    PaymentPendingBanner,
    WootSnackbarBox,
    PendingEmailVerificationBanner,
    LowBackupCodesBanner,
    FeatureAnnouncement,
  },
  setup() {
    const router = useRouter();
    const store = useStore();
    const { accountId } = useAccount();
    // Use the font size composable (it automatically sets up the watcher)
    const { currentFontSize } = useFontSize();
    const { uiSettings } = useUISettings();

    return {
      router,
      store,
      currentAccountId: accountId,
      currentFontSize,
      uiSettings,
    };
  },
  data() {
    return {
      latestChatwootVersion: null,
      reconnectService: null,
      phoneLookupInProgress: false,
    };
  },
  computed: {
    ...mapGetters({
      getAccount: 'accounts/getAccount',
      isRTL: 'accounts/isRTL',
      currentUser: 'getCurrentUser',
      authUIFlags: 'getAuthUIFlags',
    }),
    hideOnOnboardingView() {
      return !isOnOnboardingView(this.$route);
    },
  },

  watch: {
    currentAccountId: {
      immediate: true,
      handler() {
        if (this.currentAccountId) {
          this.initializeAccount();
        }
      },
    },
  },
  mounted() {
    window.addEventListener(
      'tba:open-contact-conversation',
      this.openContactConversationByPhone
    );
    emitter.on(
      BUS_EVENTS.DESKTOP_NOTIFICATION_CLICKED,
      this.openConversationFromNotification
    );
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener(
        'message',
        this.handleServiceWorkerMessage
      );
    }
    this.initializeColorTheme();
    this.listenToThemeChanges();
    // If user locale is set, use it; otherwise use account locale
    this.setLocale(
      this.uiSettings?.locale || window.chatwootConfig.selectedLocale
    );
  },
  unmounted() {
    window.removeEventListener(
      'tba:open-contact-conversation',
      this.openContactConversationByPhone
    );
    emitter.off(
      BUS_EVENTS.DESKTOP_NOTIFICATION_CLICKED,
      this.openConversationFromNotification
    );
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener(
        'message',
        this.handleServiceWorkerMessage
      );
    }
    if (this.reconnectService) {
      this.reconnectService.disconnect();
    }
  },
  methods: {
    initializeColorTheme() {
      setColorTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);
    },
    listenToThemeChanges() {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.onchange = e => setColorTheme(e.matches);
    },
    async openContactConversationByPhone(event) {
      if (this.phoneLookupInProgress || !this.currentAccountId) return;

      const { phoneNumber } = event.detail || {};
      const normalizedNumber = normalizePhoneNumber(phoneNumber);
      if (!normalizedNumber) return;

      this.phoneLookupInProgress = true;
      try {
        let contact = null;
        const searchTerms = getPhoneNumberSearchTerms(phoneNumber);

        const findContact = async (searchTermIndex, page = 1) => {
          if (searchTermIndex >= searchTerms.length) return null;
          if (page > 5) return findContact(searchTermIndex + 1);

          const {
            data: { payload = [], meta = {} },
          } = await ContactAPI.search(searchTerms[searchTermIndex], page);
          const match = payload.find(
            candidate =>
              normalizePhoneNumber(candidate.phone_number) === normalizedNumber
          );
          if (match) return match;

          return meta.has_more
            ? findContact(searchTermIndex, page + 1)
            : findContact(searchTermIndex + 1);
        };

        contact = await findContact(0);

        if (!contact) {
          const composeEvent = new CustomEvent(
            'tba:compose-phone-contact-whatsapp',
            { detail: { phoneNumber: normalizedNumber } }
          );
          window.dispatchEvent(composeEvent);
          return;
        }

        const { data } = await ContactAPI.getConversations(contact.id);
        const conversation = data.payload?.[0];

        if (!conversation) {
          const composeEvent = new CustomEvent(
            'tba:compose-phone-contact-whatsapp',
            { detail: { contact: camelcaseKeys(contact, { deep: true }) } }
          );
          window.dispatchEvent(composeEvent);
          return;
        }

        await this.router.push({
          name: 'inbox_conversation',
          params: {
            accountId: this.currentAccountId,
            conversation_id: conversation.id,
          },
        });
      } catch {
        useAlert(this.$t('CONTACT_PANEL.PHONE_CONVERSATION_LOOKUP_ERROR'));
      } finally {
        this.phoneLookupInProgress = false;
      }
    },
    async setLocale(locale) {
      if (locale) {
        this.$root.$i18n.locale = await ensureLocale(locale);
      }
    },
    openConversationFromNotification({ conversationId, messageId } = {}) {
      if (!conversationId) return;
      this.router.push({
        name: 'inbox_conversation',
        params: {
          accountId: this.currentAccountId,
          conversation_id: conversationId,
        },
        query: messageId ? { message_id: messageId } : {},
      });
    },
    handleServiceWorkerMessage(event) {
      const { type, url, payload } = event.data || {};
      if (type === 'MESSAGE_SYNC') {
        this.applyPushMessage(payload);
        return;
      }
      if (type !== 'OPEN_CONVERSATION' || !url) return;
      const { pathname, search } = new URL(url, window.location.origin);
      this.router.push(`${pathname}${search}`);
    },
    // The service worker forwards every message push here. The store upserts by
    // id, so a message that also arrived through ActionCable or the catch-up is
    // not duplicated; when the payload was too big it is fetched instead.
    applyPushMessage(payload) {
      applyPushMessageToStore(this.$store, payload);
    },
    async initializeAccount() {
      await this.$store.dispatch('accounts/get');
      this.$store.dispatch('setActiveAccount', {
        accountId: this.currentAccountId,
      });
      const account = this.getAccount(this.currentAccountId);
      const { locale, latest_chatwoot_version: latestChatwootVersion } =
        account;
      const { pubsub_token: pubsubToken } = this.currentUser || {};
      // If user locale is set, use it; otherwise use account locale
      this.setLocale(this.uiSettings?.locale || locale);
      this.latestChatwootVersion = latestChatwootVersion;
      this.actionCable = vueActionCable.init(this.store, pubsubToken);
      window.actionCable = this.actionCable;
      registerSessionTeardown(() => this.actionCable?.blockReconnect());
      this.reconnectService = new ReconnectService(this.store, this.router);
      window.reconnectService = this.reconnectService;

      verifyServiceWorkerExistence(async () => {
        const subscription = await ensurePushSubscription();
        // A subscription alone does not deliver a new message: the server only
        // pushes when a message flag is enabled. Without it, the page must keep
        // raising its own notice while the tab is hidden.
        await this.$store.dispatch('userNotificationSettings/get');
        const pushFlags =
          this.$store.getters['userNotificationSettings/getSelectedPushFlags'];
        setNativePushActive(shouldUseNativePush(subscription, pushFlags));
      });
    },
  },
};
</script>

<template>
  <div
    v-if="!authUIFlags.isFetching"
    id="app"
    class="flex flex-col w-full h-screen min-h-0 bg-n-background"
    :dir="isRTL ? 'rtl' : 'ltr'"
  >
    <PushPermissionBanner />
    <ImpersonationBanner />
    <UpdateBanner :latest-chatwoot-version="latestChatwootVersion" />
    <StatusBanner />
    <template v-if="currentAccountId">
      <PendingEmailVerificationBanner v-if="hideOnOnboardingView" />
      <PaymentPendingBanner v-if="hideOnOnboardingView" />
      <LowBackupCodesBanner v-if="hideOnOnboardingView" />
      <FeatureAnnouncement v-if="hideOnOnboardingView" />
    </template>
    <router-view v-slot="{ Component }">
      <transition name="fade" mode="out-in">
        <component :is="Component" />
      </transition>
    </router-view>
    <WootSnackbarBox />
    <NetworkNotification />
  </div>
  <LoadingState v-else />
</template>

<style lang="scss">
@import './assets/scss/app';

.v-popper--theme-tooltip .v-popper__inner {
  background: black !important;
  font-size: 0.75rem;
  padding: 4px 8px !important;
  border-radius: 6px;
  font-weight: 400;
}

.v-popper--theme-tooltip .v-popper__arrow-container {
  display: none;
}
</style>
