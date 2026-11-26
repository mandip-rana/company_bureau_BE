const { normalizeId, requireId } = require('../../shared/utils/id.util.js');

const TABLE = 'pa_client_notes';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: normalizeId(row.pa_client_id),
    note: row.note,
    createdByPaClientId:
      row.created_by_pa_client_id != null ? normalizeId(row.created_by_pa_client_id) : null,
    createdByUserId:
      row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    isSystemGenerated: row.is_system_generated === true,
    managedClientId:
      row.managed_client_id != null ? normalizeId(row.managed_client_id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    serviceId: row.service_id != null ? normalizeId(row.service_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

const NOTE_LIST_SELECT = `
       pn.id,
       pn.note,
       pn.created_at,
       pn.is_system_generated,
       pn.created_by_pa_client_id,
       pn.created_by_user_id,
       pn.managed_client_id,
       pn.order_id,
       pn.service_id,
       o.order_code AS order_code,
       os.service_name AS service_name,
       mc.display_name AS managed_client_name,
       mc.company_name AS managed_company_name,
       pa.contact_name AS pa_contact_name,
       pa.firm_name AS pa_firm_name,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name`;

const NOTE_LIST_JOINS = `
     FROM ${TABLE} pn
     LEFT JOIN pa_clients pa ON pa.id = pn.created_by_pa_client_id
     LEFT JOIN users u ON u.id = pn.created_by_user_id
     LEFT JOIN orders o ON o.id = pn.order_id
     LEFT JOIN order_services os ON os.id = pn.service_id
     LEFT JOIN pa_managed_clients mc ON mc.id = pn.managed_client_id`;

function managedClientScopeWhere() {
  return `pn.pa_client_id = $1::uuid AND pn.managed_client_id = $2::uuid`;
}

async function create(client, data) {
  const pid = requireId(data.paClientId, 'pa_client_id');
  const mid = requireId(data.managedClientId, 'managed_client_id');
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (pa_client_id, note, created_by_pa_client_id, created_by_user_id, is_system_generated,
       managed_client_id, order_id, service_id)
     VALUES ($1::uuid, $2, $3::uuid, $4::uuid, $5, $6::uuid, $7::uuid, $8::uuid)
     RETURNING *`,
    [
      pid,
      data.note,
      data.createdByPaClientId != null ? normalizeId(data.createdByPaClientId) : null,
      data.createdByUserId != null ? normalizeId(data.createdByUserId) : null,
      data.isSystemGenerated === true,
      mid,
      data.orderId != null ? normalizeId(data.orderId) : null,
      data.serviceId != null ? normalizeId(data.serviceId) : null,
    ]
  );
  return toRow(res.rows[0]);
}

async function listByManagedClientWithUser(client, paClientId, managedClientId, pagination = null) {
  const pid = requireId(paClientId, 'pa_client_id');
  const mid = requireId(managedClientId, 'managed_client_id');
  const where = managedClientScopeWhere();

  if (!pagination || (pagination.page == null && pagination.limit == null)) {
    const res = await client.query(
      `SELECT ${NOTE_LIST_SELECT}
       ${NOTE_LIST_JOINS}
       WHERE ${where}
       ORDER BY pn.created_at DESC, pn.id DESC`,
      [pid, mid]
    );
    return res.rows;
  }

  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE}
     WHERE pa_client_id = $1::uuid AND managed_client_id = $2::uuid`,
    [pid, mid]
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT ${NOTE_LIST_SELECT}
     ${NOTE_LIST_JOINS}
     WHERE ${where}
     ORDER BY pn.created_at DESC, pn.id DESC
     LIMIT $3 OFFSET $4`,
    [pid, mid, limit, offset]
  );
  return { rows: res.rows, total, page, limit };
}

async function searchByManagedClientId(
  client,
  paClientId,
  managedClientId,
  searchTerm,
  pagination = {}
) {
  const pid = requireId(paClientId, 'pa_client_id');
  const mid = requireId(managedClientId, 'managed_client_id');
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const pattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;

  const conditions = [managedClientScopeWhere()];
  const countParams = [pid, mid];
  const listParams = [pid, mid];
  let paramIdx = 3;

  if (pattern) {
    conditions.push(
      `(pn.note ILIKE $${paramIdx}
        OR u.first_name ILIKE $${paramIdx}
        OR u.last_name ILIKE $${paramIdx}
        OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${paramIdx}
        OR COALESCE(pa.contact_name, '') ILIKE $${paramIdx}
        OR COALESCE(pa.firm_name, '') ILIKE $${paramIdx}
        OR COALESCE(o.order_code::text, '') ILIKE $${paramIdx}
        OR COALESCE(os.service_name::text, '') ILIKE $${paramIdx}
        OR COALESCE(mc.display_name, '') ILIKE $${paramIdx}
        OR COALESCE(mc.company_name, '') ILIKE $${paramIdx})`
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
     ${NOTE_LIST_JOINS}
     WHERE ${where}`,
    countParams
  );
  const total = countRes.rows[0].total;

  const res = await client.query(
    `SELECT ${NOTE_LIST_SELECT}
     ${NOTE_LIST_JOINS}
     WHERE ${where}
     ORDER BY pn.created_at DESC, pn.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    listParams
  );
  return { rows: res.rows, total, page, limit };
}

module.exports = {
  create,
  listByManagedClientWithUser,
  searchByManagedClientId,
  toRow,
};
