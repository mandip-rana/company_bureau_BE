const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'commission_participants';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    userId: normalizeId(row.user_id),
    isActive: row.is_active === true,
    createdByUserId: row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function isExplicitlyOptedOut(db, userId) {
  if (!userId) return false;
  const res = await db.query(
    `SELECT 1 FROM ${TABLE} WHERE user_id = $1 AND is_active = false LIMIT 1`,
    [normalizeId(userId)]
  );
  return Boolean(res.rows[0]);
}

async function isActiveParticipant(db, userId) {
  if (!userId) return false;
  const optedOut = await isExplicitlyOptedOut(db, userId);
  if (optedOut) return false;
  const res = await db.query(
    `SELECT 1 FROM ${TABLE} WHERE user_id = $1 AND is_active = true LIMIT 1`,
    [normalizeId(userId)]
  );
  return Boolean(res.rows[0]);
}

/** Users in commission-eligible departments; enrolled by default unless explicitly opted out. */
async function listUsersInEligibleDepartments(db, departmentIds = []) {
  if (!Array.isArray(departmentIds) || !departmentIds.length) return [];
  const res = await db.query(
    `SELECT u.id AS user_id,
            u.email,
            u.first_name,
            u.last_name,
            u.department_id,
            d.name AS department_name,
            CASE
              WHEN cp.user_id IS NULL THEN true
              WHEN cp.is_active = true THEN true
              ELSE false
            END AS participates_in_commission
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     LEFT JOIN ${TABLE} cp ON cp.user_id = u.id
     WHERE u.is_active = true
       AND u.department_id = ANY($1::uuid[])
     ORDER BY u.last_name ASC, u.first_name ASC`,
    [departmentIds.map((id) => normalizeId(id))]
  );
  return res.rows;
}

async function upsertActive(db, userId, createdByUserId = null) {
  const res = await db.query(
    `INSERT INTO ${TABLE} (user_id, is_active, created_by_user_id)
     VALUES ($1, true, $2)
     ON CONFLICT (user_id)
     DO UPDATE SET is_active = true, updated_at = NOW()
     RETURNING *`,
    [normalizeId(userId), createdByUserId != null ? normalizeId(createdByUserId) : null]
  );
  return toRow(res.rows[0]);
}

async function deactivate(db, userId) {
  const uid = normalizeId(userId);
  const res = await db.query(
    `INSERT INTO ${TABLE} (user_id, is_active)
     VALUES ($1, false)
     ON CONFLICT (user_id)
     DO UPDATE SET is_active = false, updated_at = NOW()
     RETURNING *`,
    [uid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listActiveWithUsers(db, { departmentIds = null } = {}) {
  const vals = [];
  let deptFilter = '';
  if (Array.isArray(departmentIds) && departmentIds.length) {
    deptFilter = 'AND u.department_id = ANY($1::uuid[])';
    vals.push(departmentIds.map((id) => normalizeId(id)));
  }

  const res = await db.query(
    `SELECT cp.*, u.email, u.first_name, u.last_name, u.department_id, d.name AS department_name
     FROM ${TABLE} cp
     JOIN users u ON u.id = cp.user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE cp.is_active = true
       AND u.is_active = true
       ${deptFilter}
     ORDER BY u.last_name ASC, u.first_name ASC`,
    vals
  );
  return res.rows;
}

module.exports = {
  toRow,
  isExplicitlyOptedOut,
  isActiveParticipant,
  upsertActive,
  deactivate,
  listActiveWithUsers,
  listUsersInEligibleDepartments,
};
