const TABLE = 'aml_idv_sessions';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    amlPartyId: row.aml_party_id,
    externalSessionId: row.external_session_id != null ? Number(row.external_session_id) : null,
    accessToken: row.access_token,
    status: row.status,
    result: row.result ?? null,
    sessionUrl: row.session_url ?? null,
    webhookLastEventAt: row.webhook_last_event_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findByExternalSessionId(client, externalSessionId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE external_session_id = $1`, [externalSessionId]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByProfileId(client, profileId) {
  const res = await client.query(
    `SELECT s.*
     FROM ${TABLE} s
     JOIN aml_parties p ON p.id = s.aml_party_id
     WHERE p.aml_profile_id = $1
     ORDER BY s.created_at ASC`,
    [profileId]
  );
  return res.rows.map(toRow);
}

async function findOpenSessionForParty(client, partyId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE aml_party_id = $1 AND status IN ('pending', 'in_progress', 'awaiting_review')
     ORDER BY id DESC
     LIMIT 1`,
    [partyId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (aml_party_id, external_session_id, access_token, status, result, session_url)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      data.amlPartyId,
      data.externalSessionId,
      data.accessToken,
      data.status ?? 'in_progress',
      data.result ?? null,
      data.sessionUrl ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateStatus(client, id, { status, result, webhookLastEventAt }) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = COALESCE($2, status),
         result = COALESCE($3, result),
         webhook_last_event_at = COALESCE($4, webhook_last_event_at),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status ?? null, result ?? null, webhookLastEventAt ?? null]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  findByExternalSessionId,
  listByProfileId,
  findOpenSessionForParty,
  create,
  updateStatus,
};
