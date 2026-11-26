const { normalizeId, isValidId } = require('../../shared/utils/id.util.js');

const TABLE = 'formation_compliance_reminders';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    orderId: normalizeId(row.order_id),
    formationOrderServiceId: normalizeId(row.formation_order_service_id),
    clientId: normalizeId(row.client_id),
    reminderType: row.reminder_type,
    incorporationDate: row.incorporation_date,
    scheduledAt: row.scheduled_at,
    sentAt: row.sent_at ?? null,
    isActive: row.is_active === true,
    createdByUserId: row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listByOrderId(client, orderId) {
  const oid = normalizeId(orderId);
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE order_id = $1::uuid ORDER BY reminder_type ASC`,
    [oid]
  );
  return res.rows.map(toRow);
}

async function findByOrderAndType(client, orderId, reminderType) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE order_id = $1::uuid AND reminder_type = $2 LIMIT 1`,
    [normalizeId(orderId), reminderType]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function upsertReminder(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_id, formation_order_service_id, client_id, reminder_type,
       incorporation_date, scheduled_at, sent_at, is_active, created_by_user_id, updated_at)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6, NULL, true, $7::uuid, NOW())
     ON CONFLICT (order_id, reminder_type)
     DO UPDATE SET
       formation_order_service_id = EXCLUDED.formation_order_service_id,
       client_id = EXCLUDED.client_id,
       incorporation_date = EXCLUDED.incorporation_date,
       scheduled_at = EXCLUDED.scheduled_at,
       is_active = true,
       created_by_user_id = COALESCE(EXCLUDED.created_by_user_id, ${TABLE}.created_by_user_id),
       updated_at = NOW()
     WHERE ${TABLE}.sent_at IS NULL
     RETURNING *`,
    [
      normalizeId(data.orderId),
      normalizeId(data.formationOrderServiceId),
      normalizeId(data.clientId),
      data.reminderType,
      data.incorporationDate,
      data.scheduledAt,
      data.createdByUserId ?? null,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deactivatePendingByOrderAndType(client, orderId, reminderType) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_active = false, updated_at = NOW()
     WHERE order_id = $1::uuid
       AND reminder_type = $2
       AND sent_at IS NULL
     RETURNING *`,
    [normalizeId(orderId), reminderType]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listDueForProcessing(client, asOf = new Date()) {
  const res = await client.query(
    `SELECT r.*,
            c.email AS client_email,
            COALESCE(
              NULLIF(TRIM(c.primary_contact_name), ''),
              NULLIF(TRIM(c.contact_name), ''),
              NULLIF(TRIM(c.company_name), ''),
              'Client'
            ) AS client_display_name,
            COALESCE(NULLIF(TRIM(c.company_name), ''), NULLIF(TRIM(os.company_no), ''), 'your company') AS company_display_name
     FROM ${TABLE} r
     INNER JOIN clients c ON c.id = r.client_id
     INNER JOIN order_services os ON os.id = r.formation_order_service_id
     WHERE r.is_active = true
       AND r.sent_at IS NULL
       AND r.scheduled_at <= $1
     ORDER BY r.scheduled_at ASC
     LIMIT 100`,
    [asOf]
  );
  return res.rows;
}

async function markSent(client, reminderId) {
  await client.query(
    `UPDATE ${TABLE}
     SET sent_at = NOW(), is_active = false, updated_at = NOW()
     WHERE id = $1::uuid`,
    [normalizeId(reminderId)]
  );
}

async function deactivate(client, reminderId) {
  await client.query(
    `UPDATE ${TABLE} SET is_active = false, updated_at = NOW() WHERE id = $1::uuid`,
    [normalizeId(reminderId)]
  );
}

module.exports = {
  toRow,
  listByOrderId,
  findByOrderAndType,
  upsertReminder,
  deactivatePendingByOrderAndType,
  listDueForProcessing,
  markSent,
  deactivate,
};
