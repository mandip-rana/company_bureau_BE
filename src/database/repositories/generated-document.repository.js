const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'generated_documents';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    serviceId: row.service_id != null ? normalizeId(row.service_id) : null,
    templateId: row.template_id != null ? normalizeId(row.template_id) : null,
    documentType: row.document_type,
    htmlContent: row.html_content,
    pdfUrl: row.pdf_url,
    status: row.status,
    version: row.version != null ? Number(row.version) : null,
    createdBy: row.created_by != null ? Number(row.created_by) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Insert a new draft row; version = max(existing for same order+service+template) + 1, or 1.
 */
async function insertDraft({
  orderId,
  serviceId,
  templateId,
  documentType,
  htmlContent,
  createdByUserId,
}) {
  const res = await query(
    `INSERT INTO ${TABLE} (
       order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at
     )
     SELECT $1, $2, $3, $4, $5, NULL, 'draft', sub.next_version, $6, NOW(), NOW()
     FROM (
       SELECT COALESCE(MAX(version), 0) + 1 AS next_version
       FROM ${TABLE}
       WHERE order_id = $1 AND service_id = $2 AND template_id = $3
     ) sub
     RETURNING id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at`,
    [orderId, serviceId, templateId, documentType, htmlContent, createdByUserId ?? null]
  );
  return mapRow(res.rows[0]);
}

async function findById(documentId) {
  const res = await query(
    `SELECT id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at
     FROM ${TABLE}
     WHERE id = $1
     LIMIT 1`,
    [documentId]
  );
  return mapRow(res.rows[0]);
}

async function findByOrderIdAndServiceId(orderId, serviceId) {
  const res = await query(
    `SELECT id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at
     FROM ${TABLE}
     WHERE order_id = $1 AND service_id = $2
     ORDER BY created_at DESC`,
    [orderId, serviceId]
  );
  return res.rows.map(mapRow);
}

async function findFinalsByOrderIdAndServiceId(orderId, serviceId) {
  const res = await query(
    `SELECT id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at
     FROM ${TABLE}
     WHERE order_id = $1 AND service_id = $2 AND status = 'final'
     ORDER BY created_at DESC`,
    [orderId, serviceId]
  );
  return res.rows.map(mapRow);
}

/**
 * Final rows with a PDF URL for this order + service. Used to validate generated_document_ids on stage email-send.
 */
/**
 * Final generated rows with PDF for validated generated_document_ids (same order as input ids).
 */
async function findFinalWithPdfByIdsForOrderAndService(orderId, serviceId, generatedDocumentIds) {
  const ids = Array.isArray(generatedDocumentIds) ? [...new Set(normalizeIds(generatedDocumentIds))] : [];
  if (ids.length === 0) return [];
  const res = await query(
    `SELECT id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at
     FROM ${TABLE}
     WHERE order_id = $1
       AND service_id = $2
       AND status = 'final'
       AND pdf_url IS NOT NULL
       AND TRIM(pdf_url) <> ''
       AND id = ANY($3::uuid[])
     ORDER BY array_position($3::uuid[], id)`,
    [orderId, serviceId, ids]
  );
  return res.rows.map(mapRow);
}

async function countFinalWithPdfForOrderAndService(orderId, serviceId, generatedDocumentIds) {
  const ids = Array.isArray(generatedDocumentIds) ? [...new Set(normalizeIds(generatedDocumentIds))] : [];
  if (ids.length === 0) return { count: 0, expected: 0 };
  const res = await query(
    `SELECT COUNT(*)::int AS c
     FROM ${TABLE} gd
     WHERE gd.order_id = $1
       AND gd.service_id = $2
       AND gd.status = 'final'
       AND gd.pdf_url IS NOT NULL
       AND TRIM(gd.pdf_url) <> ''
       AND gd.id = ANY($3::uuid[])`,
    [orderId, serviceId, ids]
  );
  const count = res.rows[0]?.c ?? 0;
  return { count, expected: ids.length };
}

async function updatePdfUrlAndStatus(documentId, pdfUrl, status) {
  const res = await query(
    `UPDATE ${TABLE}
     SET pdf_url = $2, status = $3, updated_at = NOW()
     WHERE id = $1
     RETURNING id, order_id, service_id, template_id, document_type, html_content, pdf_url, status, version, created_by, created_at, updated_at`,
    [documentId, pdfUrl, status]
  );
  return mapRow(res.rows[0]);
}

module.exports = {
  insertDraft,
  findById,
  findByOrderIdAndServiceId,
  findFinalsByOrderIdAndServiceId,
  countFinalWithPdfForOrderAndService,
  findFinalWithPdfByIdsForOrderAndService,
  updatePdfUrlAndStatus,
  mapRow,
};
