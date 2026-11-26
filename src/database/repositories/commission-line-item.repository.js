const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'commission_line_items';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    orderId: normalizeId(row.order_id),
    orderServiceId: normalizeId(row.order_service_id),
    salespersonUserId: row.salesperson_user_id != null ? normalizeId(row.salesperson_user_id) : null,
    catalogServiceId: row.catalog_service_id != null ? normalizeId(row.catalog_service_id) : null,
    serviceKey: row.service_key ?? null,
    serviceName: row.service_name ?? null,
    productCode: row.product_code ?? null,
    saleAmount: row.sale_amount != null ? Number(row.sale_amount) : 0,
    vatAmount: row.vat_amount != null ? Number(row.vat_amount) : 0,
    outlay: row.outlay != null ? Number(row.outlay) : 0,
    netAmount: row.net_amount != null ? Number(row.net_amount) : 0,
    isCommissionEligible: row.is_commission_eligible === true,
    countsAsUnit: row.counts_as_unit === true,
    status: row.status,
    completedAt: row.completed_at,
    monthKey: row.month_key,
    orderCode: row.order_code ?? null,
    createdAt: row.created_at,
  };
}

async function findActiveByOrderServiceId(db, orderServiceId) {
  const res = await db.query(
    `SELECT * FROM ${TABLE} WHERE order_service_id = $1 AND status = 'active' LIMIT 1`,
    [normalizeId(orderServiceId)]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(db, data) {
  const existing = await findActiveByOrderServiceId(db, data.orderServiceId);
  if (existing) return existing;

  const res = await db.query(
    `INSERT INTO ${TABLE}
     (order_id, order_service_id, salesperson_user_id, catalog_service_id,
      service_key, service_name, product_code,
      sale_amount, vat_amount, outlay, net_amount,
      is_commission_eligible, counts_as_unit, status, completed_at, month_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'active', $14, $15)
     RETURNING *`,
    [
      normalizeId(data.orderId),
      normalizeId(data.orderServiceId),
      data.salespersonUserId != null ? normalizeId(data.salespersonUserId) : null,
      data.catalogServiceId != null ? normalizeId(data.catalogServiceId) : null,
      data.serviceKey ?? null,
      data.serviceName ?? null,
      data.productCode ?? null,
      data.saleAmount ?? 0,
      data.vatAmount ?? 0,
      data.outlay ?? 0,
      data.netAmount ?? 0,
      data.isCommissionEligible === true,
      data.countsAsUnit === true,
      data.completedAt ?? new Date(),
      data.monthKey,
    ]
  );
  return toRow(res.rows[0]);
}

async function voidByOrderServiceId(db, orderServiceId) {
  const res = await db.query(
    `UPDATE ${TABLE}
     SET status = 'voided'
     WHERE order_service_id = $1 AND status = 'active'
     RETURNING *`,
    [normalizeId(orderServiceId)]
  );
  return res.rows.map(toRow);
}

async function listBySalespersonMonth(db, salespersonUserId, monthKey) {
  const res = await db.query(
    `SELECT li.*, o.order_code
     FROM ${TABLE} li
     LEFT JOIN orders o ON o.id = li.order_id
     WHERE li.salesperson_user_id = $1
       AND li.month_key = $2
       AND li.status = 'active'
     ORDER BY li.completed_at DESC, li.created_at DESC`,
    [normalizeId(salespersonUserId), monthKey]
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  findActiveByOrderServiceId,
  create,
  voidByOrderServiceId,
  listBySalespersonMonth,
};
