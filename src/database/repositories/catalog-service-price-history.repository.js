const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'catalog_service_price_history';

function formatChangedByUserName(row) {
  if (!row) return null;
  const name = [row.changed_by_user_first_name, row.changed_by_user_last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || null;
}

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    catalogServiceId: row.catalog_service_id != null ? normalizeId(row.catalog_service_id) : null,
    catalogServiceClientPriceId:
      row.catalog_service_client_price_id != null
        ? normalizeId(row.catalog_service_client_price_id)
        : null,
    changeType: row.change_type,
    summary: row.summary ?? null,
    oldValue: row.old_value ?? null,
    newValue: row.new_value ?? null,
    clientId:
      row.related_client_id != null ? normalizeId(row.related_client_id) : null,
    clientCompanyName:
      row.related_client_company_name != null && String(row.related_client_company_name).trim()
        ? String(row.related_client_company_name).trim()
        : null,
    changedByUserId: row.changed_by_user_id != null ? normalizeId(row.changed_by_user_id) : null,
    changedByUserName: formatChangedByUserName(row),
    changedByUserEmail:
      row.changed_by_user_email != null && String(row.changed_by_user_email).trim()
        ? String(row.changed_by_user_email).trim()
        : null,
    createdAt: row.created_at,
  };
}

async function insert(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (catalog_service_id, catalog_service_client_price_id, change_type, summary, old_value, new_value, changed_by_user_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
     RETURNING *`,
    [
      data.catalogServiceId != null ? normalizeId(data.catalogServiceId) : null,
      data.catalogServiceClientPriceId != null ? normalizeId(data.catalogServiceClientPriceId) : null,
      data.changeType,
      data.summary ?? null,
      data.oldValue != null ? JSON.stringify(data.oldValue) : null,
      data.newValue != null ? JSON.stringify(data.newValue) : null,
      data.changedByUserId != null ? normalizeId(data.changedByUserId) : null,
    ]
  );
  return toRow(res.rows[0]);
}

async function listByServiceId(db, catalogServiceId, query = {}) {
  const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
  const offset = Math.max(Number(query.offset) || 0, 0);
  const res = await db.query(
    `SELECT h.*,
            u.first_name AS changed_by_user_first_name,
            u.last_name AS changed_by_user_last_name,
            u.email AS changed_by_user_email,
            c.id AS related_client_id,
            c.company_name AS related_client_company_name
     FROM ${TABLE} h
     LEFT JOIN users u ON u.id = h.changed_by_user_id
     LEFT JOIN catalog_service_client_prices cp ON cp.id = h.catalog_service_client_price_id
     LEFT JOIN clients c ON c.id = cp.client_id
     WHERE h.catalog_service_id = $1
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT $2 OFFSET $3`,
    [normalizeId(catalogServiceId), limit, offset]
  );
  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE catalog_service_id = $1`,
    [normalizeId(catalogServiceId)]
  );
  return {
    items: res.rows.map(toRow),
    total: countRes.rows[0]?.total ?? 0,
    limit,
    offset,
  };
}

module.exports = {
  toRow,
  insert,
  listByServiceId,
};
