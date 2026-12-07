import { frontendURL } from 'dashboard/helper/URLHelper';
import {
  ROLES,
  CONVERSATION_PERMISSIONS,
} from 'dashboard/constants/permissions.js';

const TeamsView = () => import('./TeamsView.vue');

// Personal Teams chats of the signed-in user: no route param selects another user.
export const routes = [
  {
    path: frontendURL('accounts/:accountId/teams'),
    name: 'ms_teams_view',
    component: TeamsView,
    meta: {
      permissions: [...ROLES, ...CONVERSATION_PERMISSIONS],
    },
  },
];
