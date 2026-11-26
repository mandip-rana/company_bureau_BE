const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'order_form_unlinked';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    rawPayload: row.raw_payload,
    metaJson: row.meta_json,
    email: row.email,
    emailNormalized: row.email_normalized,
    formationType: row.formation_type,
    formVersion: row.form_version ?? 'v1',
    status: row.status,
    errorMessage: row.error_message ?? null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    processingStartedAt: row.processing_started_at,
    processedAt: row.processed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const EMAIL_MAX = 255;

function clampEmail(value) {
  if (value == null) return '';
  const s = String(value).trim();
  if (!s) return '';
  return s.length > EMAIL_MAX ? s.slice(0, EMAIL_MAX) : s;
}

async function create(client, data) {
  const rawPayload =
    data.rawPayload != null && typeof data.rawPayload === 'object'
      ? JSON.stringify(data.rawPayload)
      : data.rawPayload;
  const metaJson =
    data.metaJson != null && typeof data.metaJson === 'object'
      ? JSON.stringify(data.metaJson)
      : data.metaJson;
  const email = clampEmail(data.email);
  const emailNormalized = clampEmail(data.emailNormalized);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (raw_payload, meta_json, email, email_normalized, formation_type, form_version, status)
     VALUES ($1::jsonb, $2::jsonb, $3, $4, $5, $6, 'pending')
     RETURNING *`,
    [
      rawPayload,
      metaJson,
      email,
      emailNormalized,
      data.formationType || 'company',
      data.formVersion || 'v1',
    ]
  );
  return toRow(res.rows[0]);
}

async function findByIdForUpdate(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1 FOR UPDATE`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateStatus(client, id, status, extra = {}) {
  const fields = ['status = $2::order_form_unlinked_status_enum', 'updated_at = NOW()'];
  const params = [id, status];
  let i = 3;
  if (extra.errorMessage != null) {
    fields.push(`error_message = $${i}`);
    params.push(String(extra.errorMessage).slice(0, 5000));
    i += 1;
  }
  if (extra.leadId != null) {
    fields.push(`lead_id = $${i}`);
    params.push(normalizeId(extra.leadId));
    i += 1;
  }
  if (extra.orderFormRequestId != null) {
    fields.push(`order_form_request_id = $${i}`);
    params.push(normalizeId(extra.orderFormRequestId));
    i += 1;
  }
  if (extra.clearErrorMessage === true) {
    fields.push('error_message = NULL');
  }
  if (status === 'processing') {
    fields.push('processing_started_at = COALESCE(processing_started_at, NOW())');
  }
  if (status === 'completed' || status === 'failed' || status === 'skipped_existing_lead') {
    fields.push('processed_at = NOW()');
  }
  await client.query(`UPDATE ${TABLE} SET ${fields.join(', ')} WHERE id = $1`, params);
}

module.exports = {
  TABLE,
  toRow,
  create,
  findByIdForUpdate,
  updateStatus,
};
