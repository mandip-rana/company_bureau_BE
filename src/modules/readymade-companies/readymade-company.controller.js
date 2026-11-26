const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const constantsApp = require('../../shared/constants/app.constants');
const readymadeCompanyService = require('./readymade-company.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

function performedByUserId(req) {
  const uid = req.user?.userId;
  if (uid == null) return null;
  const n = normalizeId(uid);
  return Number.isFinite(n) ? n : null;
}

function paginationFromQuery(req) {
  const page = parseInt(req.query.page, 10) || constantsApp.PAGINATION.DEFAULT_PAGE;
  const limit = Math.min(
    parseInt(req.query.limit, 10) || constantsApp.PAGINATION.DEFAULT_LIMIT,
    constantsApp.PAGINATION.MAX_LIMIT
  );
  const status = req.query.company_status ?? req.query.companyStatus ?? null;
  const directorId = req.query.director_id ?? req.query.directorId ?? null;
  const includeDeleted = readymadeCompanyService.parseIncludeDeleted(req);
  return { page, limit, status, directorId, includeDeleted };
}

async function create(req, res) {
  try {
    const data = await readymadeCompanyService.create(req.body || {}, {
      performedByUserId: performedByUserId(req),
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Readymade company created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function update(req, res) {
  try {
    const data = await readymadeCompanyService.update(req.params.id, req.body || {}, {
      performedByUserId: performedByUserId(req),
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Readymade company updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function softDelete(req, res) {
  try {
    const data = await readymadeCompanyService.softDelete(req.params.id, {
      performedByUserId: performedByUserId(req),
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Readymade company archived successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getById(req, res) {
  try {
    const data = await readymadeCompanyService.getById(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Readymade company retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function list(req, res) {
  try {
    const { page, limit, status, directorId, includeDeleted } = paginationFromQuery(req);
    const data = await readymadeCompanyService.list({ page, limit, status, directorId, includeDeleted });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Readymade companies retrieved successfully', data);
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
    const { page, limit, status, directorId, includeDeleted } = paginationFromQuery(req);
    const data = await readymadeCompanyService.search(q, { page, limit, status, directorId, includeDeleted });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Readymade companies search completed successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getDirectorHistory(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || constantsApp.PAGINATION.DEFAULT_PAGE;
    const limit = Math.min(
      parseInt(req.query.limit, 10) || constantsApp.PAGINATION.DEFAULT_LIMIT,
      constantsApp.PAGINATION.MAX_LIMIT
    );
    const data = await readymadeCompanyService.getDirectorHistory(req.params.id, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Director assignment history retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  create,
  update,
  softDelete,
  getById,
  list,
  search,
  getDirectorHistory,
};
