const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const clientRepo = require('../../database/repositories/client.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const clientDocumentRepo = require('../../database/repositories/client-document.repository');
const dropdownService = require('../dropdowns/dropdown.service');

function toApiDocument(row) {
  if (!row) return null;
  const fromOrder = row.source === 'order';
  const documentTypeId =
    fromOrder || row.documentTypeId == null ? null : String(row.documentTypeId);
  return {
    id: row.id,
    title: row.title,
    document_type: {
      id: documentTypeId,
      label: row.documentTypeLabel ?? null,
    },
    file_name: row.fileNameOriginal,
    file_url: row.fileUrl,
    file_key: row.fileKey,
    mime_type: row.mimeType,
    file_size_bytes: row.fileSizeBytes,
    uploaded_by: row.uploaderDisplayName,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    order_id: fromOrder ? row.orderId : null,
    order_code: fromOrder ? row.orderCode : null,
  };
}

async function assertClientExists(clientId) {
  const db = await pool.connect();
  try {
    const c = await clientRepo.findById(db, clientId);
    if (!c) {
      const err = new Error('Client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    return c;
  } finally {
    db.release();
  }
}

async function assertDocumentTypeAllowed(documentTypeId) {
  const wanted = parseOptionalId(documentTypeId);
  if (!wanted) {
    const err = new Error('Invalid document_type_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const options = await dropdownService.getDropdown('document_type');
  if (!options || options.length === 0) {
    const err = new Error('document_type dropdown is not configured');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const allowed = options.some((o) => sameId(o.id, wanted));
  if (!allowed) {
    const err = new Error('document_type_id is not a valid document type for this client');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  return wanted;
}

function parseTitle(body) {
  const raw =
    body?.title ??
    body?.document_title ??
    body?.documentTitle ??
    body?.name ??
    body?.document_name ??
    body?.documentName;
  if (raw == null) return '';
  return String(raw).trim();
}

function parseDocumentTypeId(body) {
  if (!body || typeof body !== 'object') return null;
  let raw =
    body.document_type_id ??
    body.documentTypeId;
  if (raw == null && body.document_type != null) {
    if (typeof body.document_type === 'object') {
      raw = body.document_type.id ?? body.document_type.value;
    } else {
      raw = body.document_type;
    }
  }
  if (raw == null && body.documentType != null) {
    if (typeof body.documentType === 'object') {
      raw = body.documentType.id ?? body.documentType.value;
    } else {
      raw = body.documentType;
    }
  }
  return parseOptionalId(raw);
}

/**
 * Persist client document after file was uploaded via uploadFileToSpaces (same flow as user profile_image).
 * @param {Object} uploaded - { key, url, originalName, mimeType, sizeBytes }
 */
async function createClientDocument(clientId, { body, userId, uploaded }) {
  await assertClientExists(clientId);

  const title = parseTitle(body || {});
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const documentTypeId = parseDocumentTypeId(body || {});
  if (!documentTypeId) {
    const err = new Error('document_type_id is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  await assertDocumentTypeAllowed(documentTypeId);

  if (!uploaded?.key || !uploaded?.url) {
    const err = new Error('Upload payload is invalid');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const row = await clientDocumentRepo.create({
    clientId,
    title,
    documentTypeId,
    fileNameOriginal: uploaded.originalName || 'document',
    fileKey: uploaded.key,
    fileUrl: uploaded.url,
    mimeType: uploaded.mimeType ?? null,
    fileSizeBytes: uploaded.sizeBytes ?? null,
    uploadedByUserId: userId ?? null,
  });

  return toApiDocument(row);
}

async function listClientDocuments(clientId, pagination = {}) {
  await assertClientExists(clientId);
  const result = await clientDocumentRepo.listByClientId(clientId, pagination);
  return {
    documents: result.rows.map(toApiDocument),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
  };
}

async function assertPaPortalCanAccessCrmClient(db, paClientId, paClient, crmClientId) {
  const cid = requireId(crmClientId, 'client_id');
  if (sameId(cid, paClient.clientId)) {
    await assertClientExists(cid);
    return cid;
  }
  const res = await db.query(
    `SELECT c.id
     FROM clients c
     WHERE c.id = $1::uuid
       AND (
         c.pa_client_id = $2::uuid
         OR EXISTS (
           SELECT 1 FROM orders o
           WHERE o.client_id = c.id AND o.pa_client_id = $2::uuid
         )
       )
     LIMIT 1`,
    [cid, requireId(paClientId, 'pa_client_id')]
  );
  if (!res.rows[0]?.id) {
    const err = new Error('Client not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return cid;
}

async function resolvePaPortalCrmClientId(paClientId, requestedClientId) {
  const db = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const paClient = await paClientRepo.findById(db, pid);
    if (!paClient) {
      const err = new Error('PA client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (!paClient.clientId) {
      const err = new Error('PA client is not linked to a CRM client record');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const target = requestedClientId ? parseOptionalId(requestedClientId) : paClient.clientId;
    if (!target) {
      const err = new Error('Invalid client_id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    return assertPaPortalCanAccessCrmClient(db, pid, paClient, target);
  } finally {
    db.release();
  }
}

/**
 * PA portal document list — same unified list as CRM GET /clients/:id/documents.
 */
async function listClientDocumentsForPaPortal(paClientId, pagination = {}, options = {}) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  const result = await clientDocumentRepo.listByClientId(crmClientId, pagination);
  return {
    documents: result.rows.map(toApiDocument),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
  };
}

/**
 * PA portal document upload — same flow/response as CRM POST /clients/:id/documents.
 */
async function createClientDocumentForPaPortal(paClientId, { body, uploaded, clientId } = {}) {
  const requestedClientId =
    clientId ??
    body?.client_id ??
    body?.clientId ??
    null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return createClientDocument(crmClientId, {
    body,
    userId: null,
    uploaded,
  });
}

/**
 * PA portal document search — same unified search as CRM GET /clients/:id/documents/search.
 */
async function searchClientDocumentsForPaPortal(
  paClientId,
  searchTerm,
  pagination = {},
  options = {}
) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return searchClientDocuments(crmClientId, searchTerm, pagination);
}

async function searchClientDocuments(clientId, searchTerm, pagination = {}) {
  await assertClientExists(clientId);
  const result = await clientDocumentRepo.searchByClientId(clientId, searchTerm, pagination);
  return {
    documents: result.rows.map(toApiDocument),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
  };
}

async function getClientDocumentById(clientId, documentId) {
  await assertClientExists(clientId);
  const row = await clientDocumentRepo.findByIdForClient(clientId, documentId);
  if (!row) {
    const err = new Error('Document not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return toApiDocument(row);
}

module.exports = {
  createClientDocument,
  createClientDocumentForPaPortal,
  listClientDocuments,
  listClientDocumentsForPaPortal,
  searchClientDocumentsForPaPortal,
  searchClientDocuments,
  getClientDocumentById,
  resolvePaPortalCrmClientId,
};
