const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const documentGenerationService = require('./document-generation.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

/** GET /api/v1/templates/list */
async function listTemplates(req, res) {
  try {
    const templates = await documentGenerationService.listActiveTemplates();
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Templates retrieved successfully', { templates });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** POST /api/v1/templates */
async function createTemplate(req, res) {
  try {
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await documentGenerationService.createTemplate(req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Template created successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** GET /api/v1/orders/:order_id/services/:service_id/documents/preview */
async function previewOrderServiceDocuments(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    if (!orderId || !serviceId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order_id or service_id', null);
    }
    const data = await documentGenerationService.previewDocumentsForOrderService(orderId, serviceId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Document preview payload retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** GET /api/v1/documents/orders/:order_id/services/:service_id */
async function listGeneratedDocumentsByOrderService(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    if (!orderId || !serviceId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid order_id or service_id', null);
    }
    const documents = await documentGenerationService.listGeneratedDocumentsForOrderService(orderId, serviceId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Generated documents retrieved successfully', { documents });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** POST /api/v1/documents/save */
async function saveDocument(req, res) {
  try {
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const body = req.body || {};
    const data = await documentGenerationService.saveGeneratedDocument(body, req.user.userId);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Document saved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/** POST /api/v1/documents/:id/generate-pdf */
async function generatePdf(req, res) {
  try {
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const id = parseRouteId(req.params.id, 'id');
    if (!id) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid document id', null);
    }
    const data = await documentGenerationService.generatePdfForGeneratedDocument(id, req.user.userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'PDF generated successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  listTemplates,
  createTemplate,
  previewOrderServiceDocuments,
  listGeneratedDocumentsByOrderService,
  saveDocument,
  generatePdf,
};
