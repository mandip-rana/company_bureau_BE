const { normalizeId, requireId } = require('../../shared/utils/id.util.js');

const TABLE = 'pa_client_documents';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: normalizeId(row.pa_client_id),
    documentType: row.document_type,
    status: row.status,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    orderFormSubmissionId:
      row.order_form_submission_id != null ? normalizeId(row.order_form_submission_id) : null,
    sentRelianceLetterId:
      row.sent_reliance_letter_id != null ? normalizeId(row.sent_reliance_letter_id) : null,
    fileUrl: row.file_url ?? null,
    fileName: row.file_name ?? null,
    submittedAt: row.submitted_at ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewedByUserId:
      row.reviewed_by_user_id != null ? normalizeId(row.reviewed_by_user_id) : null,
    reviewRemarks: row.review_remarks ?? null,
    crmClientDocumentId:
      row.crm_client_document_id != null ? normalizeId(row.crm_client_document_id) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

async function listByPaClientId(client, paClientId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE pa_client_id = $1::uuid ORDER BY document_type`,
    [pid]
  );
  return res.rows.map(toRow);
}

async function findByPaClientAndType(client, paClientId, documentType) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE pa_client_id = $1::uuid AND document_type = $2::pa_client_document_type_enum`,
    [pid, documentType]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const did = requireId(id, 'document_id');
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [did]);
  return toRow(res.rows[0]);
}

async function upsertForPaClient(client, paClientId, documentType, fields = {}) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `INSERT INTO ${TABLE} (pa_client_id, document_type, status, order_form_request_id,
      order_form_submission_id, sent_reliance_letter_id, file_url, file_name, submitted_at)
     VALUES ($1::uuid, $2::pa_client_document_type_enum, $3::pa_client_document_status_enum,
      $4::uuid, $5::uuid, $6::uuid, $7, $8, $9)
     ON CONFLICT (pa_client_id, document_type) DO UPDATE SET
       status = COALESCE(EXCLUDED.status, ${TABLE}.status),
       order_form_request_id = COALESCE(EXCLUDED.order_form_request_id, ${TABLE}.order_form_request_id),
       order_form_submission_id = COALESCE(EXCLUDED.order_form_submission_id, ${TABLE}.order_form_submission_id),
       sent_reliance_letter_id = COALESCE(EXCLUDED.sent_reliance_letter_id, ${TABLE}.sent_reliance_letter_id),
       file_url = COALESCE(EXCLUDED.file_url, ${TABLE}.file_url),
       file_name = COALESCE(EXCLUDED.file_name, ${TABLE}.file_name),
       submitted_at = COALESCE(EXCLUDED.submitted_at, ${TABLE}.submitted_at),
       updated_at = NOW()
     RETURNING *`,
    [
      pid,
      documentType,
      fields.status ?? 'pending',
      fields.orderFormRequestId ?? null,
      fields.orderFormSubmissionId ?? null,
      fields.sentRelianceLetterId ?? null,
      fields.fileUrl ?? null,
      fields.fileName ?? null,
      fields.submittedAt ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateUpload(client, id, { fileUrl, fileName, crmClientDocumentId }) {
  const did = requireId(id, 'document_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET file_url = $2,
         file_name = $3,
         crm_client_document_id = COALESCE($4::uuid, crm_client_document_id),
         status = 'under_review'::pa_client_document_status_enum,
         submitted_at = COALESCE(submitted_at, NOW()),
         updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [did, fileUrl, fileName ?? null, crmClientDocumentId ?? null]
  );
  return toRow(res.rows[0]);
}

async function updateReview(client, id, { status, reviewedByUserId, reviewRemarks }) {
  const did = requireId(id, 'document_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = $2::pa_client_document_status_enum,
         reviewed_at = NOW(),
         reviewed_by_user_id = $3::uuid,
         review_remarks = $4,
         updated_at = NOW()
     WHERE id = $1::uuid
     RETURNING *`,
    [did, status, reviewedByUserId ?? null, reviewRemarks ?? null]
  );
  return toRow(res.rows[0]);
}

async function countPendingByPaClientId(client, paClientId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TABLE}
     WHERE pa_client_id = $1::uuid AND status IN ('pending', 'under_review', 'rejected')`,
    [pid]
  );
  return res.rows[0]?.c ?? 0;
}

module.exports = {
  listByPaClientId,
  findByPaClientAndType,
  findById,
  upsertForPaClient,
  updateUpload,
  updateReview,
  countPendingByPaClientId,
};
