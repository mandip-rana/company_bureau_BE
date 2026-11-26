const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const recurringServiceRepo = require('../../database/repositories/recurring-service.repository');
const recurringServicesService = require('./recurring-services.service');
const { parseRecurringServicesListQuery } = require('./recurring-services.query');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

/**
 * GET /api/v1/recurring-services/list — all clients.
 * Query: page, limit, q|search (substring, case-insensitive across company/order/service/recurring fields), period (+ start_date/end_date when period=custom), is_service_active,
 * tab (all|active|inactive|…), due_type (paid|pending|overdue), sub_service_id (dropdown id),
 * billing_cycle (Monthly|Quarterly|Half-Yearly|Yearly), aml_risk_score (low|moderate|high; medium alias),
 * aml_compliant, reliance_letter, incorporation_* / last_billed_* / next_billing_* / service_commenced_* date bounds.
 */
async function listAllRecurringServices(req, res) {
  const client = await pool.connect();
  try {
    const parsed = parseRecurringServicesListQuery(req.query || {});
    const limit = parsed.limit > 0 ? parsed.limit : 25;
    const page = parsed.page;
    const result = await recurringServiceRepo.listEnriched(client, { ...parsed, limit, page });
    const totalPages = limit > 0 ? Math.max(1, Math.ceil(result.total / limit)) : 1;
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Recurring services retrieved successfully', {
      items: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages,
    });
  } catch (err) {
    return sendError(res, err);
  } finally {
    client.release();
  }
}

/**
 * GET /api/v1/recurring-services/:id — single enriched row (edit modal prefill).
 */
async function getRecurringServiceById(req, res) {
  try {
    const data = await recurringServicesService.getRecurringServiceById(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Recurring service retrieved successfully', data);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

/**
 * PATCH /api/v1/recurring-services/:id — partial update from edit modal.
 */
async function updateRecurringService(req, res) {
  try {
    const data = await recurringServicesService.updateRecurringService(
      req.params.id,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Recurring service updated successfully', data);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    return sendError(res, err);
  }
}

module.exports = {
  listAllRecurringServices,
  getRecurringServiceById,
  updateRecurringService,
};
