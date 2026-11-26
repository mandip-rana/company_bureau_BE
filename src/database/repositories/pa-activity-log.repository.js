const { normalizeId, requireId } = require('../../shared/utils/id.util.js');

const TABLE = 'pa_activity_logs';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: row.pa_client_id != null ? normalizeId(row.pa_client_id) : null,
    managedClientId: row.managed_client_id != null ? normalizeId(row.managed_client_id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    action: row.action,
    oldValue: row.old_value ?? null,
    newValue: row.new_value ?? null,
    performedByUserId:
      row.performed_by_user_id != null ? normalizeId(row.performed_by_user_id) : null,
    performedByPaClientId:
      row.performed_by_pa_client_id != null ? normalizeId(row.performed_by_pa_client_id) : null,
    metadataJson: row.metadata_json ?? null,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (pa_client_id, managed_client_id, order_id, action, old_value, new_value,
       performed_by_user_id, performed_by_pa_client_id, metadata_json)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8::uuid, $9::jsonb)
     RETURNING *`,
    [
      data.paClientId != null ? requireId(data.paClientId, 'pa_client_id') : null,
      data.managedClientId != null ? normalizeId(data.managedClientId) : null,
      data.orderId != null ? normalizeId(data.orderId) : null,
      data.action,
      data.oldValue ?? null,
      data.newValue ?? null,
      data.performedByUserId != null ? normalizeId(data.performedByUserId) : null,
      data.performedByPaClientId != null ? normalizeId(data.performedByPaClientId) : null,
      data.metadataJson == null ? null : JSON.stringify(data.metadataJson),
    ]
  );
  return toRow(res.rows[0]);
}

async function listByPaClientId(client, paClientId, { limit = 50, offset = 0 } = {}) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE pa_client_id = $1::uuid
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [pid, limit, offset]
  );
  return res.rows.map(toRow);
}

module.exports = { create, listByPaClientId, toRow };
