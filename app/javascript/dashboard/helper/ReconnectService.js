import { emitter } from 'shared/helpers/mitt';
import { BUS_EVENTS } from 'shared/constants/busEvents';
import { differenceInSeconds } from 'date-fns';
import {
  isAConversationRoute,
  isAInboxViewRoute,
} from 'dashboard/helper/routeHelpers';

const MAX_DISCONNECT_SECONDS = 10800;
const MIN_VISIBILITY_CATCHUP_SECONDS = 30;
const MIN_CATCHUP_WINDOW_SECONDS = 60;
// Events closer than this to the start of a round belong to the same turn
// (cable reconnect + visibility). A later event always gets a new round.
const CATCHUP_MERGE_MS = 100;

class ReconnectService {
  constructor(store, router) {
    this.store = store;
    this.router = router;
    this.disconnectTime = null;
    this.hiddenAt = null;
    this.lastCatchUpAt = null;
    this.catchUpStartedAt = null;
    this.catchUpInFlight = null;
    this.catchUpQueued = false;
    this.lastCatchUpError = null;

    this.setupEventListeners();
  }

  disconnect = () => this.removeEventListeners();

  setupEventListeners = () => {
    window.addEventListener('online', this.handleOnlineEvent);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    emitter.on(BUS_EVENTS.WEBSOCKET_RECONNECT, this.onReconnect);
    emitter.on(BUS_EVENTS.WEBSOCKET_DISCONNECT, this.onDisconnect);
  };

