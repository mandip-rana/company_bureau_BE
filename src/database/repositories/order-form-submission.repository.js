const TABLE = 'order_form_submissions';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    orderFormRequestId: row.order_form_request_id,
    formationType: row.formation_type,
    formVersion: row.form_version ?? 'v1',
    metaJson: row.meta_json,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const metaJson = data.metaJson == null ? null : JSON.stringify(data.metaJson);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (lead_id, order_form_request_id, formation_type, form_version, meta_json, pa_client_id, managed_client_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::uuid, $7::uuid)
     RETURNING *`,
    [
      data.leadId,
      data.orderFormRequestId,
      data.formationType || 'company',
      data.formVersion || 'v1',
      metaJson,
      data.paClientId ?? null,
      data.managedClientId ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const { requireId } = require('../../shared/utils/id.util.js');
  const sid = requireId(id, 'submission_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [sid]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestByManagedClientId(client, managedClientId) {
  const { requireId } = require('../../shared/utils/id.util.js');
  const mid = requireId(managedClientId, 'managed_client_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE managed_client_id = $1::uuid
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [mid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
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

async function findLatestOnboardingByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT ofs.*
     FROM ${TABLE} ofs
     INNER JOIN order_form_requests ofr ON ofr.id = ofs.order_form_request_id
     WHERE ofs.lead_id = $1::uuid
       AND ofr.request_type = 'onboarding_form'
     ORDER BY ofs.created_at DESC, ofs.id DESC
     LIMIT 1`,
    [leadId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestOnboardingByPaClientId(client, paClientId) {
  const { requireId } = require('../../shared/utils/id.util.js');
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT ofs.*
     FROM ${TABLE} ofs
     INNER JOIN order_form_requests ofr ON ofr.id = ofs.order_form_request_id
     WHERE ofs.pa_client_id = $1::uuid
       AND ofr.request_type = 'onboarding_form'
     ORDER BY ofs.created_at DESC, ofs.id DESC
     LIMIT 1`,
    [pid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function existsByLeadId(client, leadId) {
  const res = await client.query(`SELECT 1 FROM ${TABLE} WHERE lead_id = $1 LIMIT 1`, [leadId]);
  return (res.rowCount ?? 0) > 0;
}

async function updateMetaJsonById(client, submissionId, metaJson) {
  const { requireId } = require('../../shared/utils/id.util.js');
  const sid = requireId(submissionId, 'submission_id');
  const payload =
    metaJson == null ? '{}' : typeof metaJson === 'string' ? metaJson : JSON.stringify(metaJson);
  const res = await client.query(
    `UPDATE ${TABLE} SET meta_json = $2::jsonb WHERE id = $1::uuid RETURNING *`,
    [sid, payload]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  create,
  findById,
  findLatestByLead,
  findLatestByManagedClientId,
  findLatestOnboardingByLeadId,
  findLatestOnboardingByPaClientId,
  existsByLeadId,
  updateMetaJsonById,
};
