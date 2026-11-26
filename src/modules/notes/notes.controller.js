const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Notes module: lead, client, order notes. All handlers delegate to notes.service.
 */

const constants = require('../../shared/constants');
const notesService = require('./notes.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

// ---- Lead notes ----
// Body: only { "note": "..." }. lead_id from params. createdByUserId from decoded token (req.user.userId).

async function getLeadNotes(req, res) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const page = req.query.page != null ? req.query.page : null;
    const limit = req.query.limit != null ? req.query.limit : null;
    const pagination =
      page != null || limit != null ? { page: page || 1, limit: limit || 20 } : null;
    const result = await notesService.getNotesForLead(leadId, pagination);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notes retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function searchLeadNotes(req, res) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await notesService.searchNotesForLead(leadId, q, { page, limit });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead notes search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function createLeadNote(req, res) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const result = await notesService.createLeadNote(leadId, note, req.user.userId);
    if (!result.success) {
      const status = result.statusCode || constants.HTTP_STATUS.BAD_REQUEST;
      return handleResponse(res, status, result.error || 'Failed', null);
    }
    const notes = await notesService.getNotesForLead(leadId);
    const created = notes.find((n) => n.id === result.note.id) || {
      id: result.note.id,
      note: result.note.note,
      created_at: result.note.createdAt,
      display_name: 'Staff',
      is_system_generated: false,
    };
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Note created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

// ---- Client notes ----
// Body: only { "note": "..." }. client_id from params. createdByUserId from decoded token (req.user.userId).

async function getClientNotes(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const page = req.query.page != null ? req.query.page : null;
    const limit = req.query.limit != null ? req.query.limit : null;
    const pagination =
      page != null || limit != null ? { page: page || 1, limit: limit || 20 } : null;
    const result = await notesService.getNotesForClient(clientId, pagination);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notes retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function searchClientNotes(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await notesService.searchNotesForClient(clientId, q, { page, limit });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Client notes search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function createClientNote(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const result = await notesService.createClientNote(clientId, note, req.user.userId);
    if (!result.success) {
      const status = result.statusCode || constants.HTTP_STATUS.BAD_REQUEST;
      return handleResponse(res, status, result.error || 'Failed', null);
    }
    const notes = await notesService.getNotesForClient(clientId, null);
    const noteList = Array.isArray(notes) ? notes : notes.notes;
    const created =
      noteList.find((n) => n.id === result.note.id) ||
      notesService.mapClientNoteRowToResponse(result.note, null);
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Note created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function createClientNoteForOrderService(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const result = await notesService.createClientNoteForOrderService(
      clientId,
      orderId,
      serviceId,
      note,
      req.user.userId
    );
    if (!result.success) {
      const status = result.statusCode || constants.HTTP_STATUS.BAD_REQUEST;
      return handleResponse(res, status, result.error || 'Failed', null);
    }
    const notes = await notesService.getNotesForClient(clientId, null);
    const noteList = Array.isArray(notes) ? notes : notes.notes;
    const created =
      noteList.find((n) => n.id === result.note.id) ||
      notesService.mapClientNoteRowToResponse(result.note, null);
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Note created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

// ---- Order notes ----
// Body: only { "note": "..." }. order_id from params. createdByUserId from decoded token (req.user.userId).

async function getOrderNotes(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const page = req.query.page != null ? req.query.page : null;
    const limit = req.query.limit != null ? req.query.limit : null;
    const pagination =
      page != null || limit != null ? { page: page || 1, limit: limit || 20 } : null;
    const result = await notesService.getNotesForOrder(orderId, pagination);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notes retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function searchOrderNotes(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const result = await notesService.searchNotesForOrder(orderId, q, { page, limit });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Order notes search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function createOrderNote(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const result = await notesService.createOrderNote(orderId, note, req.user.userId);
    if (!result.success) {
      const status = result.statusCode || constants.HTTP_STATUS.BAD_REQUEST;
      return handleResponse(res, status, result.error || 'Failed', null);
    }
    handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Note created successfully',
      result.createdPayload
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  getLeadNotes,
  searchLeadNotes,
  createLeadNote,
  getClientNotes,
  searchClientNotes,
  createClientNote,
  createClientNoteForOrderService,
  getOrderNotes,
  searchOrderNotes,
  createOrderNote,
};
