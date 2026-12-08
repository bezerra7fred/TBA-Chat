import { useAssigneeTabs } from '../useAssigneeTabs';

const mocks = vi.hoisted(() => ({
  state: {
    currentUser: { id: 1 },
    accountId: 1,
    stats: {
      mineCount: 2,
      unAssignedCount: 3,
      allCount: 4,
      groupsCount: 9,
    },
  },
}));

vi.mock('dashboard/composables/store', async () => {
  const { ref } = await import('vue');
  return {
    useMapGetter: key => {
      const values = {
        getCurrentUser: mocks.state.currentUser,
        getCurrentAccountId: mocks.state.accountId,
        'conversationStats/getStats': mocks.state.stats,
      };
      return ref(values[key]);
    },
  };
});

vi.mock('dashboard/helper/permissionsHelper', () => ({
  getUserPermissions: () => ({}),
  filterItemsByPermission: items =>
    Object.entries(items).map(([key, value]) => ({ key, ...value })),
}));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: key => key }) }));

describe('useAssigneeTabs', () => {
  it('keeps only the assignment tabs and never adds Groups', () => {
    const tabs = useAssigneeTabs().value;

    expect(tabs.map(tab => tab.key)).toEqual(['me', 'unassigned', 'all']);
    expect(tabs.some(tab => tab.key === 'groups')).toBe(false);
  });

  it('keeps the counts from the conversation stats', () => {
    const tabs = useAssigneeTabs().value;

    expect(tabs.find(tab => tab.key === 'me').count).toBe(2);
    expect(tabs.find(tab => tab.key === 'unassigned').count).toBe(3);
    expect(tabs.find(tab => tab.key === 'all').count).toBe(4);
  });
});
