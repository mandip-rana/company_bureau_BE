const { normalizeId, requireId } = require('../../shared/utils/id.util.js');
const { normalizeEmailForClientDedupe } = require('../../modules/clients/client-aml-identity.helper');

const TABLE = 'pa_managed_clients';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: normalizeId(row.pa_client_id),
    clientCode: row.client_code ?? null,
    displayName: row.display_name,
    companyName: row.company_name ?? null,
    email: row.email ?? null,
    emailNormalized: row.email_normalized ?? null,
    phone: row.phone ?? null,
    status: row.status ?? 'active',
    orderFormSubmissionId:
      row.order_form_submission_id != null ? normalizeId(row.order_form_submission_id) : null,
    metaJson: row.meta_json ?? null,
    isActive: row.is_active !== false,
    orderCount: row.order_count != null ? Number(row.order_count) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

function normalizeEmailColumn(email) {
  const key = normalizeEmailForClientDedupe(email);
  return key || null;
}

async function countByPaClientId(client, paClientId, { activeOnly = true } = {}) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TABLE}
     WHERE pa_client_id = $1::uuid ${activeOnly ? "AND is_active = true AND status = 'active'" : ''}`,
    [pid]
  );
  return res.rows[0]?.c ?? 0;
}

async function listByPaClientId(client, paClientId, { limit = 50, offset = 0 } = {}) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT mc.*,
            (SELECT COUNT(*)::int FROM orders o WHERE o.managed_client_id = mc.id) AS order_count
     FROM ${TABLE} mc
     WHERE mc.pa_client_id = $1::uuid AND mc.is_active = true
     ORDER BY mc.created_at DESC
     LIMIT $2 OFFSET $3`,
    [pid, limit, offset]
  );
  return res.rows.map(toRow);
}

async function findById(client, id) {
  const mid = requireId(id, 'managed_client_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [mid]);
  return toRow(res.rows[0]);
}

async function findByIdForPaClient(client, id, paClientId) {
  const mid = requireId(id, 'managed_client_id');
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE id = $1::uuid AND pa_client_id = $2::uuid`,
    [mid, pid]
  );
  return toRow(res.rows[0]);
}

async function findByPaClientAndEmailNormalized(client, paClientId, email) {
  const pid = requireId(paClientId, 'pa_client_id');
  const emailNormalized = normalizeEmailColumn(email);
  if (!emailNormalized) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE pa_client_id = $1::uuid
       AND email_normalized = $2
       AND is_active = true
     ORDER BY created_at ASC, id ASC
     LIMIT 1`,
    [pid, emailNormalized]
  );
  return toRow(res.rows[0]);
}

async function create(client, data) {
  const emailNormalized = normalizeEmailColumn(data.email);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (pa_client_id, client_code, display_name, company_name, email, email_normalized, phone, status,
       order_form_submission_id, meta_json)
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9::uuid, $10::jsonb)
     RETURNING *`,
    [
      requireId(data.paClientId, 'pa_client_id'),
      data.clientCode ?? null,
      data.displayName,
      data.companyName ?? null,
      data.email ?? null,
      emailNormalized,
      data.phone ?? null,
      data.status ?? 'active',
      data.orderFormSubmissionId != null ? normalizeId(data.orderFormSubmissionId) : null,
      data.metaJson == null ? null : JSON.stringify(data.metaJson),
    ]
  );
  return toRow(res.rows[0]);
}

async function updateProfile(client, id, data) {
  const mid = requireId(id, 'managed_client_id');
  const emailNormalized =
    data.email !== undefined ? normalizeEmailColumn(data.email) : undefined;
  const res = await client.query(
    `UPDATE ${TABLE}
     SET display_name = COALESCE($2, display_name),
         company_name = COALESCE($3, company_name),
         email = COALESCE($4, email),
         email_normalized = CASE
           WHEN $4 IS NOT NULL THEN $5
           ELSE email_normalized
         END,
         phone = COALESCE($6, phone),
         meta_json = COALESCE($7::jsonb, meta_json),
         updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [
      mid,
      data.displayName ?? null,
      data.companyName ?? null,
      data.email ?? null,
      emailNormalized ?? null,
      data.phone ?? null,
      data.metaJson == null ? null : JSON.stringify(data.metaJson),
    ]
  );
  return toRow(res.rows[0]);
}

module.exports = {
  countByPaClientId,
  listByPaClientId,
  findById,
  findByIdForPaClient,
  findByPaClientAndEmailNormalized,
  create,
  updateProfile,
};
