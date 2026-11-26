const constants = require('../../shared/constants');
const servicePortfoliosService = require('./service-portfolios.service');
const {
  parseServicePortfoliosListQuery,
  parsePortfolioActivitiesListQuery,
  parseServicePortfoliosKpiQuery,
} = require('./service-portfolios.query');
const { isValidId, normalizeId } = require('../../shared/utils/id.util');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

/**
 * GET /api/v1/service-portfolios/list
 * Pagination, portfolio-field filters, fuzzy search (q|search), period on created_at.
 */
async function listPortfolios(req, res) {
  try {
    const parsed = parseServicePortfoliosListQuery(req.query || {});
    const data = await servicePortfoliosService.listPortfolios(parsed, {
      page: parsed.page,
      limit: parsed.limit,
      sortBy: parsed.sortBy,
      sortOrder: parsed.sortOrder,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service portfolios retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * GET /api/v1/service-portfolios/kpi?period=this_month|this_year|custom|custom_date
 */
async function getPortfolioKpis(req, res) {
  try {
    const parsed = parseServicePortfoliosKpiQuery(req.query || {});
    const data = await servicePortfoliosService.getPortfolioKpis(parsed);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service portfolio KPIs retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * GET /api/v1/service-portfolios/:portfolio_id
 */
async function getPortfolioById(req, res) {
  try {
    const portfolioId = normalizeId(req.params.portfolio_id);
    if (!isValidId(portfolioId)) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid portfolio id', null);
    }
    const row = await servicePortfoliosService.getPortfolioById(portfolioId);
    if (!row) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Portfolio not found', null);
    }
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service portfolio retrieved successfully',
      row
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * GET /api/v1/service-portfolios/:portfolio_id/activities
 */
/**
 * GET /api/v1/service-portfolios/additional-one-off-services
 * Portfolio-eligible additional one-off services (`*_aos` except snapshot-only lines) + stages.
 */
async function listAdditionalOneOffPortfolioServices(req, res) {
  try {
    const data = await servicePortfoliosService.listAdditionalOneOffPortfolioServices();
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off portfolio services retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function listPortfolioActivities(req, res) {
  try {
    const portfolioId = normalizeId(req.params.portfolio_id);
    if (!isValidId(portfolioId)) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid portfolio id', null);
    }
    const parsed = parsePortfolioActivitiesListQuery(req.query || {});
    const data = await servicePortfoliosService.listPortfolioActivities(portfolioId, parsed, {
      page: parsed.page,
      limit: parsed.limit,
      sortOrder: parsed.sortOrder,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Portfolio activities retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  listPortfolios,
  getPortfolioKpis,
  listAdditionalOneOffPortfolioServices,
  getPortfolioById,
  listPortfolioActivities,
};
