const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const roleRepo = require('../../database/repositories/role.repository');
const constants = require('../../shared/constants');
const { pool } = require('../../config/database');

const VALID_ACTIONS = ['view', 'create', 'edit', 'delete'];

/**
 * Check if a user has permission for a section and action.
 * @param {number} userId - User id
 * @param {string} sectionKey - Section key (e.g. 'notifications', 'products', 'leads')
 * @param {string} action - One of 'view', 'create', 'edit', 'delete'
 * @returns {Promise<boolean>}
 */
async function can(userId, sectionKey, action) {
  if (!userId || !sectionKey || !action) return false;
  const normalizedAction = String(action).toLowerCase();
  if (!VALID_ACTIONS.includes(normalizedAction)) return false;

  return roleRepo.userCan(userId, sectionKey, normalizedAction);
}

/**
 * Check if the user's JWT role is admin (legacy). Admins bypass permission checks.
 * @param {string} role - req.user.role from JWT
 */
function isAdminRole(role) {
  return role === constants.ROLES.ADMIN;
}

/**
 * Resolve whether user is allowed: admin always allowed, else check role_permissions.
 * @param {number} userId
 * @param {string} role - req.user.role (from JWT)
 * @param {string} sectionKey
 * @param {string} action
 * @returns {Promise<boolean>}
 */
async function canAccess(userId, role, sectionKey, action) {
  if (isAdminRole(role)) return true;
  return can(userId, sectionKey, action);
}

function normalizeRoleIds(roleIds) {
  if (!Array.isArray(roleIds)) return [];
  return normalizeIds(roleIds);
}

/**
 * Return permissions matrix for a set of role IDs.
 * Shape: [{ id, key, name, can_view, can_create, can_edit, can_delete }]
 * Logic: if any role grants a permission for a section => true (BOOL_OR).
 */
async function getPermissionsMatrixForRoleIds(roleIds) {
  const ids = normalizeRoleIds(roleIds);
  const sql = `
    SELECT
      s.id,
      s.key,
      s.name,
      COALESCE(BOOL_OR(rp.can_view), false)   AS can_view,
      COALESCE(BOOL_OR(rp.can_create), false) AS can_create,
      COALESCE(BOOL_OR(rp.can_edit), false)   AS can_edit,
      COALESCE(BOOL_OR(rp.can_delete), false) AS can_delete
    FROM sections s
    LEFT JOIN role_permissions rp
      ON rp.section_id = s.id
      AND rp.role_id = ANY($1::uuid[])
    GROUP BY s.id, s.key, s.name
    ORDER BY s.id ASC
  `;
  const { rows } = await pool.query(sql, [ids]);
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    can_view: r.can_view === true,
    can_create: r.can_create === true,
    can_edit: r.can_edit === true,
    can_delete: r.can_delete === true,
  }));
}

/**
 * Return permissions matrix for a user (via user_roles -> role_permissions).
 */
async function getPermissionsMatrixForUserId(userId) {
  const uid = normalizeId(userId);
  if (!uid || !isValidId(uid)) return [];
  const sql = `
    SELECT
      s.id,
      s.key,
      s.name,
      COALESCE(BOOL_OR(rp.can_view), false)   AS can_view,
      COALESCE(BOOL_OR(rp.can_create), false) AS can_create,
      COALESCE(BOOL_OR(rp.can_edit), false)   AS can_edit,
      COALESCE(BOOL_OR(rp.can_delete), false) AS can_delete
    FROM sections s
    LEFT JOIN user_roles ur ON ur.user_id = $1
    LEFT JOIN role_permissions rp
      ON rp.section_id = s.id
      AND rp.role_id = ur.role_id
    GROUP BY s.id, s.key, s.name
    ORDER BY s.id ASC
  `;
  const { rows } = await pool.query(sql, [uid]);
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    can_view: r.can_view === true,
    can_create: r.can_create === true,
    can_edit: r.can_edit === true,
    can_delete: r.can_delete === true,
  }));
}

module.exports = {
  can,
  canAccess,
  isAdminRole,
  VALID_ACTIONS,
  getPermissionsMatrixForRoleIds,
  getPermissionsMatrixForUserId,
};
