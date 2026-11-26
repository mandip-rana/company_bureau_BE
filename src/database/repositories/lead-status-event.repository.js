const TABLE = 'lead_status_events';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    eventType: row.event_type,
    reason: row.reason ?? null,
    note: row.note ?? null,
    lostReason: row.lost_reason ?? null,
    doNotContact: row.do_not_contact === true,
    createdByUserId: row.created_by_user_id ?? null,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (lead_id, event_type, reason, note, lost_reason, do_not_contact, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, lead_id, event_type, reason, note, lost_reason, do_not_contact, created_by_user_id, created_at`,
    [
      data.leadId,
      data.eventType,
      data.reason ?? null,
      data.note ?? null,
      data.lostReason ?? null,
      data.doNotContact === true,
      data.createdByUserId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

module.exports = { toRow, create };
