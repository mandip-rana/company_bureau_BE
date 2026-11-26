const constants = require('../../shared/constants');
const constantsApp = require('../../shared/constants/app.constants');
const shelfDirectorService = require('./shelf-director.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

function paginationFromQuery(req) {
  const page = parseInt(req.query.page, 10) || constantsApp.PAGINATION.DEFAULT_PAGE;
  const limit = Math.min(
    parseInt(req.query.limit, 10) || constantsApp.PAGINATION.DEFAULT_LIMIT,
    constantsApp.PAGINATION.MAX_LIMIT
  );
  let activeOnly;
  if (req.query.is_active !== undefined || req.query.isActive !== undefined) {
    const v = String(req.query.is_active ?? req.query.isActive).toLowerCase();
    if (v === 'true' || v === '1') activeOnly = true;
    else if (v === 'false' || v === '0') activeOnly = false;
  }
  return { page, limit, activeOnly };
}

async function create(req, res) {
  try {
    const data = await shelfDirectorService.create(req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Director created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function update(req, res) {
  try {
    const { id } = req.params;
    const data = await shelfDirectorService.update(id, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Director updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getById(req, res) {
  try {
    const data = await shelfDirectorService.getById(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Director retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function list(req, res) {
  try {
    const { page, limit, activeOnly } = paginationFromQuery(req);
    const data = await shelfDirectorService.list({ page, limit, activeOnly });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Directors retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function search(req, res) {
  try {
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const { page, limit, activeOnly } = paginationFromQuery(req);
    const data = await shelfDirectorService.search(q, { page, limit, activeOnly });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Directors search completed successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listForSelect(req, res) {
  try {
    let requireAvailability;
    if (req.query.require_availability !== undefined || req.query.requireAvailability !== undefined) {
      const v = String(req.query.require_availability ?? req.query.requireAvailability).toLowerCase();
      requireAvailability = v === 'true' || v === '1';
    }
    let activeOnly;
    if (req.query.is_active !== undefined || req.query.isActive !== undefined) {
      const v = String(req.query.is_active ?? req.query.isActive).toLowerCase();
      if (v === 'true' || v === '1') activeOnly = true;
      else if (v === 'false' || v === '0') activeOnly = false;
    }
    const data = await shelfDirectorService.listForSelect({ activeOnly, requireAvailability });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Directors retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  create,
  update,
  getById,
  list,
  search,
  listForSelect,
};
