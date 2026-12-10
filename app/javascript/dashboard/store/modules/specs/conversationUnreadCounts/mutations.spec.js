import types from '../../../mutation-types';
import { mutations } from '../../conversationUnreadCounts';

const emptyMessageCounts = {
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
};

describe('#mutations', () => {
  describe('#SET_CONVERSATION_UNREAD_COUNTS', () => {
    it('normalizes unread count payload', () => {
      const state = {
        allCount: 0,
        inboxes: {},
        labels: {},
        teams: {},
        mentionsCount: 0,
        participatingCount: 0,
        unattendedCount: 0,
        folders: {},
        messageCounts: emptyMessageCounts,
      };

      mutations[types.SET_CONVERSATION_UNREAD_COUNTS](state, {
        all_count: '3',
        inboxes: {
          1: '2',
          2: 0,
          3: 'invalid',
        },
        labels: {
          4: 5,
          5: -1,
        },
        teams: {
          6: '7',
          7: 0,
        },
        mentions_count: '8',
        participating_count: 9,
        unattended_count: 0,
        folders: {
          10: '11',
          12: -1,
        },
      });

      expect(state).toEqual({
        allCount: 3,
        inboxes: { 1: 2 },
        labels: { 4: 5 },
        teams: { 6: 7 },
        mentionsCount: 8,
        participatingCount: 9,
        unattendedCount: 0,
        folders: { 10: 11 },
        messageCounts: emptyMessageCounts,
      });
    });

    it('clears counts when payload is empty', () => {
      const state = {
        allCount: 2,
        inboxes: { 1: 2 },
        labels: { 4: 5 },
        teams: { 6: 7 },
        mentionsCount: 8,
        participatingCount: 9,
        unattendedCount: 10,
        folders: { 11: 12 },
        messageCounts: {
          ready: true,
          all: 3,
          inboxes: { 1: 3 },
          labels: { 4: 3 },
          teams: { 6: 3 },
          mentions: 3,
          participating: 3,
          unattended: 3,
          folders: { 11: 3 },
        },
      };

      mutations[types.SET_CONVERSATION_UNREAD_COUNTS](state, {});

      expect(state).toEqual({
        allCount: 0,
        inboxes: {},
        labels: {},
        teams: {},
        mentionsCount: 0,
        participatingCount: 0,
        unattendedCount: 0,
        folders: {},
        messageCounts: emptyMessageCounts,
      });
    });

    it('normalizes invalid aggregate counts to zero', () => {
      const state = {
        allCount: 2,
        inboxes: {},
        labels: {},
        teams: {},
        mentionsCount: 2,
        participatingCount: 3,
        unattendedCount: 4,
        folders: {},
        messageCounts: emptyMessageCounts,
      };

      mutations[types.SET_CONVERSATION_UNREAD_COUNTS](state, {
        all_count: 'invalid',
        mentions_count: 'invalid',
        participating_count: -1,
        unattended_count: 0,
      });

      expect(state.allCount).toBe(0);
      expect(state.mentionsCount).toBe(0);
      expect(state.participatingCount).toBe(0);
      expect(state.unattendedCount).toBe(0);
    });

    it('keeps message counters apart and normalizes them when present', () => {
      const state = {
        allCount: 0,
        inboxes: {},
        labels: {},
        teams: {},
        mentionsCount: 0,
        participatingCount: 0,
        unattendedCount: 0,
        folders: {},
        messageCounts: emptyMessageCounts,
      };

      mutations[types.SET_CONVERSATION_UNREAD_COUNTS](state, {
        all_count: 3,
        message_counts: {
          all: '6',
          inboxes: { 1: '6', 2: 0 },
          labels: { 4: 5 },
          teams: { 6: '5' },
          mentions: '2',
          participating: 3,
          unattended: 4,
          folders: { 10: '6' },
          groups: '7',
        },
      });

      expect(state.allCount).toBe(3);
      expect(state.messageCounts).toEqual({
        ready: true,
        all: 6,
        inboxes: { 1: 6 },
        labels: { 4: 5 },
        teams: { 6: 5 },
        mentions: 2,
        participating: 3,
        unattended: 4,
        folders: { 10: 6 },
        groups: 7,
      });
    });

    it('marks message counters as not ready when the payload is null', () => {
      const state = {
        allCount: 3,
        inboxes: {},
        labels: {},
        teams: {},
        mentionsCount: 0,
        participatingCount: 0,
        unattendedCount: 0,
        folders: {},
        messageCounts: { ready: true, all: 6 },
      };

      mutations[types.SET_CONVERSATION_UNREAD_COUNTS](state, {
        all_count: 3,
        message_counts: null,
      });

      expect(state.messageCounts).toEqual(emptyMessageCounts);
    });
  });
});
