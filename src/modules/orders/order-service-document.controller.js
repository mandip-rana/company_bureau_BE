const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const { uploadFileToSpaces, UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT } = require('../uploads/upload.service');
const orderServiceDocumentService = require('./order-service-document.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function getUploadedMultipartFile(req) {
  if (req.file?.buffer) return req.file;
  const f = req.files?.file?.[0];
  const a = req.files?.attachment?.[0];
  return f || a || null;
}

/** POST .../documents/constitution-merge — JSON body: title, document_type */
async function createConstitutionMergedDocument(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    if (!orderId || !serviceId || !stageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order, service, or stage id', null);
    }
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const doc = await orderServiceDocumentService.createConstitutionMergedDocument(orderId, serviceId, stageId, {
      body,
      userId: req.user.userId,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Constitution merged PDF created successfully',
      doc
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function create(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    if (!orderId || !serviceId || !stageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order, service, or stage id', null);
    }
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const uploadedFile = getUploadedMultipartFile(req);
    if (!uploadedFile || !uploadedFile.buffer) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'No file uploaded (use multipart field file or attachment)',
        null
      );
    }

    const { key, url } = await uploadFileToSpaces({
      buffer: uploadedFile.buffer,
      originalName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
      folder: UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT,
    });

    const doc = await orderServiceDocumentService.createOrderServiceDocument(orderId, serviceId, stageId, {
      body: req.body,
      userId: req.user.userId,
      uploaded: {
        key,
        url,
        originalName: uploadedFile.originalname || 'document',
        mimeType: uploadedFile.mimetype || null,
        sizeBytes: uploadedFile.size ?? uploadedFile.buffer.length,
      },
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Document uploaded successfully', doc);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** POST .../services/:service_id/documents — same table as stage uploads; stage_id stored as null. */
async function createForService(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    if (!orderId || !serviceId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order or service id', null);
    }
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const uploadedFile = getUploadedMultipartFile(req);
    if (!uploadedFile || !uploadedFile.buffer) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'No file uploaded (use multipart field file or attachment)',
        null
      );
    }

    const { key, url } = await uploadFileToSpaces({
      buffer: uploadedFile.buffer,
      originalName: uploadedFile.originalname,
      mimeType: uploadedFile.mimetype,
      folder: UPLOAD_FOLDER_ORDER_SERVICE_DOCUMENT,
    });

    const doc = await orderServiceDocumentService.createOrderServiceDocumentWithoutStage(orderId, serviceId, {
      body: req.body,
      userId: req.user.userId,
      uploaded: {
        key,
        url,
        originalName: uploadedFile.originalname || 'document',
        mimeType: uploadedFile.mimetype || null,
        sizeBytes: uploadedFile.size ?? uploadedFile.buffer.length,
      },
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Document uploaded successfully', doc);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function list(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    if (!orderId || !serviceId || !stageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order, service, or stage id', null);
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await orderServiceDocumentService.listOrderServiceDocuments(orderId, serviceId, stageId, {
      page,
      limit,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function listByOrder(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    if (!orderId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order_id', null);
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await orderServiceDocumentService.listOrderServiceDocumentsForOrder(orderId, {
      page,
      limit,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function searchByOrder(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    if (!orderId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order_id', null);
    }
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await orderServiceDocumentService.searchOrderServiceDocumentsForOrder(orderId, q, {
      page,
      limit,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function listByService(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    if (!orderId || !serviceId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order or service id', null);
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await orderServiceDocumentService.listOrderServiceDocumentsForService(orderId, serviceId, {
      page,
      limit,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getById(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    const documentId = parseRouteId(req.params.document_id, 'document_id');
    if (!orderId || !serviceId || !stageId || !documentId) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid order, service, stage, or document id',
        null
      );
    }
    const doc = await orderServiceDocumentService.getOrderServiceDocumentById(
      orderId,
      serviceId,
      stageId,
      documentId
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Document retrieved successfully', doc);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function deleteById(req, res) {
  try {
    const documentId = parseRouteId(req.params.document_id, 'document_id');
    if (!documentId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid document_id', null);
    }
    const result = await orderServiceDocumentService.deleteOrderServiceDocumentById(documentId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Document deleted successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  create,
  createForService,
  createConstitutionMergedDocument,
  list,
  listByOrder,
  searchByOrder,
  listByService,
  getById,
  deleteById,
};
