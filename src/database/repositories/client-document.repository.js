const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'client_documents';

const BASE_SELECT = `
  cd.id,
  cd.client_id,
  cd.title,
  cd.document_type_id,
  dto.label AS document_type_label,
  cd.file_name_original,
  cd.file_key,
  cd.file_url,
  cd.mime_type,
  cd.file_size_bytes,
  cd.uploaded_by_user_id,
  u.first_name AS uploader_first_name,
  u.last_name AS uploader_last_name,
  cd.created_at,
  cd.updated_at
`;

const BASE_FROM = `
  FROM ${TABLE} cd
  LEFT JOIN dropdown_options dto ON dto.id = cd.document_type_id
  LEFT JOIN users u ON u.id = cd.uploaded_by_user_id
`;

function mapRow(row) {
  if (!row) return null;
  const uploaderName = [row.uploader_first_name, row.uploader_last_name].filter(Boolean).join(' ').trim();
  return {
    id: row.id,
    clientId: row.client_id,
    title: row.title,
    documentTypeId: row.document_type_id,
    documentTypeLabel: row.document_type_label ?? null,
    fileNameOriginal: row.file_name_original,
    fileKey: row.file_key,
    fileUrl: row.file_url,
    mimeType: row.mime_type ?? null,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
    uploadedByUserId: row.uploaded_by_user_id ?? null,
    uploaderDisplayName: uploaderName || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Rows from list/search that merge `client_documents` + client's `order_service_documents`. */
function mapUnifiedRow(row) {
  if (!row) return null;
  const uploaderName = [row.uploader_first_name, row.uploader_last_name].filter(Boolean).join(' ').trim();
  return {
    source: row.doc_source === 'order' ? 'order' : 'client',
    id: row.doc_id == null ? null : normalizeId(row.doc_id) ?? row.doc_id,
    title: row.title,
    documentTypeId: row.document_type_id == null ? null : normalizeId(row.document_type_id),
    documentTypeLabel: row.document_type_label ?? null,
    fileNameOriginal: row.file_name_original,
    fileKey: row.file_key,
    fileUrl: row.file_url,
    mimeType: row.mime_type ?? null,
    fileSizeBytes: row.file_size_bytes != null ? Number(row.file_size_bytes) : null,
    uploaderDisplayName: uploaderName || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    orderId: row.order_id == null ? null : normalizeId(row.order_id) ?? row.order_id,
    orderCode: row.order_code ?? null,
  };
}

const UNIFIED_CLIENT_SELECT = `
  SELECT
    'client'::text AS doc_source,
    cd.id AS doc_id,
    cd.title,
    cd.document_type_id,
    dto.label AS document_type_label,
    cd.file_name_original,
    cd.file_key,
    cd.file_url,
    cd.mime_type,
    cd.file_size_bytes,
    u.first_name AS uploader_first_name,
    u.last_name AS uploader_last_name,
    cd.created_at,
    cd.updated_at,
    NULL::uuid AS order_id,
    NULL::text AS order_code
  FROM ${TABLE} cd
  LEFT JOIN dropdown_options dto ON dto.id = cd.document_type_id
  LEFT JOIN users u ON u.id = cd.uploaded_by_user_id
`;

const UNIFIED_ORDER_SELECT = `
  SELECT
    'order'::text AS doc_source,
    osd.id AS doc_id,
    osd.title,
    NULL::uuid AS document_type_id,
    osd.document_type AS document_type_label,
    osd.file_name_original,
    osd.file_key,
    osd.file_url,
    osd.mime_type,
    osd.file_size_bytes,
    u2.first_name AS uploader_first_name,
    u2.last_name AS uploader_last_name,
    osd.created_at,
    osd.updated_at,
    osd.order_id,
    o.order_code::text AS order_code
  FROM order_service_documents osd
  INNER JOIN orders o ON o.id = osd.order_id
  LEFT JOIN users u2 ON u2.id = osd.uploaded_by_user_id
`;

async function create(data) {
  return createWithClient(null, data);
}

async function createWithClient(dbClient, data) {
  const run = dbClient ? (sql, params) => dbClient.query(sql, params) : query;
  const res = await run(
    `INSERT INTO ${TABLE} (
       client_id, title, document_type_id, file_name_original, file_key, file_url,
       mime_type, file_size_bytes, uploaded_by_user_id
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      data.clientId,
      data.title,
      data.documentTypeId,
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
  if (dbClient) {
    const rowRes = await dbClient.query(
      `SELECT ${BASE_SELECT} ${BASE_FROM} WHERE cd.client_id = $1 AND cd.id = $2`,
      [data.clientId, insertedId]
    );
    return mapRow(rowRes.rows[0]);
  }
  return findByIdForClient(data.clientId, insertedId);
}

async function updateFileWithClient(dbClient, clientId, documentId, data) {
  const run = dbClient ? (sql, params) => dbClient.query(sql, params) : query;
  const res = await run(
    `UPDATE ${TABLE}
     SET file_name_original = $3,
         file_key = $4,
         file_url = $5,
         mime_type = $6,
         file_size_bytes = $7,
         updated_at = NOW()
     WHERE client_id = $1 AND id = $2
     RETURNING id`,
    [
      clientId,
      documentId,
      data.fileNameOriginal,
      data.fileKey,
      data.fileUrl,
      data.mimeType ?? null,
      data.fileSizeBytes ?? null,
    ]
  );
  if (!res.rows[0]?.id) return null;
  if (dbClient) {
    const rowRes = await dbClient.query(
      `SELECT ${BASE_SELECT} ${BASE_FROM} WHERE cd.client_id = $1 AND cd.id = $2`,
      [clientId, documentId]
    );
    return mapRow(rowRes.rows[0]);
  }
  return findByIdForClient(clientId, documentId);
}

async function findByIdForClient(clientId, documentId) {
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE cd.client_id = $1 AND cd.id = $2`,
    [clientId, documentId]
  );
  return mapRow(res.rows[0]);
}

async function listByClientId(clientId, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT cd.id FROM ${TABLE} cd WHERE cd.client_id = $1
       UNION ALL
       SELECT osd.id FROM order_service_documents osd
       INNER JOIN orders o ON o.id = osd.order_id
       WHERE o.client_id = $1
     ) t`,
    [clientId]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT * FROM (
       ${UNIFIED_CLIENT_SELECT}
       WHERE cd.client_id = $1
       UNION ALL
       ${UNIFIED_ORDER_SELECT}
       WHERE o.client_id = $1
     ) u
     ORDER BY u.created_at DESC, u.updated_at DESC, u.doc_source, u.doc_id DESC
     LIMIT $2 OFFSET $3`,
    [clientId, limit, offset]
  );
  return {
    rows: res.rows.map(mapUnifiedRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Multi-token fuzzy search across client_documents and order_service_documents for this client's orders.
 * Each token must match (per row) on the usual title/filename/type/uploader fields; for order rows, order_code also counts.
 */
async function searchByClientId(clientId, searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const raw = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const tokens = raw.split(/\s+/).filter(Boolean);

  const params = [clientId];
  let idx = 2;
  const clientTokenSql = [];
  const orderTokenSql = [];
  for (const tok of tokens) {
    const pattern = `%${tok.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    clientTokenSql.push(`(
      cd.title ILIKE $${idx} ESCAPE '\\'
      OR cd.file_name_original ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(dto.label, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u.first_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u.last_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(TRIM(u.first_name || ' ' || u.last_name), '') ILIKE $${idx} ESCAPE '\\'
    )`);
    orderTokenSql.push(`(
      osd.title ILIKE $${idx} ESCAPE '\\'
      OR osd.file_name_original ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(osd.document_type, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u2.first_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(u2.last_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(TRIM(u2.first_name || ' ' || u2.last_name), '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(o.order_code::text, '') ILIKE $${idx} ESCAPE '\\'
    )`);
    params.push(pattern);
    idx++;
  }

  const clientWhere = ['cd.client_id = $1', ...clientTokenSql].join(' AND ');
  const orderWhere = ['o.client_id = $1', ...orderTokenSql].join(' AND ');

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT cd.id
       FROM ${TABLE} cd
       LEFT JOIN dropdown_options dto ON dto.id = cd.document_type_id
       LEFT JOIN users u ON u.id = cd.uploaded_by_user_id
       WHERE ${clientWhere}
       UNION ALL
       SELECT osd.id
       FROM order_service_documents osd
       INNER JOIN orders o ON o.id = osd.order_id
       LEFT JOIN users u2 ON u2.id = osd.uploaded_by_user_id
       WHERE ${orderWhere}
     ) t`,
    params
  );
  const total = countRes.rows[0]?.total ?? 0;

  const dataParams = [...params, limit, offset];
  const limParam = dataParams.length - 1;
  const offParam = dataParams.length;

  const res = await query(
    `SELECT * FROM (
       ${UNIFIED_CLIENT_SELECT}
       WHERE ${clientWhere}
       UNION ALL
       ${UNIFIED_ORDER_SELECT}
       WHERE ${orderWhere}
     ) u
     ORDER BY u.created_at DESC, u.updated_at DESC, u.doc_source, u.doc_id DESC
     LIMIT $${limParam} OFFSET $${offParam}`,
    dataParams
  );

  return {
    rows: res.rows.map(mapUnifiedRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Same unified list as listByClientId, but order_service_documents only for PA portal orders.
 */
async function listByClientIdForPaPortal(clientId, paClientId, pagination = {}) {
  const { requireId } = require('../../shared/utils/id.util.js');
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;
  const pid = requireId(paClientId, 'pa_client_id');

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM (
       SELECT cd.id FROM ${TABLE} cd WHERE cd.client_id = $1
       UNION ALL
       SELECT osd.id FROM order_service_documents osd
       INNER JOIN orders o ON o.id = osd.order_id
       WHERE o.client_id = $1 AND o.pa_client_id = $2::uuid
     ) t`,
    [clientId, pid]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT * FROM (
       ${UNIFIED_CLIENT_SELECT}
       WHERE cd.client_id = $1
       UNION ALL
       ${UNIFIED_ORDER_SELECT}
       WHERE o.client_id = $1 AND o.pa_client_id = $2::uuid
     ) u
     ORDER BY u.created_at DESC, u.updated_at DESC, u.doc_source, u.doc_id DESC
     LIMIT $3 OFFSET $4`,
    [clientId, pid, limit, offset]
  );
  return {
    rows: res.rows.map(mapUnifiedRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

module.exports = {
  create,
  createWithClient,
  updateFileWithClient,
  findByIdForClient,
  listByClientId,
  listByClientIdForPaPortal,
  searchByClientId,
  mapRow,
};
