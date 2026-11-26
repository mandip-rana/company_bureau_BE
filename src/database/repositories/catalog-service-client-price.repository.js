const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'catalog_service_client_prices';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    catalogServiceId: normalizeId(row.catalog_service_id),
    clientId: normalizeId(row.client_id),
    price: row.price != null ? Number(row.price) : 0,
    vatPercent: row.vat_percent != null ? Number(row.vat_percent) : null,
    notes: row.notes ?? null,
    clientType: row.client_type ?? null,
    clientCompanyName: row.client_company_name ?? null,
    serviceName: row.service_name ?? null,
    serviceId: row.external_service_id ?? null,
    createdByUserId: row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    updatedByUserId: row.updated_by_user_id != null ? normalizeId(row.updated_by_user_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_WITH_JOINS = `
  SELECT cp.*,
         c.client_type,
         c.company_name AS client_company_name,
         s.service_name,
         s.external_service_id
  FROM ${TABLE} cp
  INNER JOIN clients c ON c.id = cp.client_id
  INNER JOIN catalog_services s ON s.id = cp.catalog_service_id
`;

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (catalog_service_id, client_id, price, vat_percent, notes, created_by_user_id, updated_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     RETURNING *`,
    [
      normalizeId(data.catalogServiceId),
      normalizeId(data.clientId),
      data.price,
      data.vatPercent ?? null,
      data.notes ?? null,
      data.userId != null ? normalizeId(data.userId) : null,
    ]
  );
  return findById(db, res.rows[0].id);
}

async function findById(db, id) {
  const res = await db.query(`${SELECT_WITH_JOINS} WHERE cp.id = $1`, [normalizeId(id)]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByServiceAndClient(db, catalogServiceId, clientId) {
  const res = await db.query(
    `${SELECT_WITH_JOINS} WHERE cp.catalog_service_id = $1 AND cp.client_id = $2`,
    [normalizeId(catalogServiceId), normalizeId(clientId)]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByServiceId(db, catalogServiceId, query = {}) {
  const vals = [normalizeId(catalogServiceId)];
  let sql = `${SELECT_WITH_JOINS} WHERE cp.catalog_service_id = $1`;
  const clientId = query.clientId ?? query.client_id;
  if (clientId) {
    vals.push(normalizeId(clientId));
    sql += ` AND cp.client_id = $${vals.length}`;
  }
  sql += ' ORDER BY c.company_name ASC, cp.created_at DESC';
  const res = await db.query(sql, vals);
  return res.rows.map(toRow);
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;
  const push = (col, val) => {
    sets.push(`${col} = $${i++}`);
    vals.push(val);
  };

  if (patch.price !== undefined) push('price', patch.price);
  if (patch.vatPercent !== undefined) push('vat_percent', patch.vatPercent);
  if (patch.notes !== undefined) push('notes', patch.notes);
  if (patch.userId !== undefined) push('updated_by_user_id', patch.userId != null ? normalizeId(patch.userId) : null);

  if (!sets.length) return findById(db, id);

  sets.push('updated_at = NOW()');
  vals.push(normalizeId(id));

  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING id`,
    vals
  );
  if (!res.rows[0]) return null;
  return findById(db, res.rows[0].id);
}

async function deleteById(db, id) {
  const existing = await findById(db, id);
  if (!existing) return null;
  await db.query(`DELETE FROM ${TABLE} WHERE id = $1`, [normalizeId(id)]);
  return existing;
}

module.exports = {
  toRow,
  create,
  findById,
  findByServiceAndClient,
  listByServiceId,
  update,
  deleteById,
};
