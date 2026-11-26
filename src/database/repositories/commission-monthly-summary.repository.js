const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'commission_monthly_summaries';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    salespersonUserId: normalizeId(row.salesperson_user_id),
    monthKey: row.month_key,
    totalUnits: row.total_units != null ? Number(row.total_units) : 0,
    grossSales: row.gross_sales != null ? Number(row.gross_sales) : 0,
    vatTotal: row.vat_total != null ? Number(row.vat_total) : 0,
    outlayTotal: row.outlay_total != null ? Number(row.outlay_total) : 0,
    netSales: row.net_sales != null ? Number(row.net_sales) : 0,
    commissionRatePercent: row.commission_rate_percent != null ? Number(row.commission_rate_percent) : 0,
    commissionEarned: row.commission_earned != null ? Number(row.commission_earned) : 0,
    computedAt: row.computed_at,
  };
}

async function upsert(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (salesperson_user_id, month_key, total_units, gross_sales, vat_total, outlay_total,
      net_sales, commission_rate_percent, commission_earned, computed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (salesperson_user_id, month_key)
     DO UPDATE SET
       total_units = EXCLUDED.total_units,
       gross_sales = EXCLUDED.gross_sales,
       vat_total = EXCLUDED.vat_total,
       outlay_total = EXCLUDED.outlay_total,
       net_sales = EXCLUDED.net_sales,
       commission_rate_percent = EXCLUDED.commission_rate_percent,
       commission_earned = EXCLUDED.commission_earned,
       computed_at = NOW()
     RETURNING *`,
    [
      normalizeId(data.salespersonUserId),
      data.monthKey,
      data.totalUnits ?? 0,
      data.grossSales ?? 0,
      data.vatTotal ?? 0,
      data.outlayTotal ?? 0,
      data.netSales ?? 0,
      data.commissionRatePercent ?? 0,
      data.commissionEarned ?? 0,
    ]
  );
  return toRow(res.rows[0]);
}

async function findByUserMonth(db, salespersonUserId, monthKey) {
  const res = await db.query(
    `SELECT * FROM ${TABLE} WHERE salesperson_user_id = $1 AND month_key = $2`,
    [normalizeId(salespersonUserId), monthKey]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByMonth(db, monthKey) {
  const res = await db.query(
    `SELECT ms.*,
            u.first_name,
            u.last_name,
            u.email,
            u.department_id,
            d.name AS department_name
     FROM ${TABLE} ms
     JOIN users u ON u.id = ms.salesperson_user_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE ms.month_key = $1
     ORDER BY ms.commission_earned DESC, u.last_name ASC, u.first_name ASC`,
    [monthKey]
  );
  return res.rows;
}

module.exports = {
  toRow,
  upsert,
  findByUserMonth,
  listByMonth,
};