  removeEventListeners = () => {
    window.removeEventListener('online', this.handleOnlineEvent);
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    );
    emitter.off(BUS_EVENTS.WEBSOCKET_RECONNECT, this.onReconnect);
    emitter.off(BUS_EVENTS.WEBSOCKET_DISCONNECT, this.onDisconnect);
  };

  getSecondsSinceDisconnect = () =>
    this.disconnectTime
      ? Math.max(differenceInSeconds(new Date(), this.disconnectTime), 0)
      : 0;

  // Only ask the server for rows that could have changed since the last catch-up.
  getCatchUpWindowSeconds = () => {
    const reference = this.disconnectTime || this.lastCatchUpAt;
    const seconds = reference
      ? differenceInSeconds(new Date(), reference)
      : MIN_CATCHUP_WINDOW_SECONDS;
    return Math.min(
      Math.max(seconds, MIN_CATCHUP_WINDOW_SECONDS),
      MAX_DISCONNECT_SECONDS
    );
  };

  // Force reload if the user is disconnected for more than 3 hours
  handleOnlineEvent = async () => {
    if (this.getSecondsSinceDisconnect() >= MAX_DISCONNECT_SECONDS) {
      window.location.reload();
      return;
    }
    await this.setConversationLastMessageId();
    this.runCatchUp();
  };

  handleVisibilityChange = async () => {
    if (document.hidden) {
      this.hiddenAt = new Date();
      return;
    }

    const hiddenSeconds = this.hiddenAt
      ? Math.max(differenceInSeconds(new Date(), this.hiddenAt), 0)
      : 0;
    this.hiddenAt = null;

    if (hiddenSeconds < MIN_VISIBILITY_CATCHUP_SECONDS) return;

    await this.setConversationLastMessageId();
    this.runCatchUp();
  };

  fetchConversations = async () => {
    const updatedWithin = this.getCatchUpWindowSeconds();
    await this.store.dispatch('updateChatListFilters', {
      page: 1,
      updatedWithin,
    });
    try {
      // Merge only the changed rows instead of replacing the whole list.
      await this.store.dispatch('fetchAllConversations', {
        replaceExisting: false,
      });
    } finally {
      await this.store.dispatch('updateChatListFilters', {
        page: 1,
        updatedWithin: null,
      });
    }
  };

  fetchFilteredOrSavedConversations = async queryData => {
    try {
      await this.store.dispatch('fetchFilteredConversations', {
        queryData,
        page: 1,
        replaceExisting: true,
      });
    } catch (error) {
      // Ignore error, reconnect flow should continue
    }
  };

  fetchConversationsOnReconnect = async () => {
    const {
      getAppliedConversationFiltersQuery,
      'customViews/getActiveConversationFolder': activeFolder,
    } = this.store.getters;
    const query = getAppliedConversationFiltersQuery?.payload?.length
      ? getAppliedConversationFiltersQuery
      : activeFolder?.query;
    if (query) {
      await this.fetchFilteredOrSavedConversations(query);
    } else {
      await this.fetchConversations();
    }
  };

  refreshActiveConversationOnReconnect = async () => {
    const { conversation_id: conversationId } =
      this.router.currentRoute.value.params;
    if (conversationId) {
      await this.store.dispatch('getConversation', Number(conversationId));
      await this.store.dispatch('syncActiveConversationMessages', {
        conversationId: Number(conversationId),
      });
    }
  };

  fetchNotificationsOnReconnect = async filter => {
    await this.store.dispatch('notifications/index', { ...filter, page: 1 });
  };

  revalidateCaches = async () => {
    const { label, inbox, team } = await this.store.dispatch(
      'accounts/getCacheKeys'
    );
    await Promise.all([
      this.store.dispatch('labels/revalidate', { newKey: label }),
      this.store.dispatch('inboxes/revalidate', { newKey: inbox }),
      this.store.dispatch('teams/revalidate', { newKey: team }),
    ]);
  };

  handleRouteSpecificFetch = async () => {
    const currentRoute = this.router.currentRoute.value.name;
    if (isAConversationRoute(currentRoute, true)) {
      await this.fetchConversationsOnReconnect();
      await this.refreshActiveConversationOnReconnect();
    } else if (isAInboxViewRoute(currentRoute, true)) {
      await this.fetchNotificationsOnReconnect(
        this.store.getters['notifications/getNotificationFilters']
      );
    }
  };

  setConversationLastMessageId = async () => {
    const { conversation_id: conversationId } =
      this.router.currentRoute.value.params;
    if (conversationId) {
      await this.store.dispatch('setConversationLastMessageId', {
        conversationId: Number(conversationId),
      });
    }
  };

  onDisconnect = () => {
    this.disconnectTime = new Date();
    this.setConversationLastMessageId();
  };

  // A reconnect and a visibility change can arrive together; run one round
  // while in flight. An event after the round finishes always starts a new
  // one, so a message that arrives later is never suppressed.
  runCatchUp = () => {
    if (this.catchUpInFlight) {
      if (Date.now() - this.catchUpStartedAt > CATCHUP_MERGE_MS) {
        this.catchUpQueued = true;
      }
      return this.catchUpInFlight;
    }

    this.catchUpStartedAt = Date.now();
    this.catchUpInFlight = this.performCatchUp().finally(() => {
      this.catchUpInFlight = null;
      if (this.catchUpQueued) {
        this.catchUpQueued = false;
        this.runCatchUp();
      }
    });
    return this.catchUpInFlight;
  };

  performCatchUp = async () => {
    try {
      // A billing change while the cable was down loses its account.billing_updated
      // broadcast, and the focus listener never fires if the tab stayed focused.
      await this.store.dispatch('accounts/get', { silent: true });
      await this.handleRouteSpecificFetch();
      await this.revalidateCaches();
      this.disconnectTime = null;
    } catch (error) {
      // Keep the previous disconnect time so the next trigger retries a wider
      // window instead of leaving the app stuck in "reconnecting".
      this.lastCatchUpError = error;
    } finally {
      this.lastCatchUpAt = new Date();
      emitter.emit(BUS_EVENTS.WEBSOCKET_RECONNECT_COMPLETED);
    }
  };

  onReconnect = () => this.runCatchUp();
}

export default ReconnectService;
