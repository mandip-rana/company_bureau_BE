const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'catalog_services';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    serviceId:
      row.external_service_id != null && String(row.external_service_id).trim() !== ''
        ? String(row.external_service_id).trim()
        : null,
    serviceName: row.service_name,
    serviceCode: row.service_code ?? null,
    workflowServiceKey: row.workflow_service_key ?? null,
    xeroProductName: row.xero_product_name ?? null,
    xeroAccountName: row.xero_account_name ?? null,
    standardPrice: row.standard_price != null ? Number(row.standard_price) : 0,
    paPrice: row.pa_price != null ? Number(row.pa_price) : 0,
    vatPercent: row.vat_percent != null ? Number(row.vat_percent) : 23,
    isVatIncluded: row.is_vat_included === true,
    isActive: row.is_active === true,
    outlay: row.outlay != null ? Number(row.outlay) : 0,
    isCommissionEligible: row.is_commission_eligible !== false,
    clientOverrideCount:
      row.client_override_count != null ? Number(row.client_override_count) : undefined,
    createdByUserId: row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    updatedByUserId: row.updated_by_user_id != null ? normalizeId(row.updated_by_user_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildListWhere(query = {}) {
  const clauses = [];
  const vals = [];
  let i = 1;

  if (query.isActive === true || query.is_active === true || query.isActive === 'true') {
    clauses.push(`s.is_active = true`);
  } else if (query.isActive === false || query.is_active === false || query.isActive === 'false') {
    clauses.push(`s.is_active = false`);
  }

  const search = query.search ?? query.q;
  if (search != null && String(search).trim()) {
    const term = `%${String(search).trim().toLowerCase()}%`;
    clauses.push(
      `(LOWER(s.service_name) LIKE $${i}
        OR LOWER(COALESCE(s.external_service_id, '')) LIKE $${i}
        OR LOWER(COALESCE(s.xero_product_name, '')) LIKE $${i})`
    );
    vals.push(term);
    i += 1;
  }

  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    vals,
    nextIndex: i,
  };
}

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (external_service_id, service_name, service_code,
      xero_product_name, xero_account_name,
      standard_price, pa_price, vat_percent, is_vat_included, is_active,
      outlay, is_commission_eligible,
      created_by_user_id, updated_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
     RETURNING *`,
    [
      data.serviceId ?? null,
      data.serviceName,
      data.serviceCode ?? null,
      data.xeroProductName ?? null,
      data.xeroAccountName ?? null,
      data.standardPrice ?? 0,
      data.paPrice ?? 0,
      data.vatPercent ?? 23,
      data.isVatIncluded === true,
      data.isActive !== false,
      data.outlay ?? 0,
      data.isCommissionEligible !== false,
      data.userId != null ? normalizeId(data.userId) : null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findByWorkflowServiceKey(db, serviceKey) {
  const key = serviceKey != null ? String(serviceKey).trim().toLowerCase() : '';
  if (!key) return null;
  const res = await db.query(
    `SELECT * FROM ${TABLE}
     WHERE LOWER(TRIM(workflow_service_key)) = $1
        OR LOWER(TRIM(service_code)) = $1
     ORDER BY CASE WHEN LOWER(TRIM(workflow_service_key)) = $1 THEN 0 ELSE 1 END
     LIMIT 1`,
    [key]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(db, id) {
  const res = await db.query(
    `SELECT s.*,
            (SELECT COUNT(*)::int FROM catalog_service_client_prices cp WHERE cp.catalog_service_id = s.id) AS client_override_count
     FROM ${TABLE} s
     WHERE s.id = $1`,
    [normalizeId(id)]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByServiceId(db, serviceId, excludeId = null) {
  const ext = serviceId != null ? String(serviceId).trim() : '';
  if (!ext) return null;
  const vals = [ext];
  let sql = `SELECT * FROM ${TABLE} WHERE external_service_id = $1`;
  if (excludeId) {
    vals.push(normalizeId(excludeId));
    sql += ` AND id <> $2`;
  }
  sql += ' LIMIT 1';
  const res = await db.query(sql, vals);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function list(db, query = {}) {
  const { whereSql, vals, nextIndex } = buildListWhere(query);
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 500);
  const page = Math.max(1, Number(query.page) || 1);
  const offset =
    query.offset != null && query.page == null
      ? Math.max(Number(query.offset) || 0, 0)
      : (page - 1) * limit;
  const sort = String(query.sort || 'service_name').toLowerCase();
  const orderCol =
    sort === 'service_id' || sort === 'external_service_id'
      ? 's.external_service_id'
      : sort === 'created_at'
        ? 's.created_at'
        : 's.service_name';
  const orderDir = String(query.order || 'asc').toLowerCase() === 'desc' ? 'DESC' : 'ASC';

  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} s ${whereSql}`,
    vals
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await db.query(
    `SELECT s.*,
            (SELECT COUNT(*)::int FROM catalog_service_client_prices cp WHERE cp.catalog_service_id = s.id) AS client_override_count
     FROM ${TABLE} s
     ${whereSql}
     ORDER BY ${orderCol} ${orderDir}, s.id ASC
     LIMIT $${nextIndex} OFFSET $${nextIndex + 1}`,
    [...vals, limit, offset]
  );

  return {
    items: res.rows.map(toRow),
    total,
    page,
    limit,
    offset,
    total_pages: limit > 0 ? Math.ceil(total / limit) : 0,
  };
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;
  const push = (col, val) => {
    sets.push(`${col} = $${i++}`);
    vals.push(val);
  };

  if (patch.serviceId !== undefined) push('external_service_id', patch.serviceId);
  if (patch.serviceName !== undefined) push('service_name', patch.serviceName);
  if (patch.serviceCode !== undefined) push('service_code', patch.serviceCode);
  if (patch.workflowServiceKey !== undefined) push('workflow_service_key', patch.workflowServiceKey);
  if (patch.xeroProductName !== undefined) push('xero_product_name', patch.xeroProductName);
  if (patch.xeroAccountName !== undefined) push('xero_account_name', patch.xeroAccountName);
  if (patch.standardPrice !== undefined) push('standard_price', patch.standardPrice);
  if (patch.paPrice !== undefined) push('pa_price', patch.paPrice);
  if (patch.vatPercent !== undefined) push('vat_percent', patch.vatPercent);
  if (patch.isVatIncluded !== undefined) push('is_vat_included', patch.isVatIncluded === true);
  if (patch.isActive !== undefined) push('is_active', patch.isActive === true);
  if (patch.outlay !== undefined) push('outlay', patch.outlay);
  if (patch.isCommissionEligible !== undefined) {
    push('is_commission_eligible', patch.isCommissionEligible === true);
  }
  if (patch.userId !== undefined) push('updated_by_user_id', patch.userId != null ? normalizeId(patch.userId) : null);

  if (!sets.length) return findById(db, id);

  sets.push('updated_at = NOW()');
  vals.push(normalizeId(id));

  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
    vals
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deleteById(db, id) {
  const res = await db.query(`DELETE FROM ${TABLE} WHERE id = $1 RETURNING *`, [normalizeId(id)]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  create,
  findById,
  findByWorkflowServiceKey,
  findByServiceId,
  list,
  update,
  deleteById,
};
