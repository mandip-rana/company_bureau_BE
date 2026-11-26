const { query } = require('../index');

const TABLE = 'client_aml_onboarding_reminders';

async function assertOrderServiceBelongsToClient(orderServiceId, clientId) {
  const res = await query(
    `SELECT os.id
     FROM order_services os
     INNER JOIN orders o ON o.id = os.order_id
     WHERE os.id = $1 AND o.client_id = $2`,
    [orderServiceId, clientId]
  );
  return res.rows[0] || null;
}

async function upsertReminder(data) {
  const res = await query(
    `INSERT INTO ${TABLE} (
       client_id, order_service_id, reminder_interval_days,
       flag_aml, flag_asm, flag_vif, flag_corp, flag_rel,
       initial_subject, initial_message_body_html, next_remind_at,
       last_reminder_sent_at, reminder_send_count, is_active, updated_at
     )
     VALUES (
       $1, $2, $3,
       $4, $5, $6, $7, $8,
       $9, $10, $11,
       NULL, 0, true, NOW()
     )
     ON CONFLICT (client_id, order_service_id)
     DO UPDATE SET
       reminder_interval_days = EXCLUDED.reminder_interval_days,
       flag_aml = EXCLUDED.flag_aml,
       flag_asm = EXCLUDED.flag_asm,
       flag_vif = EXCLUDED.flag_vif,
       flag_corp = EXCLUDED.flag_corp,
       flag_rel = EXCLUDED.flag_rel,
       initial_subject = EXCLUDED.initial_subject,
       initial_message_body_html = EXCLUDED.initial_message_body_html,
       next_remind_at = EXCLUDED.next_remind_at,
       last_reminder_sent_at = NULL,
       reminder_send_count = 0,
       is_active = true,
       updated_at = NOW()
     RETURNING id, client_id, order_service_id, next_remind_at`,
    [
      data.clientId,
      data.orderServiceId,
      data.reminderIntervalDays,
      data.flagAml,
      data.flagAsm,
      data.flagVif,
      data.flagCorp === true,
      data.flagRel === true,
      data.initialSubject,
      data.initialMessageBodyHtml,
      data.nextRemindAt,
    ]
  );
  return res.rows[0];
}

/** Due reminders: active and next_remind_at <= asOf */
async function listDueForProcessing(asOf = new Date()) {
  const res = await query(
    `SELECT r.*, c.email AS client_email,
            COALESCE(NULLIF(TRIM(c.company_name), ''), NULLIF(TRIM(c.primary_contact_name), ''), NULLIF(TRIM(c.contact_name), ''), 'Client') AS client_display_name
     FROM ${TABLE} r
     INNER JOIN clients c ON c.id = r.client_id
     WHERE r.is_active = true
       AND r.next_remind_at <= $1
     ORDER BY r.next_remind_at ASC
     LIMIT 100`,
    [asOf]
  );
  return res.rows;
}

/** Active rows for onboarding-completion sweep (stop reminders when flagged items are done). */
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
  await query(
    `UPDATE ${TABLE} SET is_active = false, updated_at = NOW() WHERE id = $1`,
    [reminderId]
  );
}

module.exports = {
  assertOrderServiceBelongsToClient,
  upsertReminder,
  listDueForProcessing,
  listActiveAfterId,
  markReminderSent,
  deactivate,
};
