const { query } = require('../index');

const TABLE = 'order_service_stage_reminders';

async function upsertReminder(data, dbClient = null) {
  const run = dbClient && typeof dbClient.query === 'function' ? dbClient.query.bind(dbClient) : query;
  const params = [
    data.orderId,
    data.stageId,
    data.stageActionId,
    data.reminderIntervalDays,
    data.nextRemindAt,
  ];
  const returning = 'id, order_id, stage_id, stage_action_id, next_remind_at';

  const existing = await run(`SELECT id FROM ${TABLE} WHERE stage_id = $1 LIMIT 1`, [data.stageId]);
  if (existing.rows[0]) {
    const res = await run(
      `UPDATE ${TABLE}
       SET order_id = $1,
           stage_action_id = $3,
           reminder_interval_days = $4,
           next_remind_at = $5,
           last_reminder_sent_at = NULL,
           reminder_send_count = 0,
           is_active = true,
           updated_at = NOW()
       WHERE stage_id = $2
       RETURNING ${returning}`,
      params
    );
    return res.rows[0];
  }

  const res = await run(
    `INSERT INTO ${TABLE} (
       order_id, stage_id, stage_action_id, reminder_interval_days, next_remind_at,
       last_reminder_sent_at, reminder_send_count, is_active, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, NULL, 0, true, NOW())
     RETURNING ${returning}`,
    params
  );
  return res.rows[0];
}

async function listDueForProcessing(asOf = new Date()) {
  const res = await query(
    `SELECT r.*, o.client_id AS client_id, c.email AS client_email,
            COALESCE(NULLIF(TRIM(c.company_name), ''), NULLIF(TRIM(c.primary_contact_name), ''), NULLIF(TRIM(c.contact_name), ''), 'Client') AS client_display_name
     FROM ${TABLE} r
     INNER JOIN orders o ON o.id = r.order_id
     INNER JOIN clients c ON c.id = o.client_id
     WHERE r.is_active = true
       AND r.next_remind_at <= $1
     ORDER BY r.next_remind_at ASC
     LIMIT 100`,
    [asOf]
  );
  return res.rows;
}

async function listActiveAfterId(afterId, limit = 300) {
  const res = await query(
    `SELECT * FROM ${TABLE}
     WHERE is_active = true AND id > $1
     ORDER BY id ASC
     LIMIT $2`,
    [afterId, limit]
  );
  return res.rows;
}

async function markReminderSent(reminderId, nextRemindAt) {
  await query(
    `UPDATE ${TABLE}
     SET last_reminder_sent_at = NOW(),
         reminder_send_count = reminder_send_count + 1,
         next_remind_at = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [reminderId, nextRemindAt]
  );
}

async function deactivate(reminderId) {
  await query(`UPDATE ${TABLE} SET is_active = false, updated_at = NOW() WHERE id = $1`, [reminderId]);
}

module.exports = {
  upsertReminder,
  listDueForProcessing,
  listActiveAfterId,
  markReminderSent,
  deactivate,
};
