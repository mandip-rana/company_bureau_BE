const { parseRouteId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const emailMailBodyService = require('./email-mail-body.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  return handleResponse(res, status, message, null);
}

function parseId(req, paramName) {
  try {
    return parseRouteId(req.params[paramName], paramName);
  } catch {
    return null;
  }
}

async function listMailBodies(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 100);
    const search = req.query.search ?? req.query.q ?? '';
    const serviceKey = req.query.service_key ?? req.query.serviceKey ?? '';

    const result = await emailMailBodyService.listMailBodies({ page, limit, search, serviceKey });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Mail bodies retrieved successfully', {
      mail_bodies: result.rows,
      meta: {
        total: result.total,
        page,
        limit,
      },
    });
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function getMailBodyById(req, res, handleResponse) {
  try {
    const id = parseId(req, 'mail_body_id');
    if (!id) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid mail_body_id', null);

    const data = await emailMailBodyService.getMailBodyById({ id });
    if (!data) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Mail body not found', null);

    return handleResponse(res, constants.HTTP_STATUS.OK, 'Mail body retrieved successfully', data);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function updateMailBodyById(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);

    const id = parseId(req, 'mail_body_id');
    if (!id) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid mail_body_id', null);

    const payload = req.body || {};
    const updated = await emailMailBodyService.updateMailBodyById({
      userId,
      id,
      payload,
    });

    if (!updated) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Mail body not found', null);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Mail body updated successfully', updated);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

async function createStandardMailBody(req, res, handleResponse) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);

    const payload = req.body || {};
    const created = await emailMailBodyService.createStandardMailBody({
      userId,
      payload,
    });

    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Standard mail body created/updated successfully', created);
  } catch (err) {
    return sendError(res, handleResponse, err);
  }
}

module.exports = {
  listMailBodies,
  getMailBodyById,
  updateMailBodyById,
  createStandardMailBody,
};

