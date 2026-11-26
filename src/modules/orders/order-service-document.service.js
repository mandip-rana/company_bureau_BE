const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceDocumentRepo = require('../../database/repositories/order-service-document.repository');
const {
  fetchGeneratedFinalDocumentsForOrderServiceWithFileNames,
} = require('../document-generation/document-generation.service');
const { uploadFileToSpaces, UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT } = require('../uploads/upload.service');
const constitutionMergeDocumentService = require('./constitution-merge-document.service');

function toApiDocument(row) {
  if (!row) return null;
  return {
    id: row.id,
    order_id: row.orderId,
    service_id: row.serviceId,
    stage_id: row.stageId,
    title: row.title,
    document_type: row.documentType,
    file_name: row.fileNameOriginal,
    file_url: row.fileUrl,
    file_key: row.fileKey,
    mime_type: row.mimeType,
    file_size_bytes: row.fileSizeBytes,
    uploaded_by: row.uploaderDisplayName,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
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

function parseDocumentType(body) {
  const raw =
    body?.document_type ??
    body?.documentType ??
    body?.type_label ??
    body?.typeLabel;
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  return s || null;
}

async function assertOrderAndService(db, oid, sid) {
  const order = await orderRepo.findById(db, oid);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const service = await orderServiceRepo.findById(db, sid);
  if (!service) {
    const err = new Error('Order service not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  if (normalizeId(service.orderId) !== oid) {
    const err = new Error('Order service does not belong to this order');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (service.isActive === false) {
    const err = new Error('Order service is not active');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  return { order, service };
}

async function assertOrderExists(orderId) {
  const oid = normalizeId(orderId);
  if (!oid || Number.isNaN(oid)) {
    const err = new Error('Invalid order_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const db = await pool.connect();
  try {
    const order = await orderRepo.findById(db, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    return { order, orderId: oid };
  } finally {
    db.release();
  }
}

async function assertOrderServiceScope(orderId, serviceId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  if (!oid || Number.isNaN(oid) || !sid || Number.isNaN(sid)) {
    const err = new Error('Invalid order_id or service_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const { order, service } = await assertOrderAndService(db, oid, sid);
    return { order, service, orderId: oid, serviceId: sid };
  } finally {
    db.release();
  }
}

async function assertOrderServiceStageScope(orderId, serviceId, stageId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);
  if (!oid || Number.isNaN(oid) || !sid || Number.isNaN(sid) || !stid || Number.isNaN(stid)) {
    const err = new Error('Invalid order_id, service_id, or stage_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const { order, service } = await assertOrderAndService(db, oid, sid);

    const stage = await orderServiceStageRepo.findById(db, stid);
    if (!stage || normalizeId(stage.orderServiceId) !== sid) {
      const err = new Error('Stage not found for this order service');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    return { order, service, stage, orderId: oid, serviceId: sid, stageId: stid };
  } finally {
    db.release();
  }
}

/**
 * @param {Object} uploaded - { key, url, originalName, mimeType, sizeBytes }
 */
async function createOrderServiceDocument(orderId, serviceId, stageId, { body, userId, uploaded }) {
  await assertOrderServiceStageScope(orderId, serviceId, stageId);

  const title = parseTitle(body || {});
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  if (!uploaded?.key || !uploaded?.url) {
    const err = new Error('Upload payload is invalid');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);

  const row = await orderServiceDocumentRepo.create({
    orderId: oid,
    serviceId: sid,
    stageId: stid,
    title,
    documentType: parseDocumentType(body || {}),
    fileNameOriginal: uploaded.originalName || 'document',
    fileKey: uploaded.key,
    fileUrl: uploaded.url,
    mimeType: uploaded.mimeType ?? null,
    fileSizeBytes: uploaded.sizeBytes ?? null,
    uploadedByUserId: userId ?? null,
  });

  return toApiDocument(row);
}

/**
 * Same storage as stage uploads, but `stage_id` is null (service-level attachment).
 */
async function createOrderServiceDocumentWithoutStage(orderId, serviceId, { body, userId, uploaded }) {
  await assertOrderServiceScope(orderId, serviceId);

  const title = parseTitle(body || {});
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  if (!uploaded?.key || !uploaded?.url) {
    const err = new Error('Upload payload is invalid');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);

  const row = await orderServiceDocumentRepo.create({
    orderId: oid,
    serviceId: sid,
    stageId: null,
    title,
    documentType: parseDocumentType(body || {}),
    fileNameOriginal: uploaded.originalName || 'document',
    fileKey: uploaded.key,
    fileUrl: uploaded.url,
    mimeType: uploaded.mimeType ?? null,
    fileSizeBytes: uploaded.sizeBytes ?? null,
    uploadedByUserId: userId ?? null,
  });

  return toApiDocument(row);
}

/**
 * Merge A1 & Subs uploads for this order service (document_type "A1 & Subs Documents", any stage) + LTD brochure template into one PDF and store on the given stage.
 * Body: title, document_type (same parsing rules as multipart upload).
 */
async function createConstitutionMergedDocument(orderId, serviceId, stageId, { body, userId }) {
  await assertOrderServiceStageScope(orderId, serviceId, stageId);

  const title = parseTitle(body || {});
  if (!title) {
    const err = new Error('title is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const documentType = parseDocumentType(body || {});
  if (!documentType) {
    const err = new Error('document_type is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const mergedBuffer = await constitutionMergeDocumentService.buildMergedPdfBuffer({
    orderId: normalizeId(orderId),
    serviceId: normalizeId(serviceId),
  });

  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);
  const safeSlug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  const { key, url } = await uploadFileToSpaces({
    buffer: mergedBuffer,
    originalName: `${safeSlug || 'constitution'}-merged-${oid}-${sid}-${stid}.pdf`,
    mimeType: 'application/pdf',
    folder: UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT,
  });

  const row = await orderServiceDocumentRepo.create({
    orderId: oid,
    serviceId: sid,
    stageId: stid,
    title,
    documentType,
    fileNameOriginal: `${safeSlug || 'constitution'}-merged-${oid}-${sid}-${stid}.pdf`,
    fileKey: key,
    fileUrl: url,
    mimeType: 'application/pdf',
    fileSizeBytes: mergedBuffer.length,
    uploadedByUserId: userId ?? null,
  });

  return toApiDocument(row);
}

async function listOrderServiceDocuments(orderId, serviceId, stageId, pagination = {}) {
  await assertOrderServiceStageScope(orderId, serviceId, stageId);
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);
  const result = await orderServiceDocumentRepo.listByStage(oid, sid, stid, pagination);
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

/** All `order_service_documents` for an order (every service/stage). */
async function listOrderServiceDocumentsForOrder(orderId, pagination = {}) {
  const { orderId: oid } = await assertOrderExists(orderId);
  const result = await orderServiceDocumentRepo.listByOrderId(oid, pagination);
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

async function searchOrderServiceDocumentsForOrder(orderId, searchTerm, pagination = {}) {
  const { orderId: oid } = await assertOrderExists(orderId);
  const result = await orderServiceDocumentRepo.searchByOrderId(oid, searchTerm, pagination);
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

/** All documents for an order line item (all stages), scoped by order_id + service_id. */
async function listOrderServiceDocumentsForService(orderId, serviceId, pagination = {}) {
  const { orderId: oid, serviceId: sid } = await assertOrderServiceScope(orderId, serviceId);
  const result = await orderServiceDocumentRepo.listByOrderAndService(oid, sid, pagination);
  const generated_documents = await fetchGeneratedFinalDocumentsForOrderServiceWithFileNames(oid, sid);
  return {
    documents: result.rows.map(toApiDocument),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
    generated_documents,
  };
}

async function getOrderServiceDocumentById(orderId, serviceId, stageId, documentId) {
  await assertOrderServiceStageScope(orderId, serviceId, stageId);
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);
  const did = normalizeId(documentId);
  if (!did || Number.isNaN(did)) {
    const err = new Error('Invalid document_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const row = await orderServiceDocumentRepo.findByScope(oid, sid, stid, did);
  if (!row) {
    const err = new Error('Document not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return toApiDocument(row);
}

/**
 * Soft-delete a document by id. Physical file + DB hard-delete are handled later by retention cron.
 */
async function deleteOrderServiceDocumentById(documentId) {
  const did = normalizeId(documentId);
  if (!did || !isValidId(did)) {
    const err = new Error('Invalid document_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const row = await orderServiceDocumentRepo.findById(did);
    if (!row || row.isDeleted === true) {
      const err = new Error('Document not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const deletedId = await orderServiceDocumentRepo.softDeleteById(db, did);
    if (!deletedId) {
      const err = new Error('Document not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    return {
      id: did,
      deleted: true,
      cleanup: {
        mode: 'retention_cron',
        retention_days: parseInt(process.env.ORDER_SERVICE_DOCUMENT_RETENTION_DAYS || '30', 10),
      },
    };
  } finally {
    db.release();
  }
}

module.exports = {
  assertOrderServiceStageScope,
  createOrderServiceDocument,
  createOrderServiceDocumentWithoutStage,
  createConstitutionMergedDocument,
  listOrderServiceDocuments,
  listOrderServiceDocumentsForOrder,
  searchOrderServiceDocumentsForOrder,
  listOrderServiceDocumentsForService,
  getOrderServiceDocumentById,
  deleteOrderServiceDocumentById,
};
