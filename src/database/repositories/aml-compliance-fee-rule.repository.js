const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'aml_compliance_fee_rules';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    riskBand: row.risk_band,
    serviceKey: row.service_key,
    amount: row.amount != null ? Number(row.amount) : null,
    currency: row.currency ?? 'EUR',
    requiresAmlProfileStatus: row.requires_aml_profile_status ?? 'completed',
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findActiveByRiskBand(client, riskBand) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE risk_band = $1 AND is_active = true
     ORDER BY id DESC
     LIMIT 1`,
    [String(riskBand || '').trim().toLowerCase()]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  findActiveByRiskBand,
  toRow,
};
