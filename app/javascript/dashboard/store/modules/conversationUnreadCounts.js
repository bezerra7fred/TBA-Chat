import ConversationAPI from '../../api/conversations';
import types from '../mutation-types';

const normalizeCount = count => {
  const parsedCount = Number(count);
  return Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 0;
};

const normalizeCounts = counts => {
  return Object.entries(counts || {}).reduce((result, [id, count]) => {
    const parsedCount = normalizeCount(count);
    if (parsedCount > 0) {
      result[String(id)] = parsedCount;
    }

    return result;
  }, {});
};

const emptyMessageCounts = () => ({
  ready: false,
  all: 0,
  inboxes: {},
  labels: {},
  teams: {},
  mentions: 0,
  participating: 0,
  unattended: 0,
  folders: {},
  groups: 0,
});

// `message_counts: null` means the backend counters are not ready yet. The flag
// is kept apart from the numbers so the sidebar hides the badge instead of
// falling back to conversation counts, which would mix units.
const normalizeMessageCounts = messageCounts => {
  if (!messageCounts || typeof messageCounts !== 'object') {
    return emptyMessageCounts();
  }

  return {
    ready: true,
    all: normalizeCount(messageCounts.all),
    inboxes: normalizeCounts(messageCounts.inboxes),
    labels: normalizeCounts(messageCounts.labels),
    teams: normalizeCounts(messageCounts.teams),
    mentions: normalizeCount(messageCounts.mentions),
    participating: normalizeCount(messageCounts.participating),
    unattended: normalizeCount(messageCounts.unattended),
    folders: normalizeCounts(messageCounts.folders),
    groups: normalizeCount(messageCounts.groups),
  };
};

export const state = {
  allCount: 0,
  inboxes: {},
  labels: {},
  teams: {},
  mentionsCount: 0,
  participatingCount: 0,
  unattendedCount: 0,
  folders: {},
  messageCounts: emptyMessageCounts(),
};

export const getters = {
  getAllUnreadCount($state) {
    return $state.allCount;
  },
  getInboxUnreadCount: $state => inboxId => {
    return $state.inboxes[String(inboxId)] || 0;
  },
  getLabelUnreadCount: $state => labelId => {
    return $state.labels[String(labelId)] || 0;
  },
  getTeamUnreadCount: $state => teamId => {
    return $state.teams[String(teamId)] || 0;
  },
  getMentionsUnreadCount($state) {
    return $state.mentionsCount;
  },
  getParticipatingUnreadCount($state) {
    return $state.participatingCount;
  },
  getUnattendedUnreadCount($state) {
    return $state.unattendedCount;
  },
  getFolderUnreadCount: $state => folderId => {
    return $state.folders[String(folderId)] || 0;
  },
  getInboxUnreadCounts($state) {
    return $state.inboxes;
  },
  getLabelUnreadCounts($state) {
    return $state.labels;
  },
  getTeamUnreadCounts($state) {
    return $state.teams;
  },
  getFolderUnreadCounts($state) {
    return $state.folders;
  },
  // Message counters stay null until the backend snapshot is ready, so callers
  // can hide the badge instead of showing a conversation count by mistake.
  getAllMessageCount($state) {
    return $state.messageCounts.ready ? $state.messageCounts.all : null;
  },
  getInboxMessageCount: $state => inboxId => {
    if (!$state.messageCounts.ready) return null;

    return $state.messageCounts.inboxes[String(inboxId)] || 0;
  },
  getLabelMessageCount: $state => labelId => {
    if (!$state.messageCounts.ready) return null;

    return $state.messageCounts.labels[String(labelId)] || 0;
  },
  getTeamMessageCount: $state => teamId => {
    if (!$state.messageCounts.ready) return null;

    return $state.messageCounts.teams[String(teamId)] || 0;
  },
  getMentionsMessageCount($state) {
    return $state.messageCounts.ready ? $state.messageCounts.mentions : null;
  },
  getParticipatingMessageCount($state) {
    return $state.messageCounts.ready
      ? $state.messageCounts.participating
      : null;
  },
  getUnattendedMessageCount($state) {
    return $state.messageCounts.ready ? $state.messageCounts.unattended : null;
  },
  getFolderMessageCount: $state => folderId => {
    if (!$state.messageCounts.ready) return null;

    return $state.messageCounts.folders[String(folderId)] || 0;
  },
  getGroupsMessageCount($state) {
    return $state.messageCounts.ready ? $state.messageCounts.groups : null;
  },
};

export const actions = {
  get: async function getUnreadCounts({ commit }) {
    try {
      const response = await ConversationAPI.getUnreadCounts();
      commit(types.SET_CONVERSATION_UNREAD_COUNTS, response.data.payload);
    } catch (error) {
      // Ignore errors so the sidebar can continue rendering without badges.
    }
  },
  clear({ commit }) {
    commit(types.SET_CONVERSATION_UNREAD_COUNTS, {});
  },
};

export const mutations = {
  [types.SET_CONVERSATION_UNREAD_COUNTS]($state, payload = {}) {
    $state.allCount = normalizeCount(payload.all_count);
    $state.inboxes = normalizeCounts(payload.inboxes);
    $state.labels = normalizeCounts(payload.labels);
    $state.teams = normalizeCounts(payload.teams);
    $state.mentionsCount = normalizeCount(payload.mentions_count);
    $state.participatingCount = normalizeCount(payload.participating_count);
    $state.unattendedCount = normalizeCount(payload.unattended_count);
    $state.folders = normalizeCounts(payload.folders);
    $state.messageCounts = normalizeMessageCounts(payload.message_counts);
  },
};

export default {
  namespaced: true,
  state,
  getters,
  actions,
  mutations,
};
