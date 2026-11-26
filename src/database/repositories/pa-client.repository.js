const { normalizeId, requireId } = require('../../shared/utils/id.util.js');
const { normalizeEmailForClientDedupe } = require('../../modules/clients/client-aml-identity.helper');

const TABLE = 'pa_clients';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paCode: row.pa_code,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    clientId: row.client_id != null ? normalizeId(row.client_id) : null,
    firmName: row.firm_name,
    contactName: row.contact_name ?? null,
    email: row.email,
    emailNormalized: row.email_normalized,
    phone: row.phone ?? null,
    passwordHash: row.password_hash,
    status: row.status,
    isActive: row.is_active === true,
    mustChangePassword: row.must_change_password === true,
    loginSentAt: row.login_sent_at ?? null,
    lastLoginAt: row.last_login_at ?? null,
    createdByUserId: row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

async function findById(client, id) {
  const pid = requireId(id, 'pa_client_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [pid]);
  return toRow(res.rows[0]);
}

async function findByEmailNormalized(client, email) {
  const key = normalizeEmailForClientDedupe(email);
  if (!key) return null;
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE email_normalized = $1 LIMIT 1`, [
    key,
  ]);
  return toRow(res.rows[0]);
}

async function findByLeadId(client, leadId) {
  const lid = requireId(leadId, 'lead_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE lead_id = $1::uuid LIMIT 1`, [lid]);
  return toRow(res.rows[0]);
}

async function findByClientId(client, crmClientId) {
  const cid = requireId(crmClientId, 'client_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE client_id = $1::uuid LIMIT 1`, [cid]);
  return toRow(res.rows[0]);
}

async function create(client, data) {
  const email = String(data.email || '').trim();
  const emailNormalized = normalizeEmailForClientDedupe(email);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (pa_code, lead_id, client_id, firm_name, contact_name, email, email_normalized, phone,
       password_hash, status, is_active, must_change_password, login_sent_at, created_by_user_id)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::uuid)
     RETURNING *`,
    [
      data.paCode,
      data.leadId != null ? normalizeId(data.leadId) : null,
      data.clientId != null ? normalizeId(data.clientId) : null,
      data.firmName,
      data.contactName ?? null,
      email,
      emailNormalized,
      data.phone ?? null,
      data.passwordHash,
      data.status ?? 'active',
      data.isActive !== false,
      data.mustChangePassword !== false,
      data.loginSentAt ?? null,
      data.createdByUserId != null ? normalizeId(data.createdByUserId) : null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateLoginSent(client, id, at = new Date()) {
  const pid = requireId(id, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET login_sent_at = $2, updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [pid, at]
  );
  return toRow(res.rows[0]);
}

async function updateLastLogin(client, id) {
  const pid = requireId(id, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET last_login_at = NOW(), updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [pid]
  );
  return toRow(res.rows[0]);
}

async function linkClientId(client, id, clientId) {
  const pid = requireId(id, 'pa_client_id');
  const cid = requireId(clientId, 'client_id');
  const res = await client.query(
    `UPDATE ${TABLE} SET client_id = $2::uuid, updated_at = NOW() WHERE id = $1::uuid RETURNING *`,
    [pid, cid]
  );
  return toRow(res.rows[0]);
}

async function updatePassword(client, id, { passwordHash, mustChangePassword = false }) {
  const pid = requireId(id, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET password_hash = $2,
         must_change_password = $3,
         updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [pid, passwordHash, mustChangePassword === true]
  );
  return toRow(res.rows[0]);
}

module.exports = {
  findById,
  findByEmailNormalized,
  findByLeadId,
  findByClientId,
  create,
  updateLoginSent,
  updateLastLogin,
  updatePassword,
  linkClientId,
};
