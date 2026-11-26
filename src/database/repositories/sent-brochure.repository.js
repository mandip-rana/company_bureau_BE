const TABLE = 'sent_brochures';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    subject: row.subject,
    body: row.body,
    brochureIds: row.brochure_ids || [],
    orderFormId: row.order_form_id ?? null,
    mailboxId: row.mailbox_id ?? null,
    sentByUserId: row.sent_by_user_id ?? null,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (lead_id, subject, body, brochure_ids, order_form_id, mailbox_id, sent_by_user_id)
     VALUES ($1, $2, $3, $4::uuid[], $5, $6, $7)
     RETURNING id, lead_id, subject, body, brochure_ids, order_form_id, mailbox_id, sent_by_user_id, sent_at, created_at`,
    [
      data.leadId,
      data.subject,
      data.body,
      data.brochureIds || [],
      data.orderFormId ?? null,
      data.mailboxId ?? null,
      data.sentByUserId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE lead_id = $1 ORDER BY sent_at DESC, id DESC`,
    [leadId]
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  create,
  findById,
  listByLeadId,
};
