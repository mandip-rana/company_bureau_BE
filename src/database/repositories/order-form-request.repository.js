const TABLE = 'order_form_requests';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    email: row.email,
    formationType: row.formation_type,
    token: row.token,
    status: row.status,
    expiresAt: row.expires_at,
    sentAt: row.sent_at,
    openedAt: row.opened_at ?? null,
    submittedAt: row.submitted_at ?? null,
    expiredAt: row.expired_at ?? null,
    formVersion: row.form_version ?? 'v1',
    paClientId: row.pa_client_id != null ? String(row.pa_client_id) : null,
    managedClientId: row.managed_client_id != null ? String(row.managed_client_id) : null,
    clientId: row.client_id != null ? String(row.client_id) : null,
    requestType: row.request_type ?? 'order_form',
    source: row.source ?? 'crm',
    mailboxId: row.mailbox_id ?? null,
    subject: row.subject ?? null,
    body: row.body ?? null,
    createdByUserId: row.created_by_user_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (lead_id, email, formation_type, token, status, expires_at, sent_at, mailbox_id, subject, body, created_by_user_id, form_version,
       pa_client_id, request_type, source, managed_client_id, client_id)
     VALUES ($1, $2, $3, $4, 'sent', $5, NOW(), $6, $7, $8, $9, $10, $11::uuid, $12, $13, $14::uuid, $15::uuid)
     RETURNING *`,
    [
      data.leadId,
      data.email,
      data.formationType || 'company',
      data.token,
      data.expiresAt,
      data.mailboxId ?? null,
      data.subject ?? null,
      data.body ?? null,
      data.createdByUserId ?? null,
      data.formVersion ?? 'v1',
      data.paClientId ?? null,
      data.requestType ?? 'order_form',
      data.source ?? 'crm',
      data.managedClientId ?? null,
      data.clientId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByIds(client, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = ANY($1::uuid[])`, [ids]);
  return res.rows.map(toRow);
}

async function findByToken(client, token) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE token = $1`, [token]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByTokenForUpdate(client, token) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE token = $1 FOR UPDATE`, [token]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function expireActiveByLead(client, leadId, formationType = 'company') {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'expired', expired_at = COALESCE(expired_at, NOW()), updated_at = NOW()
     WHERE lead_id = $1
       AND formation_type = $2
       AND status IN ('sent', 'opened')`,
    [leadId, formationType]
  );
}

async function expireActiveOnboardingByLead(client, leadId) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'expired', expired_at = COALESCE(expired_at, NOW()), updated_at = NOW()
     WHERE lead_id = $1
       AND request_type = 'onboarding_form'
       AND status IN ('sent', 'opened')`,
    [leadId]
  );
}

