const TABLE = 'task_reminder_events';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    taskId: row.task_id,
    userId: row.user_id,
    subject: row.subject,
    body: row.body,
    scheduledAt: row.scheduled_at,
    sentAt: row.sent_at,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (task_id, user_id, subject, body, scheduled_at, status)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      data.taskId,
      data.userId,
      data.subject,
      data.body ?? null,
      data.scheduledAt,
      data.status ?? 'PENDING',
    ]
  );
  return toRow(res.rows[0]);
}

async function findDueForUpdate(client, now, limit = 50) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE status = 'PENDING' AND scheduled_at <= $1
     ORDER BY scheduled_at ASC, id ASC
     LIMIT $2
     FOR UPDATE SKIP LOCKED`,
    [now, limit]
  );
  return res.rows.map(toRow);
}

async function markSent(client, id, at) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'SENT', sent_at = $2
     WHERE id = $1`,
    [id, at]
  );
}

async function markFailed(client, id, errorMessage) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'FAILED', error_message = $2
     WHERE id = $1`,
    [id, errorMessage || null]
  );
}

async function cancelPendingForTask(client, taskId) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'CANCELLED'
     WHERE task_id = $1 AND status = 'PENDING'`,
    [taskId]
  );
}

module.exports = {
  toRow,
  create,
  findDueForUpdate,
  markSent,
  markFailed,
  cancelPendingForTask,
};

