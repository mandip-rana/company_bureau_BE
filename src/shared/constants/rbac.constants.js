/**
 * RBAC section keys (from `sections.key`).
 *
 * IMPORTANT:
 * - Keep values as strings because middleware expects `sectionKey` (e.g. 'leads').
 * - Use `RBAC_SECTION_META` when you need {id, key, name}.
 */
const RBAC_SECTIONS = Object.freeze({
  DASHBOARD: 'dashboard',
  NOTIFICATIONS: 'notifications',
  TASKS: 'tasks',
  LEADS: 'leads',
  CLIENTS: 'clients',
  ORDERS: 'orders',
  EMAILS: 'emails',
  CALLS: 'calls',
  USERS: 'users',
  SETTINGS: 'settings',
  SERVICES: 'services',
  CATALOG_SERVICES: 'products',
  SYSTEM_LOGS: 'system_logs',
  COMMISSION_ADMIN: 'commission_admin',
});

/**
 * Section metadata matching the `sections` table: { id, key, name }.
 * Keyed by sectionKey for easy lookups.
 */
const RBAC_SECTION_META = Object.freeze({
  [RBAC_SECTIONS.NOTIFICATIONS]: { id: 2, key: 'notifications', name: 'Notifications' },
  [RBAC_SECTIONS.TASKS]: { id: 3, key: 'tasks', name: 'Tasks' },
  [RBAC_SECTIONS.LEADS]: { id: 4, key: 'leads', name: 'Leads' },
  [RBAC_SECTIONS.CLIENTS]: { id: 5, key: 'clients', name: 'Clients' },
  [RBAC_SECTIONS.ORDERS]: { id: 6, key: 'orders', name: 'Orders' },
  [RBAC_SECTIONS.EMAILS]: { id: 7, key: 'emails', name: 'Emails' },
  [RBAC_SECTIONS.CALLS]: { id: 8, key: 'calls', name: 'Calls' },
  [RBAC_SECTIONS.USERS]: { id: 9, key: 'users', name: 'User Management' },
  [RBAC_SECTIONS.SETTINGS]: { id: 10, key: 'settings', name: 'Settings' },
  [RBAC_SECTIONS.SERVICES]: { id: 11, key: 'services', name: 'Services' },
  [RBAC_SECTIONS.DASHBOARD]: { id: 1, key: 'dashboard', name: 'Dashboard' },
});

const RBAC_ACTIONS = Object.freeze({
  VIEW: 'can_view',
  CREATE: 'can_create',
  EDIT: 'can_edit',
  DELETE: 'can_delete',
});

module.exports = {
  RBAC_SECTIONS,
  RBAC_SECTION_META,
  RBAC_ACTIONS,
};
