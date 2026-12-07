import { frontendURL } from 'dashboard/helper/URLHelper';
import {
  ROLES,
  CONVERSATION_PERMISSIONS,
} from 'dashboard/constants/permissions.js';

const EmailView = () => import('./EmailView.vue');

// Personal mailbox of the signed-in user: no route param selects another user.
export const routes = [
  {
    path: frontendURL('accounts/:accountId/email'),
    name: 'email_view',
    component: EmailView,
    meta: {
      permissions: [...ROLES, ...CONVERSATION_PERMISSIONS],
    },
  },
];
