const { query, pool } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'roles';
const PERM_TABLE = 'role_permissions';
const USER_ROLES_TABLE = 'user_roles';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    name: row.name,
    description: row.description ?? null,
    priority: row.priority != null ? Number(row.priority) : 100,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPermRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    roleId: row.role_id,
    sectionId: row.section_id,
    sectionKey: row.section_key,
    sectionName: row.section_name,
    canView: row.can_view === true,
    canCreate: row.can_create === true,
    canEdit: row.can_edit === true,
    canDelete: row.can_delete === true,
  };
}

async function list() {
  const res = await query(
    `SELECT id, name, description, priority, created_at, updated_at FROM ${TABLE} ORDER BY priority ASC, name ASC`
  );
  return res.rows.map(toRow);
}

async function findById(id) {
  const res = await query(
    `SELECT id, name, description, priority, created_at, updated_at FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByName(name) {
  const res = await query(
    `SELECT id, name, description, priority, created_at, updated_at FROM ${TABLE} WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
    [name]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(clientOrPool, data) {
  const client = clientOrPool;
  const priority = data.priority != null ? Number(data.priority) : 100;
  const res = await client.query(
    `INSERT INTO ${TABLE} (name, description, priority)
     VALUES ($1, $2, $3)
     RETURNING id, name, description, priority, created_at, updated_at`,
    [
      data.name?.trim() ?? '',
      data.description?.trim() || null,
      priority,
    ]
  );
  return toRow(res.rows[0]);
}

async function update(clientOrPool, id, data) {
  const client = clientOrPool;
  const updates = [];
  const params = [id];
  let idx = 2;
  if (data.name !== undefined) {
    updates.push(`name = $${idx}`);
    params.push(data.name?.trim() ?? '');
    idx++;
  }
  if (data.description !== undefined) {
    updates.push(`description = $${idx}`);
    params.push(data.description?.trim() || null);
    idx++;
  }
  if (data.priority !== undefined) {
    updates.push(`priority = $${idx}`);
    params.push(Number(data.priority));
    idx++;
  }
  if (updates.length === 0) return findById(id);
  updates.push('updated_at = now()');
  const res = await client.query(
    `UPDATE ${TABLE} SET ${updates.join(', ')} WHERE id = $1 RETURNING id, name, description, priority, created_at, updated_at`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deleteById(clientOrPool, id) {
  const client = clientOrPool;
  const roleId = normalizeId(id);
  await client.query(`DELETE FROM ${PERM_TABLE} WHERE role_id = $1`, [roleId]);
  await client.query(`DELETE FROM ${USER_ROLES_TABLE} WHERE role_id = $1`, [roleId]);
  const res = await client.query(`DELETE FROM ${TABLE} WHERE id = $1 RETURNING id`, [roleId]);
  return res.rowCount > 0;
}

/** Get permissions for a role (join sections for key/name). */
async function getPermissionsForRole(roleId) {
  const res = await query(
    `SELECT rp.id, rp.role_id, rp.section_id, s.key AS section_key, s.name AS section_name,
            rp.can_view, rp.can_create, rp.can_edit, rp.can_delete
     FROM ${PERM_TABLE} rp
     JOIN sections s ON s.id = rp.section_id
     WHERE rp.role_id = $1
     ORDER BY s.name`,
    [roleId]
  );
  return res.rows.map(toPermRow);
}

/** Replace all permissions for a role. permissions = [{ sectionId, canView, canCreate, canEdit, canDelete }] */
async function setPermissionsForRole(clientOrPool, roleId, permissions) {
  const client = clientOrPool;
  await client.query(`DELETE FROM ${PERM_TABLE} WHERE role_id = $1`, [roleId]);
  if (!permissions || permissions.length === 0) return [];
  const inserted = [];
  for (const p of permissions) {
    const sectionId = p.section_id ?? p.sectionId;
    if (!sectionId) continue;
    const res = await client.query(
      `INSERT INTO ${PERM_TABLE} (role_id, section_id, can_view, can_create, can_edit, can_delete)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, role_id, section_id, can_view, can_create, can_edit, can_delete`,
      [
        roleId,
        sectionId,
        p.can_view === true || p.canView === true,
        p.can_create === true || p.canCreate === true,
        p.can_edit === true || p.canEdit === true,
        p.can_delete === true || p.canDelete === true,
      ]
    );
    inserted.push(res.rows[0]);
  }
  return inserted;
}

/** Get role IDs for a user. */
async function getRoleIdsByUserId(userId) {
  const res = await query(
    `SELECT role_id FROM ${USER_ROLES_TABLE} WHERE user_id = $1`,
    [userId]
  );
  return res.rows.map((r) => normalizeId(r.role_id));
}

/** Set user's roles (replaces existing). roleIds are UUID strings. */
async function setUserRoles(clientOrPool, userId, roleIds) {
  const client = clientOrPool;
  const uid = normalizeId(userId);
  await client.query(`DELETE FROM ${USER_ROLES_TABLE} WHERE user_id = $1`, [uid]);
  if (!roleIds || roleIds.length === 0) return;
  const seen = new Set();
  for (const roleId of roleIds) {
    const rid = normalizeId(roleId);
    if (!rid || seen.has(rid)) continue;
    seen.add(rid);
    await client.query(`INSERT INTO ${USER_ROLES_TABLE} (user_id, role_id) VALUES ($1, $2)`, [
      uid,
      rid,
    ]);
  }
}

const ACTION_COLUMN = { view: 'can_view', create: 'can_create', edit: 'can_edit', delete: 'can_delete' };

/**
 * Check if user has permission for a section and action (view, create, edit, delete).
 * Uses role_permissions via user_roles. Returns true if any of the user's roles grants the permission.
 */
async function userCan(userId, sectionKey, action) {
  const col = ACTION_COLUMN[action];
  if (!col) return false;
  const res = await query(
    `SELECT 1 FROM ${USER_ROLES_TABLE} ur
     JOIN ${PERM_TABLE} rp ON rp.role_id = ur.role_id
     JOIN sections s ON s.id = rp.section_id
     WHERE ur.user_id = $1 AND s.key = $2 AND rp.${col} = true
     LIMIT 1`,
    [userId, sectionKey]
  );
  return res.rows.length > 0;
}

module.exports = {
  toRow,
  toPermRow,
  list,
  findById,
  findByName,
  create,
  update,
  deleteById,
  getPermissionsForRole,
  setPermissionsForRole,
  getRoleIdsByUserId,
  setUserRoles,
  userCan,
};
