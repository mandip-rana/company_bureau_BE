const TABLE = 'order_service_stage_events';
const { withRequestIdMetadata } = require('../../infrastructure/request-context/request-context');

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderServiceId: row.order_service_id,
    fromStageId: row.from_stage_id ?? null,
    toStageId: row.to_stage_id ?? null,
    action: row.action,
    note: row.note ?? null,
    metadata: row.metadata ?? null,
    performedByUserId: row.performed_by_user_id ?? null,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_service_id, from_stage_id, to_stage_id, action, note, metadata, performed_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     RETURNING *`,
    [
      data.orderServiceId,
      data.fromStageId ?? null,
      data.toStageId ?? null,
      data.action,
      data.note ?? null,
      JSON.stringify(withRequestIdMetadata(data.metadata)),
      data.performedByUserId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function listByOrderId(client, orderId) {
  const res = await client.query(
    `SELECT e.*
     FROM ${TABLE} e
     JOIN order_services os ON os.id = e.order_service_id
     WHERE os.order_id = $1
     ORDER BY e.created_at DESC, e.id DESC`,
    [orderId]
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  create,
  listByOrderId,
};
