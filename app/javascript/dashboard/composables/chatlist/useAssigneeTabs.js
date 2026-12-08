import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useMapGetter } from 'dashboard/composables/store';
import {
  getUserPermissions,
  filterItemsByPermission,
} from 'dashboard/helper/permissionsHelper';
import { ASSIGNEE_TYPE_TAB_PERMISSIONS } from 'dashboard/constants/permissions';

// The list and its empty state must use the same permitted tabs and counts.
export function useAssigneeTabs() {
  const { t } = useI18n();
  const currentUser = useMapGetter('getCurrentUser');
  const currentAccountId = useMapGetter('getCurrentAccountId');
  const stats = useMapGetter('conversationStats/getStats');

  return computed(() => {
    const permissions = getUserPermissions(
      currentUser.value,
      currentAccountId.value
    );
    const items = filterItemsByPermission(
      ASSIGNEE_TYPE_TAB_PERMISSIONS,
      permissions,
      item => item.permissions
    ).map(({ key, count }) => ({
      key,
      name: t(`CHAT_LIST.ASSIGNEE_TYPE_TABS.${key}`),
      count: stats.value[count] || 0,
    }));
    const groups = {
      key: 'groups',
      name: t('CHAT_LIST.ASSIGNEE_TYPE_TABS.groups'),
      count: stats.value.groupsCount || 0,
    };
    const [first, ...rest] = items;
    return first ? [first, groups, ...rest] : [groups];
  });
}
