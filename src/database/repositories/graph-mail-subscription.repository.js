const TABLE = 'graph_mail_subscriptions';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    mailboxEmail: row.mailbox_email,
    mailboxType: row.mailbox_type,
    graphSubscriptionId: row.graph_subscription_id,
    resourcePath: row.resource_path,
    clientState: row.client_state,
    expiresAt: row.expires_at,
    isActive: row.is_active === true,
  };
}

async function upsert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (mailbox_email, mailbox_type, graph_subscription_id, resource_path, client_state, expires_at, is_active, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, true, NOW())
     ON CONFLICT (graph_subscription_id)
     DO UPDATE SET expires_at = EXCLUDED.expires_at, is_active = true, updated_at = NOW()
     RETURNING *`,
    [
      data.mailboxEmail,
      data.mailboxType,
      data.graphSubscriptionId,
      data.resourcePath,
      data.clientState,
      data.expiresAt,
    ]
  );
  return toRow(res.rows[0]);
}

async function findExpiringSoon(client, withinHours = 24) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE is_active = true AND expires_at < NOW() + ($1::text || ' hours')::interval
     ORDER BY expires_at ASC`,
    [String(withinHours)]
  );
  return res.rows.map(toRow);
}

async function deactivate(client, graphSubscriptionId) {
  await client.query(
    `UPDATE ${TABLE} SET is_active = false, updated_at = NOW() WHERE graph_subscription_id = $1`,
    [graphSubscriptionId]
  );
}

module.exports = {
  upsert,
  findExpiringSoon,
  deactivate,
  toRow,
};
