const constants = require('../../shared/constants');
const { parseRouteId } = require('../../shared/utils/id.util.js');
const clientContactService = require('./client-contact.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function parseClientId(req) {
  return parseRouteId(req.params.client_id, 'client_id');
}

function parseContactId(req) {
  return parseRouteId(req.params.contact_id, 'contact_id');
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
    const contact = await clientContactService.createClientContact(clientId, {
      body: req.body,
      userId: req.user.userId,
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Contact created successfully', contact);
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
    const result = await clientContactService.listClientContacts(clientId, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contacts retrieved successfully', result);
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
    const result = await clientContactService.searchClientContacts(clientId, q, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contacts search completed successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getById(req, res) {
  try {
    const clientId = parseClientId(req);
    const contactId = parseContactId(req);
    if (!clientId || !contactId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id or contact_id', null);
    }
    const contact = await clientContactService.getClientContactById(clientId, contactId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact retrieved successfully', contact);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function update(req, res) {
  try {
    const clientId = parseClientId(req);
    const contactId = parseContactId(req);
    if (!clientId || !contactId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id or contact_id', null);
    }
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const contact = await clientContactService.updateClientContact(clientId, contactId, {
      body: req.body,
      userId: req.user.userId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact updated successfully', contact);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function remove(req, res) {
  try {
    const clientId = parseClientId(req);
    const contactId = parseContactId(req);
    if (!clientId || !contactId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id or contact_id', null);
    }
    if (!req.user?.userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const result = await clientContactService.deleteClientContact(clientId, contactId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Contact deleted successfully', result);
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
  update,
  remove,
};
