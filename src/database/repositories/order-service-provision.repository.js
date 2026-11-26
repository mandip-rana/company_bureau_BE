const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'order_service_provisions';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    orderId: normalizeId(row.order_id),
    clientId: normalizeId(row.client_id),
    serviceKey: row.service_key,
    provisionSource: row.provision_source,
    amlProfileId: row.aml_profile_id != null ? normalizeId(row.aml_profile_id) : null,
    riskBand: row.risk_band ?? null,
    riskLevel: row.risk_level ?? null,
    riskScore: row.risk_score != null ? Number(row.risk_score) : null,
    feeAmount: row.fee_amount != null ? Number(row.fee_amount) : null,
    feeRuleId: row.fee_rule_id != null ? normalizeId(row.fee_rule_id) : null,
    triggeredByOrderServiceId:
      row.triggered_by_order_service_id != null
        ? normalizeId(row.triggered_by_order_service_id)
        : null,
    orderServiceId: row.order_service_id != null ? normalizeId(row.order_service_id) : null,
    status: row.status,
    skipReason: row.skip_reason ?? null,
    createdAt: row.created_at,
  };
}

async function findByOrderKeyAndSource(client, orderId, serviceKey, provisionSource) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_id = $1 AND service_key = $2 AND provision_source = $3
     LIMIT 1`,
    [orderId, serviceKey, provisionSource]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_id, client_id, service_key, provision_source, aml_profile_id,
       risk_band, risk_level, risk_score, fee_amount, fee_rule_id,
       triggered_by_order_service_id, order_service_id, status, skip_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING *`,
    [
      data.orderId,
      data.clientId,
      data.serviceKey ?? 'compliance_fee',
      data.provisionSource ?? 'aml_risk_auto',
      data.amlProfileId ?? null,
      data.riskBand ?? null,
      data.riskLevel ?? null,
      data.riskScore ?? null,
      data.feeAmount ?? null,
      data.feeRuleId ?? null,
      data.triggeredByOrderServiceId ?? null,
      data.orderServiceId ?? null,
      data.status ?? 'created',
      data.skipReason ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateAfterProvision(client, id, patch) {
  const fields = [];
  const params = [];
  let i = 1;
  if (patch.orderServiceId !== undefined) {
    fields.push(`order_service_id = $${i}`);
    params.push(patch.orderServiceId);
    i += 1;
  }
  if (patch.status !== undefined) {
    fields.push(`status = $${i}`);
    params.push(patch.status);
    i += 1;
  }
  if (patch.skipReason !== undefined) {
    fields.push(`skip_reason = $${i}`);
    params.push(patch.skipReason);
    i += 1;
  }
  if (!fields.length) return findById(client, id);
  params.push(id);
  const res = await client.query(
    `UPDATE ${TABLE} SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  findByOrderKeyAndSource,
  findById,
  create,
  updateAfterProvision,
  toRow,
};
