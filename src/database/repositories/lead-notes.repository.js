/**
 * lead_notes: notes linked to leads (system-generated from email body or manual by staff).
 */

const { normalizeId, isValidId, parseOptionalId } = require('../../shared/utils/id.util.js');

const TABLE = 'lead_notes';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    note: row.note,
    createdByUserId: row.created_by_user_id,
    isSystemGenerated: row.is_system_generated === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const leadId = normalizeId(data.leadId);
  if (!leadId || !isValidId(leadId)) {
    const err = new Error('Invalid lead id for lead_notes');
    err.statusCode = 400;
    throw err;
  }
  const createdByUserId = parseOptionalId(data.createdByUserId);
  const res = await client.query(
    `INSERT INTO ${TABLE} (lead_id, note, created_by_user_id, is_system_generated)
     VALUES ($1, $2, $3, $4)
     RETURNING id, lead_id, note, created_by_user_id, is_system_generated, created_at, updated_at`,
    [
      leadId,
      data.note,
      createdByUserId,
      data.isSystemGenerated ?? false,
    ]
  );
  return toRow(res.rows[0]);
}

/**
 * List notes by lead_id with user names for display_name. Ordered by created_at DESC.
 * pagination: { page = 1, limit = 20 } optional; if provided returns { rows, total }.
 */
async function listByLeadIdWithUser(client, leadId, pagination = null) {
  const lid = normalizeId(leadId);
  if (!lid || !isValidId(lid)) return pagination ? { rows: [], total: 0, page: 1, limit: 20 } : [];
  if (!pagination || (pagination.page == null && pagination.limit == null)) {
    const res = await client.query(
      `SELECT
         ln.id,
         ln.note,
         ln.created_at,
         ln.is_system_generated,
         ln.created_by_user_id,
         u.first_name AS user_first_name,
         u.last_name AS user_last_name
       FROM ${TABLE} ln
       LEFT JOIN users u ON ln.created_by_user_id = u.id
       WHERE ln.lead_id = $1
       ORDER BY ln.created_at DESC`,
      [lid]
    );
    return res.rows;
  }
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE lead_id = $1`,
    [lid]
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT
       ln.id,
       ln.note,
       ln.created_at,
       ln.is_system_generated,
       ln.created_by_user_id,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} ln
     LEFT JOIN users u ON ln.created_by_user_id = u.id
     WHERE ln.lead_id = $1
     ORDER BY ln.created_at DESC
     LIMIT $2 OFFSET $3`,
    [lid, limit, offset]
  );
  return { rows: res.rows, total, page, limit };
}

/**
 * Fuzzy search notes by lead_id: matches note text and creator display name (first_name, last_name).
 * pagination: { page = 1, limit = 20 }.
 */
async function searchByLeadId(client, leadId, searchTerm, pagination = {}) {
  const lid = normalizeId(leadId);
  if (!lid || !isValidId(lid)) return { rows: [], total: 0, page: 1, limit: 20 };
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const pattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;

  const conditions = ['ln.lead_id = $1'];
  const countParams = [lid];
  const listParams = [lid];
  let paramIdx = 2;

  if (pattern) {
    conditions.push(
      `(ln.note ILIKE $${paramIdx} OR u.first_name ILIKE $${paramIdx} OR u.last_name ILIKE $${paramIdx} OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${paramIdx})`
    );
    countParams.push(pattern);
    listParams.push(pattern);
    paramIdx++;
  }
  listParams.push(limit, offset);

  const where = conditions.join(' AND ');
  const limitParam = paramIdx;
  const offsetParam = paramIdx + 1;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total
     FROM ${TABLE} ln
     LEFT JOIN users u ON ln.created_by_user_id = u.id
     WHERE ${where}`,
    countParams
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT
       ln.id,
       ln.note,
       ln.created_at,
       ln.is_system_generated,
       ln.created_by_user_id,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} ln
     LEFT JOIN users u ON ln.created_by_user_id = u.id
     WHERE ${where}
     ORDER BY ln.created_at DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    listParams
  );
  return { rows: res.rows, total, page, limit };
}

module.exports = {
  create,
  listByLeadIdWithUser,
  searchByLeadId,
  toRow,
};
