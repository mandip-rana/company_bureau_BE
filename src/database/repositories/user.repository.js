const {
  normalizeId,
  normalizeIds,
  normalizeIdsFromInput,
  parseOptionalId,
  parseRouteId,
  requireId,
  idKey,
  isValidId,
  isPresentId,
  sameId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util.js');
const { query } = require('../index');
const constants = require('../../shared/constants');

const USER_COLS =
  'id, email, password_hash, role, first_name, last_name, is_active, department_id, profile_image_url, phone_country_code, phone_number, created_at, updated_at';
const USER_COLS_NO_PASSWORD =
  'id, email, role, first_name, last_name, is_active, department_id, profile_image_url, phone_country_code, phone_number, created_at, updated_at';

function toUser(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    email: row.email,
    role: row.role,
    first_name: row.first_name,
    last_name: row.last_name,
    isActive: row.is_active,
    departmentId:
      row.department_id != null
        ? parseOptionalId(row.department_id) ?? row.department_id
        : null,
    profileImageUrl: row.profile_image_url ?? null,
    phoneCountryCode: row.phone_country_code ?? null,
    phoneNumber: row.phone_number ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findByEmail(email) {
  const res = await query(
    `SELECT ${USER_COLS} FROM users WHERE email = $1`,
    [email]
  );
  return res.rows[0] || null;
}

/** Case-insensitive email lookup (forgot-password and similar flows). */
async function findByEmailIgnoreCase(email) {
  const trimmed = String(email || '').trim();
  if (!trimmed) return null;
  const res = await query(
    `SELECT ${USER_COLS} FROM users WHERE LOWER(TRIM(email)) = LOWER($1)`,
    [trimmed]
  );
  return res.rows[0] || null;
}

async function findById(id) {
  const res = await query(
    `SELECT ${USER_COLS_NO_PASSWORD} FROM users WHERE id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function create({
  email,
  passwordHash,
  role = constants.ROLES.CUSTOMER,
  first_name,
  last_name,
  department_id,
  profile_image_url,
  phone_country_code,
  phone_number,
}) {
  const res = await query(
    `INSERT INTO users (email, password_hash, role, first_name, last_name, department_id, profile_image_url, phone_country_code, phone_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING ${USER_COLS_NO_PASSWORD}`,
    [
      email,
      passwordHash,
      role,
      first_name || null,
      last_name || null,
      department_id ?? null,
      profile_image_url ?? null,
      phone_country_code ?? null,
      phone_number ?? null,
    ]
  );
  return toUser(res.rows[0]);
}

/** Create user with explicit client (e.g. in transaction). Returns created user row (with password_hash in row). */
async function createWithClient(client, data) {
  const res = await client.query(
    `INSERT INTO users (email, password_hash, role, first_name, last_name, department_id, profile_image_url, phone_country_code, phone_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, email, role, first_name, last_name, is_active, department_id, profile_image_url, phone_country_code, phone_number, created_at, updated_at`,
    [
      data.email,
      data.passwordHash,
      data.role ?? constants.ROLES.CUSTOMER,
      data.first_name ?? data.firstName ?? null,
      data.last_name ?? data.lastName ?? null,
      data.department_id ?? data.departmentId ?? null,
      data.profile_image_url ?? data.profileImageUrl ?? null,
      data.phone_country_code ?? data.phoneCountryCode ?? null,
      data.phone_number ?? data.phoneNumber ?? null,
    ]
  );
  return res.rows[0];
}

/** Update user by id. data can include first_name, last_name, email, role, is_active, department_id, profile_image_url, phone_country_code, phone_number. */
async function update(userId, data) {
  const allowed = [
    'first_name',
    'last_name',
    'email',
    'role',
    'is_active',
    'department_id',
    'profile_image_url',
    'phone_country_code',
    'phone_number',
  ];
  const updates = [];
  const params = [];
  let idx = 1;
  for (const key of allowed) {
    if (data[key] === undefined) continue;
    if (key === 'role' && (data[key] === null || data[key] === '')) continue;
    updates.push(`${key} = $${idx}`);
    if (key === 'is_active') params.push(!!data[key]);
    else if (key === 'department_id') params.push(data[key] != null ? data[key] : null);
    else params.push(data[key] ?? null);
    idx++;
  }
  if (updates.length === 0) return findById(userId);
  params.push(userId);
  const res = await query(
    `UPDATE users SET ${updates.join(', ')}, updated_at = now() WHERE id = $${idx} RETURNING ${USER_COLS_NO_PASSWORD}`,
    params
  );
  return res.rows[0] ? toUser(res.rows[0]) : null;
}

async function updateUpdatedAt(userId) {
  await query('UPDATE users SET updated_at = now() WHERE id = $1', [userId]);
}

/** Update user password (e.g. set-password flow). Only updates password_hash and updated_at. */
async function updatePassword(userId, passwordHash) {
  const res = await query(
    'UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1 RETURNING id',
    [userId, passwordHash]
  );
  return res.rowCount > 0;
}

async function list() {
  const res = await query(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.is_active,
            u.department_id, u.profile_image_url, u.phone_country_code, u.phone_number, u.created_at, u.updated_at,
            d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     ORDER BY u.created_at DESC`
  );
  return res.rows.map((row) => {
    const u = toUser(row);
    u.departmentName = row.department_name ?? null;
    return u;
  });
}

function parseDepartmentFilterValue(value) {
  if (value == null || value === '') return null;
  return parseOptionalId(value);
}

/** Role filter: role_ids array and/or role_id (UUID). */
function normalizeRoleIdsFromFilters(filters) {
  const ids = normalizeIdsFromInput(filters.role_ids);
  const single = parseOptionalId(filters.role_id);
  if (single) ids.push(single);
  return [...new Set(ids)];
}

async function attachRolesAndDepartmentToRows(rows) {
  if (!rows || rows.length === 0) return [];
  const userIds = rows.map((r) => r.id);
  const roleRows = await query(
    `SELECT ur.user_id, r.id AS role_id, r.name AS role_name
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ANY($1::uuid[])`,
    [userIds]
  );
  const rolesByUser = new Map();
  for (const rr of roleRows.rows) {
    if (!rolesByUser.has(rr.user_id)) rolesByUser.set(rr.user_id, []);
    rolesByUser.get(rr.user_id).push({ id: rr.role_id, name: rr.role_name });
  }
  return rows.map((row) => {
    const u = toUser(row);
    u.departmentName = row.department_name ?? null;
    u.roles = rolesByUser.get(row.id) ?? [];
    return u;
  });
}

/**
 * Active agent user ids in stable order (for round-robin lead assignment).
 * @returns {Promise<number[]>}
 */
async function findActiveAgentIdsForAssignment() {
  const res = await query(
    `SELECT DISTINCT u.id
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.is_active = true
       AND (
         LOWER(TRIM(u.role)) = 'agent'
         OR LOWER(TRIM(r.name)) = 'agent'
       )
     ORDER BY u.id ASC`
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/** Batch fetch users by ids. Returns array of toUser(row). */
async function findByIds(ids) {
  if (!ids || ids.length === 0) return [];
  const res = await query(
    `SELECT ${USER_COLS_NO_PASSWORD} FROM users WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  return res.rows.map((row) => toUser(row));
}

/** Same as findByIds for use inside a transaction. */
async function findByIdsWithClient(client, ids) {
  if (!ids || ids.length === 0) return [];
  const res = await client.query(
    `SELECT ${USER_COLS_NO_PASSWORD} FROM users WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  return res.rows.map((row) => toUser(row));
}

/** List users for management UI with optional filters. Returns users with departmentName and roles[]. */
async function listForManagement(filters = {}) {
  const conditions = [];
  const params = [];
  let idx = 1;
  const departmentFilter = parseDepartmentFilterValue(filters.department_id);
  if (departmentFilter != null) {
    conditions.push(`u.department_id = $${idx}`);
    params.push(departmentFilter);
    idx++;
  }
  const roleIdsFilter = normalizeRoleIdsFromFilters(filters);
  if (roleIdsFilter.length > 0) {
    conditions.push(
      `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = ANY($${idx}::uuid[]))`
    );
    params.push(roleIdsFilter);
    idx++;
  }
  if (filters.status !== undefined) {
    if (filters.status === 'active') {
      conditions.push('u.is_active = true');
    } else if (filters.status === 'inactive') {
      conditions.push('u.is_active = false');
    }
  }
  if (filters.search) {
    const raw = String(filters.search).trim();
    const tokens = raw.split(/\s+/).filter(Boolean);
    if (tokens.length > 0) {
      for (const tok of tokens) {
        conditions.push(`(
          u.first_name ILIKE $${idx} OR u.last_name ILIKE $${idx} OR u.email ILIKE $${idx}
          OR COALESCE(u.phone_number, '') ILIKE $${idx}
          OR COALESCE(d.name, '') ILIKE $${idx}
          OR EXISTS (
            SELECT 1 FROM user_roles ur2
            JOIN roles r2 ON r2.id = ur2.role_id
            WHERE ur2.user_id = u.id AND r2.name ILIKE $${idx}
          )
        )`);
        params.push(`%${tok}%`);
        idx++;
      }
    }
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.is_active,
            u.department_id, u.profile_image_url, u.phone_country_code, u.phone_number, u.created_at, u.updated_at,
            d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     ${where}
     ORDER BY u.created_at DESC`,
    params
  );
  return attachRolesAndDepartmentToRows(res.rows);
}

/**
 * Paginated user search (admin): department_id, role_ids, status, created_at period, fuzzy multi-token search.
 */
async function searchUsers(filters = {}, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const conditions = [];
  const params = [];
  let idx = 1;

  const departmentSearch = parseDepartmentFilterValue(filters.department_id);
  if (departmentSearch != null) {
    conditions.push(`u.department_id = $${idx}`);
    params.push(departmentSearch);
    idx++;
  }
  const roleIdsSearch = normalizeRoleIdsFromFilters(filters);
  if (roleIdsSearch.length > 0) {
    conditions.push(
      `EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = ANY($${idx}::uuid[]))`
    );
    params.push(roleIdsSearch);
    idx++;
  }
  if (filters.status === 'active') {
    conditions.push('u.is_active = true');
  } else if (filters.status === 'inactive') {
    conditions.push('u.is_active = false');
  }
  if (filters.dateFrom instanceof Date && !Number.isNaN(filters.dateFrom.getTime())) {
    conditions.push(`u.created_at >= $${idx}`);
    params.push(filters.dateFrom);
    idx++;
  }
  if (filters.dateTo instanceof Date && !Number.isNaN(filters.dateTo.getTime())) {
    conditions.push(`u.created_at <= $${idx}`);
    params.push(filters.dateTo);
    idx++;
  }
  if (filters.search) {
    const raw = String(filters.search).trim();
    const tokens = raw.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      conditions.push(`(
        u.first_name ILIKE $${idx} OR u.last_name ILIKE $${idx} OR u.email ILIKE $${idx}
        OR COALESCE(u.phone_number, '') ILIKE $${idx}
        OR COALESCE(d.name, '') ILIKE $${idx}
        OR EXISTS (
          SELECT 1 FROM user_roles ur3
          JOIN roles r3 ON r3.id = ur3.role_id
          WHERE ur3.user_id = u.id AND r3.name ILIKE $${idx}
        )
      )`);
      params.push(`%${tok}%`);
      idx++;
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const fromSql = `FROM users u
     LEFT JOIN departments d ON d.id = u.department_id`;

  const countRes = await query(`SELECT COUNT(*)::int AS total ${fromSql} ${where}`, params);

  const dataParams = [...params, limit, offset];
  const limIdx = dataParams.length - 1;
  const offIdx = dataParams.length;
  const res = await query(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.is_active,
            u.department_id, u.profile_image_url, u.phone_country_code, u.phone_number, u.created_at, u.updated_at,
            d.name AS department_name
     ${fromSql}
     ${where}
     ORDER BY u.created_at DESC
     LIMIT $${limIdx} OFFSET $${offIdx}`,
    dataParams
  );

  const rows = await attachRolesAndDepartmentToRows(res.rows);
  const total = countRes.rows[0]?.total ?? 0;
  return {
    rows,
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * List staff users (non-customer) with optional department filter.
 * Note: "Agents" endpoints in departments module are effectively "staff for department".
 * Returns objects shaped like listForManagement output (toUser + departmentName + roles[]).
 */
async function listAgents({ department_id } = {}) {
  const conditions = [];
  const params = [];
  let idx = 1;
  if (department_id != null) {
    const deptId = parseOptionalId(department_id);
    if (!deptId) {
      const err = new Error('Invalid department_id');
      err.statusCode = 400;
      throw err;
    }
    conditions.push(`u.department_id = $${idx}`);
    params.push(deptId);
    idx++;
  }
  // Staff = everyone except customer (dynamic roles preferred, users.role fallback)
  conditions.push(
    `(
      LOWER(TRIM(COALESCE(u.role, ''))) <> 'customer'
      OR EXISTS (
        SELECT 1 FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = u.id AND LOWER(TRIM(r.name)) <> 'customer'
      )
    )`
  );
  const where = `WHERE ${conditions.join(' AND ')}`;
  const res = await query(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.is_active,
            u.department_id, u.profile_image_url, u.phone_country_code, u.phone_number, u.created_at, u.updated_at,
            d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     ${where}
     ORDER BY u.created_at DESC`,
    params
  );
  const userIds = res.rows.map((r) => r.id);
  const roleRows =
    userIds.length > 0
      ? await query(
          `SELECT ur.user_id, r.id AS role_id, r.name AS role_name
           FROM user_roles ur
           JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = ANY($1::uuid[])`,
          [userIds]
        )
      : { rows: [] };
  const rolesByUser = new Map();
  for (const rr of roleRows.rows) {
    if (!rolesByUser.has(rr.user_id)) rolesByUser.set(rr.user_id, []);
    rolesByUser.get(rr.user_id).push({ id: rr.role_id, name: rr.role_name });
  }
  return res.rows.map((row) => {
    const u = toUser(row);
    u.departmentName = row.department_name ?? null;
    u.roles = rolesByUser.get(row.id) ?? [];
    return u;
  });
}

/**
 * Active staff (non-customer) for @mention autocomplete. q matches first/last/email prefix.
 */
async function searchStaffForMention(client, q, limit = 20) {
  const term = String(q || '').trim();
  if (!term) return [];
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const pattern = `%${term.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
  const res = await client.query(
    `SELECT id, email, first_name, last_name, profile_image_url
     FROM users
     WHERE is_active = true
       AND LOWER(COALESCE(TRIM(role), '')) NOT IN ('customer')
       AND (
         first_name ILIKE $1 OR last_name ILIKE $1 OR email ILIKE $1
         OR CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,'')) ILIKE $1
       )
     ORDER BY last_name ASC NULLS LAST, first_name ASC NULLS LAST
     LIMIT $2`,
    [pattern, lim]
  );
  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    firstName: r.first_name,
    lastName: r.last_name,
    profileImageUrl: r.profile_image_url ?? null,
  }));
}

/**
 * Resolve @token to user ids (non-customer, active). Multiple matches = all notified.
 */
async function findStaffIdsByMentionToken(client, token) {
  const t = String(token || '').trim();
  if (!t) return [];
  const lower = t.toLowerCase();
  const res = await client.query(
    `SELECT id FROM users
     WHERE is_active = true
       AND LOWER(COALESCE(TRIM(role), '')) NOT IN ('customer')
       AND (
         LOWER(TRIM(COALESCE(first_name,''))) = $1
         OR LOWER(TRIM(COALESCE(last_name,''))) = $1
         OR LOWER(TRIM(SPLIT_PART(email, '@', 1))) = $1
         OR LOWER(TRIM(CONCAT(COALESCE(first_name,''), ' ', COALESCE(last_name,'')))) = $1
         OR LOWER(TRIM(REPLACE(CONCAT(COALESCE(first_name,''), COALESCE(last_name,'')), ' ', ''))) = $2
       )`,
    [lower, lower.replace(/\s+/g, '')]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/**
 * Hard-delete user and direct user-owned rows (roles junction, tokens, OTP, mailboxes).
 * Does not delete departments or roles master data — only the user's assignment/link rows.
 */
async function deleteById(client, userId) {
  const uid = normalizeId(userId);
  if (!uid || !isValidId(uid)) return null;

  await client.query('DELETE FROM user_roles WHERE user_id = $1', [uid]);
  await client.query('DELETE FROM password_reset_otps WHERE user_id = $1', [uid]);
  await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [uid]);
  await client.query(
    `UPDATE outlook_mailboxes
     SET is_active = FALSE, refresh_token = NULL, token_expiry = NULL
     WHERE user_id = $1`,
    [uid]
  );

  const res = await client.query(`DELETE FROM users WHERE id = $1 RETURNING id`, [uid]);
  return res.rows[0] ? normalizeId(res.rows[0].id) : null;
}

/** All active staff user ids except excludeUserId (for @all). */
async function findAllStaffIdsExcept(client, excludeUserId) {
  const res = await client.query(
    `SELECT id FROM users
     WHERE is_active = true
       AND LOWER(COALESCE(TRIM(role), '')) NOT IN ('customer')
       AND id <> $1`,
    [excludeUserId]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

module.exports = {
  toUser,
  findByEmail,
  findByEmailIgnoreCase,
  findById,
  findByIds,
  findByIdsWithClient,
  create,
  createWithClient,
  update,
  updatePassword,
  updateUpdatedAt,
  list,
  listForManagement,
  searchUsers,
  listAgents,
  findActiveAgentIdsForAssignment,
  searchStaffForMention,
  findStaffIdsByMentionToken,
  findAllStaffIdsExcept,
  deleteById,
};
