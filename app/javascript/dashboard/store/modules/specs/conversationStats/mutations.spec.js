import types from '../../../mutation-types';
import { mutations } from '../../conversationStats';

describe('#mutations', () => {
  describe('#SET_CONV_TAB_META', () => {
    it('set conversation stats correctly', () => {
      const state = {};
      mutations[types.SET_CONV_TAB_META](state, {
        mine_count: 1,
        unassigned_count: 1,
        all_count: 2,
      });
      expect(state).toEqual({
        mineCount: 1,
        unAssignedCount: 1,
        allCount: 2,
        groupsCount: 0,
        updatedOn: expect.any(Date),
      });
    });

    it('stores the group counter used by the Groups tab', () => {
      const state = {};
      mutations[types.SET_CONV_TAB_META](state, {
        mine_count: 1,
        unassigned_count: 3,
        all_count: 2,
        groups_count: 2,
      });
      expect(state).toEqual({
        mineCount: 1,
        unAssignedCount: 3,
        allCount: 2,
        groupsCount: 2,
        updatedOn: expect.any(Date),
      });
    });
  });
});
