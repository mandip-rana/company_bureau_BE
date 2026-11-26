const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'order_service_documents';

const BASE_SELECT = `
  osd.id,
  osd.order_id,
  osd.service_id,
  osd.stage_id,
  osd.title,
  osd.document_type,
  osd.file_name_original,
  osd.file_key,
  osd.file_url,
  osd.mime_type,
  osd.file_size_bytes,
  osd.uploaded_by_user_id,
  u.first_name AS uploader_first_name,
  u.last_name AS uploader_last_name,
  osd.created_at,
  osd.updated_at
`;

const BASE_FROM = `
  FROM ${TABLE} osd
  LEFT JOIN users u ON u.id = osd.uploaded_by_user_id
`;

function mapRow(row) {
  if (!row) return null;
  const uploaderName = [row.uploader_first_name, row.uploader_last_name].filter(Boolean).join(' ').trim();
  return {
    id: row.id == null ? null : normalizeId(row.id),
    orderId: row.order_id == null ? null : normalizeId(row.order_id),
    serviceId: row.service_id == null ? null : normalizeId(row.service_id),
    stageId: row.stage_id == null ? null : normalizeId(row.stage_id),
    title: row.title,
    documentType: row.document_type ?? null,
    fileNameOriginal: row.file_name_original,
    fileKey: row.file_key,
    fileUrl: row.file_url,
    mimeType: row.mime_type ?? null,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
    uploadedByUserId:
      row.uploaded_by_user_id == null ? null : normalizeId(row.uploaded_by_user_id),
    uploaderDisplayName: uploaderName || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(data) {
  const res = await query(
    `INSERT INTO ${TABLE} (
       order_id, service_id, stage_id, title, document_type,
       file_name_original, file_key, file_url, mime_type, file_size_bytes, uploaded_by_user_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      data.orderId,
      data.serviceId,
      data.stageId,
      data.title,
      data.documentType ?? null,
      data.fileNameOriginal,
      data.fileKey,
      data.fileUrl,
      data.mimeType ?? null,
      data.fileSizeBytes ?? null,
      data.uploadedByUserId ?? null,
    ]
  );
  const insertedId = res.rows[0]?.id;
  if (!insertedId) return null;
  return findByScope(data.orderId, data.serviceId, data.stageId, insertedId);
}

async function findByScope(orderId, serviceId, stageId, documentId) {
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1
       AND osd.service_id = $2
       AND osd.stage_id IS NOT DISTINCT FROM $3
       AND osd.id = $4
       AND COALESCE(osd.is_deleted, false) = false`,
    [orderId, serviceId, stageId, documentId]
  );
  return mapRow(res.rows[0]);
}

async function findById(documentId) {
  const did = normalizeId(documentId);
  if (!did || !isValidId(did)) return null;
  const res = await query(
    `SELECT ${BASE_SELECT}, osd.is_deleted, osd.deleted_at ${BASE_FROM}
     WHERE osd.id = $1
     LIMIT 1`,
    [did]
  );
  const row = res.rows[0];
  if (!row) return null;
  const mapped = mapRow(row);
  return {
    ...mapped,
    isDeleted: row.is_deleted === true,
    deletedAt: row.deleted_at ?? null,
  };
}

async function listByStage(orderId, serviceId, stageId, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE}
     WHERE order_id = $1 AND service_id = $2 AND stage_id = $3 AND COALESCE(is_deleted, false) = false`,
    [orderId, serviceId, stageId]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1
       AND osd.service_id = $2
       AND osd.stage_id = $3
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY osd.created_at DESC, osd.id DESC
     LIMIT $4 OFFSET $5`,
    [orderId, serviceId, stageId, limit, offset]
  );
  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/** All `order_service_documents` rows for an order (any service/stage). */
async function listByOrderId(orderId, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE order_id = $1 AND COALESCE(is_deleted, false) = false`,
    [orderId]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY osd.created_at DESC, osd.id DESC
     LIMIT $2 OFFSET $3`,
    [orderId, limit, offset]
  );
  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Multi-token search (same idea as client_documents): each token must match title, filename, document_type, or uploader.
 */
async function searchByOrderId(orderId, searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const raw = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const tokens = raw.split(/\s+/).filter(Boolean);

  const conditions = ['osd.order_id = $1', 'COALESCE(osd.is_deleted, false) = false'];
  const params = [orderId];
  let idx = 2;

  for (const tok of tokens) {
    const pattern = `%${tok.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    conditions.push(`(
      osd.title ILIKE $${idx} ESCAPE '\\'
      OR osd.file_name_original ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(osd.document_type, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u.first_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u.last_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${idx} ESCAPE '\\'
    )`);
    params.push(pattern);
    idx++;
  }

  const where = conditions.join(' AND ');
  const countRes = await query(`SELECT COUNT(*)::int AS total ${BASE_FROM} WHERE ${where}`, params);
  const total = countRes.rows[0]?.total ?? 0;

  const dataParams = [...params, limit, offset];
  const limParam = dataParams.length - 1;
  const offParam = dataParams.length;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE ${where}
     ORDER BY osd.created_at DESC, osd.id DESC
     LIMIT $${limParam} OFFSET $${offParam}`,
    dataParams
  );

  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

async function listByOrderAndService(orderId, serviceId, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE}
     WHERE order_id = $1 AND service_id = $2 AND COALESCE(is_deleted, false) = false`,
    [orderId, serviceId]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1 AND osd.service_id = $2
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY osd.created_at DESC, osd.id DESC
     LIMIT $3 OFFSET $4`,
    [orderId, serviceId, limit, offset]
  );
  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Count documents on this order line item (any stage_id). Used to validate document_ids on stage email-send.
 */
/**
 * Rows for validated document_ids on stage email-send (order + service, any stage).
 * Order matches the input id array (document_ids request order).
 */
async function findByIdsForOrderAndService(orderId, serviceId, documentIds) {
  const ids = normalizeIds(Array.isArray(documentIds) ? documentIds : []);
  if (ids.length === 0) return [];
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1
       AND osd.service_id = $2
       AND osd.id = ANY($3::uuid[])
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY array_position($3::uuid[], osd.id)`,
    [orderId, serviceId, ids]
  );
  return res.rows.map(mapRow);
}

async function countDocumentsForOrderAndService(orderId, serviceId, documentIds) {
  const ids = normalizeIds(Array.isArray(documentIds) ? documentIds : []);
  if (ids.length === 0) return { count: 0, expected: 0 };
  const res = await query(
    `SELECT COUNT(*)::int AS c
     FROM ${TABLE} osd
     WHERE osd.order_id = $1
       AND osd.service_id = $2
       AND osd.id = ANY($3::uuid[])
       AND COALESCE(osd.is_deleted, false) = false`,
    [orderId, serviceId, ids]
  );
  const count = res.rows[0]?.c ?? 0;
  return { count, expected: ids.length };
}

/**
 * Count documents scoped to a specific runtime stage (order_id + service_id + stage_id).
 */
async function countDocumentsForOrderServiceStage(orderId, serviceId, stageId, documentIds) {
  const ids = normalizeIds(Array.isArray(documentIds) ? documentIds : []);
  if (ids.length === 0) return { count: 0, expected: 0 };
  const res = await query(
    `SELECT COUNT(*)::int AS c
     FROM ${TABLE} osd
     WHERE osd.order_id = $1
       AND osd.service_id = $2
       AND osd.stage_id = $3
       AND osd.id = ANY($4::uuid[])
       AND COALESCE(osd.is_deleted, false) = false`,
    [orderId, serviceId, stageId, ids]
  );
  const count = res.rows[0]?.c ?? 0;
  return { count, expected: ids.length };
}

async function countDocumentsForClientStage(clientId, stageId, documentIds) {
  const ids = normalizeIds(Array.isArray(documentIds) ? documentIds : []);
  if (ids.length === 0) return { count: 0, expected: 0 };
  const res = await query(
    `SELECT COUNT(*)::int AS c
     FROM ${TABLE} osd
     INNER JOIN orders o ON o.id = osd.order_id
     WHERE o.client_id = $1
       AND osd.stage_id = $2
       AND osd.id = ANY($3::uuid[])
       AND COALESCE(osd.is_deleted, false) = false`,
    [clientId, stageId, ids]
  );
  const count = res.rows[0]?.c ?? 0;
  return { count, expected: ids.length };
}

/** Rows for linked documents (id, title, file_url) for reminder HTML. */

/** Rows for a stage where document_type matches (trim, case-insensitive). */
async function listByStageAndDocumentType(orderId, serviceId, stageId, documentType) {
  const dt = String(documentType || '').trim();
  if (!dt) return [];
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1 AND osd.service_id = $2 AND osd.stage_id = $3
       AND LOWER(TRIM(COALESCE(osd.document_type, ''))) = LOWER(TRIM($4))
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY osd.created_at ASC, osd.id ASC`,
    [orderId, serviceId, stageId, dt]
  );
  return res.rows.map(mapRow);
}

/** All rows for order + service (any stage) where document_type matches. Used for constitution merge (A1 & Subs). */
async function listByOrderAndServiceAndDocumentType(orderId, serviceId, documentType) {
  const dt = String(documentType || '').trim();
  if (!dt) return [];
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE osd.order_id = $1 AND osd.service_id = $2
       AND LOWER(TRIM(COALESCE(osd.document_type, ''))) = LOWER(TRIM($3))
       AND COALESCE(osd.is_deleted, false) = false
     ORDER BY osd.stage_id ASC, osd.created_at ASC, osd.id ASC`,
    [orderId, serviceId, dt]
  );
  return res.rows.map(mapRow);
}

async function listByIdsForClientStage(clientId, stageId, documentIds) {
  const ids = normalizeIds(Array.isArray(documentIds) ? documentIds : []);
  if (ids.length === 0) return [];
  const res = await query(
    `SELECT osd.id, osd.title, osd.file_url
     FROM ${TABLE} osd
     INNER JOIN orders o ON o.id = osd.order_id
     WHERE o.client_id = $1
       AND osd.stage_id = $2
       AND osd.id = ANY($3::uuid[])
       AND COALESCE(osd.is_deleted, false) = false`,
    [clientId, stageId, ids]
  );
  return res.rows.map((r) => ({
    id: r.id,
    title: r.title,
    fileUrl: r.file_url,
  }));
}

module.exports = {
  create,
  findById,
  findByScope,
  listByStage,
  listByStageAndDocumentType,
  listByOrderAndServiceAndDocumentType,
  listByOrderId,
  searchByOrderId,
  listByOrderAndService,
  countDocumentsForOrderAndService,
  countDocumentsForOrderServiceStage,
  countDocumentsForClientStage,
  listByIdsForClientStage,
  findByIdsForOrderAndService,
  mapRow,
  listSoftDeletedOlderThan,
  hardDeleteByIds,
  softDeleteById,
};

async function listSoftDeletedOlderThan(client, olderThanDays = 30, limit = 500) {
  const safeDays = Math.max(1, parseInt(olderThanDays, 10) || 30);
  const safeLimit = Math.min(2000, Math.max(1, parseInt(limit, 10) || 500));
  const res = await client.query(
    `SELECT id, file_key
     FROM ${TABLE}
     WHERE is_deleted = true
       AND deleted_at IS NOT NULL
       AND deleted_at <= NOW() - ($1::int * INTERVAL '1 day')
     ORDER BY deleted_at ASC, id ASC
     LIMIT $2`,
    [safeDays, safeLimit]
  );
  return res.rows.map((r) => ({
    id: normalizeId(r.id),
    fileKey: r.file_key != null ? String(r.file_key).trim() : null,
  }));
}

async function hardDeleteByIds(client, ids) {
  const normalized = normalizeIds(Array.isArray(ids) ? ids : []);
  if (!normalized.length) return { deleted: 0 };
  const res = await client.query(`DELETE FROM ${TABLE} WHERE id = ANY($1::uuid[])`, [normalized]);
  return { deleted: res.rowCount || 0 };
}

async function softDeleteById(client, documentId) {
  const did = normalizeId(documentId);
  if (!did || !isValidId(did)) return null;
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_deleted = true, deleted_at = NOW(), updated_at = NOW()
     WHERE id = $1 AND COALESCE(is_deleted, false) = false
     RETURNING id`,
    [did]
  );
  return res.rows[0] ? normalizeId(res.rows[0].id) : null;
}
