const constants = require('../../shared/constants');
const taskService = require('./task.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

function parsePossibleJson(value) {
  if (typeof value !== 'string') return value;
  const s = value.trim();
  if (!s) return value;
  if (!['[', '{'].includes(s[0])) return value;
  try {
    return JSON.parse(s);
  } catch (_) {
    return value;
  }
}

function normalizeMultipartScalar(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return value;
  const s = value.trim();
  if (s === '') return '';
  const lower = s.toLowerCase();
  if (lower === 'null') return null;
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function normalizeTaskMultipartPayload(req) {
  const body = { ...(req.body || {}) };
  for (const k of Object.keys(body)) {
    const v = body[k];
    const maybeJson = parsePossibleJson(v);
    body[k] = Array.isArray(maybeJson) || (maybeJson && typeof maybeJson === 'object')
      ? maybeJson
      : normalizeMultipartScalar(maybeJson);
  }

  const fileFields = req.files && typeof req.files === 'object' ? req.files : null;
  const uploaded = fileFields
    ? [...(fileFields.attachments || []), ...(fileFields['attachments[]'] || [])]
    : [];

  const parsedBodyAttachments = Array.isArray(body.attachments) ? body.attachments : [];
  const uploadedAsPayload = uploaded.map((f) => ({
    name: f.originalname,
    contentType: f.mimetype || 'application/octet-stream',
    contentBytes: f.buffer ? f.buffer.toString('base64') : null,
  }));

  if (uploadedAsPayload.length || parsedBodyAttachments.length) {
    body.attachments = [...parsedBodyAttachments, ...uploadedAsPayload].filter(Boolean);
  }

  return body;
}

async function createTask(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const task = await taskService.createTask(req.body || {}, currentUserId);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Task created successfully', task);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function createGlobalTask(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const payload = normalizeTaskMultipartPayload(req);
    const task = await taskService.createGlobalTask(payload, currentUserId);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Task created successfully', task);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function listTasks(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const filters = {
      lead_id: req.query.lead_id,
      assigned_to: req.query.assigned_to,
      assigned_by: req.query.assigned_by,
      status: req.query.status,
    };
    const result = await taskService.listTasks(filters, currentUserId, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Tasks retrieved successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function searchTasks(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';

    const filters = {
      lead_id: req.query.lead_id,
      assigned_to: req.query.assigned_to ?? req.query.assignedToUserId,
      assigned_by: req.query.assigned_by,
      status: req.query.status,
      priority: req.query.priority, // label(s): Low, Medium, High, Critical (comma-separated allowed)
    };

    const result = await taskService.searchTasks(q, filters, currentUserId, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Tasks search completed successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function searchLeadsForTask(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';

    const result = await taskService.searchLeadsForTask(q, { page, limit });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Leads search completed successfully',
      result
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function searchClientsForTask(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';

    const result = await taskService.searchClientsForTask(q, { page, limit });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Clients search completed successfully',
      result
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listOrdersByClientForTask(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const clientId = req.params.client_id ?? req.query.client_id ?? req.query.clientId;

    const result = await taskService.listOrdersByClientForTask(clientId, { page, limit });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Orders retrieved successfully',
      result
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function updateTaskStatus(req, res, handleResponse) {
  try {
    const taskId = req.params.id;
    const status = req.body && req.body.status;
    if (!status) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'status is required',
        null
      );
    }
    const currentUserId = req.user && req.user.userId;
    const orderServiceId = req.body?.order_service_id ?? req.body?.orderServiceId ?? null;
    const task = await taskService.updateTaskStatus(taskId, status, currentUserId, {
      orderServiceId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task status updated successfully', task);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getTaskById(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const task = await taskService.getTaskById(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task retrieved successfully', task);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function updateTask(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const payload = normalizeTaskMultipartPayload(req);
    const task = await taskService.updateTask(req.params.id, payload, currentUserId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task updated successfully', task);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getTaskKpis(req, res, handleResponse) {
  try {
    const period = (req.query.period || 'this_month').toLowerCase();
    const startDate = req.query.start_date;
    const endDate = req.query.end_date;

    if (period === 'custom_date') {
      if (!startDate || !endDate) {
        return handleResponse(
          res,
          constants.HTTP_STATUS.BAD_REQUEST,
          'start_date and end_date are required when period is custom_date (e.g. YYYY-MM-DD or DD/MM/YYYY)',
          null
        );
      }
    }

    const data = await taskService.getTaskKpi(period, startDate, endDate);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task KPIs retrieved successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function addChecklistItem(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await taskService.addChecklistItem(req.params.id, req.body || {}, currentUserId);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Checklist item added successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function updateChecklistItem(req, res, handleResponse) {
  try {
    const currentUserId = req.user && req.user.userId;
    if (!currentUserId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await taskService.updateChecklistItem(
      req.params.id,
      req.params.itemId,
      req.body || {},
      currentUserId
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Checklist item updated successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function deleteChecklistItem(req, res, handleResponse) {
  try {
    const data = await taskService.deleteChecklistItem(req.params.id, req.params.itemId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Checklist item deleted successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function deleteTaskAttachment(req, res, handleResponse) {
  try {
    const data = await taskService.deleteTaskAttachment(req.params.id, req.params.attachmentId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task attachment deleted successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  createTask,
  createGlobalTask,
  listTasks,
  getTaskById,
  updateTask,
  updateTaskStatus,
  searchTasks,
  searchLeadsForTask,
  searchClientsForTask,
  listOrdersByClientForTask,
  getTaskKpis,
  addChecklistItem,
  updateChecklistItem,
  deleteChecklistItem,
  deleteTaskAttachment,
};