async function findLatestOnboardingByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE lead_id = $1::uuid AND request_type = 'onboarding_form'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [leadId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestOnboardingByLeadIds(client, leadIds) {
  const ids = [...new Set((leadIds || []).filter((id) => id != null && String(id).trim() !== ''))];
  if (!ids.length) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE lead_id = ANY($1::uuid[]) AND request_type = 'onboarding_form'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [ids]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestOnboardingByPaClientId(client, paClientId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE pa_client_id = $1::uuid AND request_type = 'onboarding_form'
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [paClientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestOnboardingByRequestEmail(client, email) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE request_type = 'onboarding_form'
       AND LOWER(TRIM(email)) = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [key]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Active PA onboarding token request (sent email, not yet submitted). */
async function findPendingOnboardingByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE lead_id = $1::uuid
       AND request_type = 'onboarding_form'
       AND status IN ('sent', 'opened')
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [leadId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findPendingOnboardingByEmailNormalized(client, emailNormalized) {
  if (!emailNormalized || !String(emailNormalized).trim()) return null;
  const key = String(emailNormalized).trim().toLowerCase();
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE request_type = 'onboarding_form'
       AND status IN ('sent', 'opened')
       AND LOWER(TRIM(email)) = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [key]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Match pending onboarding by request email or linked lead enquiry email (Gmail dedupe rules).
 */
async function findPendingOnboardingByDedupeEmail(client, dedupeKey) {
  if (!dedupeKey || !String(dedupeKey).trim()) return null;
  const key = String(dedupeKey).trim().toLowerCase();
  const res = await client.query(
    `SELECT ofr.*
     FROM ${TABLE} ofr
     LEFT JOIN leads l ON l.id = ofr.lead_id
     LEFT JOIN enquiries e ON e.id = l.enquiry_id
     WHERE ofr.request_type = 'onboarding_form'
       AND ofr.status IN ('sent', 'opened')
       AND (
         LOWER(TRIM(ofr.email)) = $1
         OR (
           CASE
             WHEN RIGHT(LOWER(TRIM(COALESCE(e.email, ''))), 10) = '@gmail.com'
                  OR RIGHT(LOWER(TRIM(COALESCE(e.email, ''))), 14) = '@googlemail.com'
             THEN regexp_replace(split_part(LOWER(TRIM(e.email)), '@', 1), '\\+.*$', '')
                  || '@'
                  || split_part(LOWER(TRIM(e.email)), '@', 2)
             ELSE LOWER(TRIM(e.email))
           END
         ) = $1
       )
     ORDER BY ofr.created_at DESC, ofr.id DESC
     LIMIT 1`,
    [key]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markOpenedIfSent(client, id) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'opened', opened_at = COALESCE(opened_at, NOW()), updated_at = NOW()
     WHERE id = $1 AND status = 'sent'
     RETURNING *`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markSubmitted(client, id) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'submitted', submitted_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [id]
  );
}

/**
 * Insert a request row already in `submitted` state (direct / token-less form submit after lead exists).
 * Uses a fresh unique token for DB constraint; link is not emailed.
 */
async function createAlreadySubmitted(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (lead_id, email, formation_type, token, status, expires_at, sent_at, submitted_at, form_version, created_by_user_id)
     VALUES ($1, $2, $3, $4, 'submitted', NULL, NOW(), NOW(), $5, $6)
     RETURNING *`,
    [
      data.leadId,
      data.email,
      data.formationType || 'company',
      data.token,
      data.formVersion ?? 'v1',
      data.createdByUserId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findLatestByLead(client, leadId, formationType = null) {
  const params = [leadId];
  let where = 'lead_id = $1';
  if (formationType) {
    params.push(formationType);
    where += ` AND formation_type = $${params.length}`;
  }
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function expireDueRequests(client) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'expired', expired_at = COALESCE(expired_at, NOW()), updated_at = NOW()
     WHERE expires_at IS NOT NULL
       AND expires_at < NOW()
       AND status IN ('sent', 'opened')
     RETURNING id`
  );
  return res.rowCount || 0;
}

async function existsByLeadId(client, leadId) {
  const res = await client.query(`SELECT 1 FROM ${TABLE} WHERE lead_id = $1 LIMIT 1`, [leadId]);
  return (res.rowCount ?? 0) > 0;
}

async function hasSubmittedByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT 1 FROM ${TABLE} WHERE lead_id = $1 AND status = 'submitted' LIMIT 1`,
    [leadId]
  );
  return (res.rowCount ?? 0) > 0;
}

module.exports = {
  toRow,
  create,
  createAlreadySubmitted,
  findById,
  findByIds,
  findByToken,
  findByTokenForUpdate,
  expireActiveByLead,
  expireActiveOnboardingByLead,
  findLatestOnboardingByLeadId,
  findLatestOnboardingByLeadIds,
  findLatestOnboardingByPaClientId,
  findLatestOnboardingByRequestEmail,
  findPendingOnboardingByLeadId,
  findPendingOnboardingByEmailNormalized,
  findPendingOnboardingByDedupeEmail,
  markOpenedIfSent,
  markSubmitted,
  findLatestByLead,
  expireDueRequests,
  existsByLeadId,
  hasSubmittedByLeadId,
};
