/**
 * client_notes: notes linked to clients (same pattern as lead_notes).
 */

const TABLE = 'client_notes';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientId: row.client_id,
    note: row.note,
    createdByUserId: row.created_by_user_id,
    isSystemGenerated: row.is_system_generated === true,
    orderId: row.order_id != null ? row.order_id : null,
    serviceId: row.service_id != null ? row.service_id : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (client_id, note, created_by_user_id, is_system_generated, order_id, service_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, client_id, note, created_by_user_id, is_system_generated, order_id, service_id, created_at, updated_at`,
    [
      data.clientId,
      data.note,
      data.createdByUserId ?? null,
      data.isSystemGenerated ?? false,
      data.orderId != null ? data.orderId : null,
      data.serviceId != null ? data.serviceId : null,
    ]
  );
  return toRow(res.rows[0]);
}

/**
 * List notes by client_id with user names. Ordered by created_at DESC.
 * pagination: { page = 1, limit = 20 } optional; if provided returns { rows, total, page, limit }.
 */
async function listByClientIdWithUser(client, clientId, pagination = null) {
  if (!pagination || (pagination.page == null && pagination.limit == null)) {
    const res = await client.query(
      `SELECT
         cn.id,
         cn.note,
         cn.created_at,
         cn.is_system_generated,
         cn.created_by_user_id,
         cn.order_id,
         cn.service_id,
         o.order_code AS order_code,
         os.service_name AS service_name,
         u.first_name AS user_first_name,
         u.last_name AS user_last_name
       FROM ${TABLE} cn
       LEFT JOIN users u ON cn.created_by_user_id = u.id
       LEFT JOIN orders o ON o.id = cn.order_id
       LEFT JOIN order_services os ON os.id = cn.service_id
       WHERE cn.client_id = $1
       ORDER BY cn.created_at DESC`,
      [clientId]
    );
    return res.rows;
  }
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE client_id = $1`,
    [clientId]
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT
       cn.id,
       cn.note,
       cn.created_at,
       cn.is_system_generated,
       cn.created_by_user_id,
       cn.order_id,
       cn.service_id,
       o.order_code AS order_code,
       os.service_name AS service_name,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} cn
     LEFT JOIN users u ON cn.created_by_user_id = u.id
     LEFT JOIN orders o ON o.id = cn.order_id
     LEFT JOIN order_services os ON os.id = cn.service_id
     WHERE cn.client_id = $1
     ORDER BY cn.created_at DESC
     LIMIT $2 OFFSET $3`,
    [clientId, limit, offset]
  );
  return { rows: res.rows, total, page, limit };
}

const ORDER_NOTE_SELECT = `
       cn.id,
       cn.note,
       cn.created_at,
       cn.is_system_generated,
       cn.created_by_user_id,
       cn.order_id,
       cn.service_id,
       o.order_code AS order_code,
       os.service_name AS service_name,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
`;

const ORDER_NOTE_JOINS = `
     FROM ${TABLE} cn
     LEFT JOIN users u ON cn.created_by_user_id = u.id
     LEFT JOIN orders o ON o.id = cn.order_id
     LEFT JOIN order_services os ON os.id = cn.service_id
`;

/**
 * List client_notes rows linked to a specific order (cn.order_id = orderId).
 * Same row shape as listByClientIdWithUser.
 */
async function listByOrderIdWithUser(client, orderId, pagination = null) {
  if (!pagination || (pagination.page == null && pagination.limit == null)) {
    const res = await client.query(
      `SELECT ${ORDER_NOTE_SELECT}
       ${ORDER_NOTE_JOINS}
       WHERE cn.order_id = $1
       ORDER BY cn.created_at DESC, cn.updated_at DESC, cn.id DESC`,
      [orderId]
    );
    return res.rows;
  }
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await client.query(`SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE order_id = $1`, [
    orderId,
  ]);
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT ${ORDER_NOTE_SELECT}
     ${ORDER_NOTE_JOINS}
     WHERE cn.order_id = $1
     ORDER BY cn.created_at DESC, cn.updated_at DESC, cn.id DESC
     LIMIT $2 OFFSET $3`,
    [orderId, limit, offset]
  );
  return { rows: res.rows, total, page, limit };
}

/**
 * Search client_notes for one order: note text, creator name, order_code, service_name (single ILIKE pattern).
 */
async function searchByOrderId(client, orderId, searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const pattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;

  const conditions = ['cn.order_id = $1'];
  const countParams = [orderId];
  const listParams = [orderId];
  let paramIdx = 2;

  if (pattern) {
    conditions.push(
      `(cn.note ILIKE $${paramIdx}
        OR u.first_name ILIKE $${paramIdx}
        OR u.last_name ILIKE $${paramIdx}
        OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${paramIdx}
        OR COALESCE(o.order_code::text, '') ILIKE $${paramIdx}
        OR COALESCE(os.service_name::text, '') ILIKE $${paramIdx})`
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
     FROM ${TABLE} cn
     LEFT JOIN users u ON cn.created_by_user_id = u.id
     LEFT JOIN orders o ON o.id = cn.order_id
     LEFT JOIN order_services os ON os.id = cn.service_id
     WHERE ${where}`,
    countParams
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT ${ORDER_NOTE_SELECT}
     ${ORDER_NOTE_JOINS}
     WHERE ${where}
     ORDER BY cn.created_at DESC, cn.updated_at DESC, cn.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    listParams
  );
  return { rows: res.rows, total, page, limit };
}

/** Latest client_note for this order line (same order_id + service_id on client_notes). */
async function findLatestByOrderIdAndServiceId(client, orderId, serviceId) {
  const res = await client.query(
    `SELECT *
     FROM ${TABLE}
     WHERE order_id = $1 AND service_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [orderId, serviceId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function searchByClientId(client, clientId, searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const pattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;

  const conditions = ['cn.client_id = $1'];
  const countParams = [clientId];
  const listParams = [clientId];
  let paramIdx = 2;

  if (pattern) {
    conditions.push(
      `(cn.note ILIKE $${paramIdx} OR u.first_name ILIKE $${paramIdx} OR u.last_name ILIKE $${paramIdx} OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${paramIdx})`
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
     FROM ${TABLE} cn
     LEFT JOIN users u ON cn.created_by_user_id = u.id
     WHERE ${where}`,
    countParams
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT
       cn.id,
       cn.note,
       cn.created_at,
       cn.is_system_generated,
       cn.created_by_user_id,
       cn.order_id,
       cn.service_id,
       o.order_code AS order_code,
       os.service_name AS service_name,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} cn
     LEFT JOIN users u ON cn.created_by_user_id = u.id
     LEFT JOIN orders o ON o.id = cn.order_id
     LEFT JOIN order_services os ON os.id = cn.service_id
     WHERE ${where}
     ORDER BY cn.created_at DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    listParams
  );
  return { rows: res.rows, total, page, limit };
}

module.exports = {
  create,
  listByClientIdWithUser,
  listByOrderIdWithUser,
  findLatestByOrderIdAndServiceId,
  searchByClientId,
  searchByOrderId,
  toRow,
};
