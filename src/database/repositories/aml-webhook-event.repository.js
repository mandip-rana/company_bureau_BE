const TABLE = 'aml_webhook_events';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id != null ? Number(row.event_id) : null,
    eventType: row.event_type,
    payload: row.payload ?? null,
    processed: row.processed === true,
    error: row.error ?? null,
    createdAt: row.created_at,
  };
}

async function findByEventId(client, eventId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE event_id = $1`, [eventId]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (event_id, event_type, payload, processed, error)
     VALUES ($1, $2, $3::jsonb, $4, $5)
     RETURNING *`,
    [
      data.eventId,
      data.eventType,
      data.payload == null ? null : JSON.stringify(data.payload),
      data.processed === true,
      data.error ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function markProcessed(client, id, error = null) {
  await client.query(
    `UPDATE ${TABLE} SET processed = true, error = $2 WHERE id = $1`,
    [id, error]
  );
}

module.exports = {
  toRow,
  findByEventId,
  create,
  markProcessed,
};
