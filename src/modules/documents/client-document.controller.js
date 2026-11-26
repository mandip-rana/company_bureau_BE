const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const { uploadFileToSpaces, UPLOAD_FOLDER_CLIENT_DOCUMENT } = require('../uploads/upload.service');
const clientDocumentService = require('./client-document.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function parseClientId(req) {
  const id = parseRouteId(req.params.client_id, 'client_id');
  return Number.isNaN(id) ? null : id;
}

function parseDocumentId(req) {
  const id = parseRouteId(req.params.document_id, 'document_id');
  return Number.isNaN(id) ? null : id;
}

function getUploadedMultipartFile(req) {
  if (req.file?.buffer) return req.file;
  const f = req.files?.file?.[0];
  const a = req.files?.attachment?.[0];
  return f || a || null;
}

async function create(req, res) {
  try {
    const clientId = parseClientId(req);
    if (!clientId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id', null);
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
      folder: UPLOAD_FOLDER_CLIENT_DOCUMENT,
    });

    const doc = await clientDocumentService.createClientDocument(clientId, {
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
    const clientId = parseClientId(req);
    if (!clientId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id', null);
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await clientDocumentService.listClientDocuments(clientId, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function search(req, res) {
  try {
    const clientId = parseClientId(req);
    if (!clientId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id', null);
    }
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await clientDocumentService.searchClientDocuments(clientId, q, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Documents search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getById(req, res) {
  try {
    const clientId = parseClientId(req);
    const documentId = parseDocumentId(req);
    if (!clientId || !documentId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id or document_id', null);
    }
    const doc = await clientDocumentService.getClientDocumentById(clientId, documentId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Document retrieved successfully', doc);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  create,
  list,
  search,
  getById,
};
