const constants = require('../../shared/constants');
const observabilityService = require('./observability.service');
const { parseListQuery } = require('./observability.query');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function getDashboardMeta(req, res) {
  return handleResponse(
    res,
    constants.HTTP_STATUS.OK,
    'Log dashboard metadata retrieved successfully',
    observabilityService.getDashboardMeta()
  );
}

async function listRequestTraces(req, res) {
  try {
    const parsed = parseListQuery(req.query || {});
    const result = await observabilityService.listRequestTraces(parsed);
    const totalPages = result.limit > 0 ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Request traces retrieved successfully', {
      items: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: totalPages,
      },
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getRequestTraceDetail(req, res) {
  try {
    const data = await observabilityService.getRequestTraceDetail(req.params.requestId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Request trace detail retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

async function listAuthAuditEvents(req, res) {
  try {
    const parsed = parseListQuery(req.query || {});
    const result = await observabilityService.listAuthAuditEvents(parsed);
    const totalPages = result.limit > 0 ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Auth audit events retrieved successfully', {
      items: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: totalPages,
      },
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function listBackgroundJobLogs(req, res) {
  try {
    const parsed = parseListQuery(req.query || {});
    const result = await observabilityService.listBackgroundJobLogs(parsed);
    const totalPages = result.limit > 0 ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Background job logs retrieved successfully', {
      items: result.items,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: totalPages,
      },
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getBackgroundJobsSummary(req, res) {
  try {
    const data = await observabilityService.getBackgroundJobsSummary();
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Background job queue summary retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function listIntegrationRequestLogs(req, res) {
  try {
    const parsed = parseListQuery(req.query || {});
    const result = await observabilityService.listIntegrationRequestLogs(parsed);
    const totalPages = result.limit > 0 ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Integration request logs retrieved successfully',
      {
        items: result.items,
        meta: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          total_pages: totalPages,
        },
      }
    );
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  getDashboardMeta,
  listRequestTraces,
  getRequestTraceDetail,
  listAuthAuditEvents,
  listBackgroundJobLogs,
  getBackgroundJobsSummary,
  listIntegrationRequestLogs,
};
