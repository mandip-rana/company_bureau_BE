const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const controller = require('./service-portfolios.controller');

const router = express.Router();
router.use(authMiddleware);

/**
 * Additional one-off service portfolios (annual return filing, etc.).
 * Query: page, limit, q|search, period (+ start_date/end_date for custom),
 * portfolio_type, status, current_stage, workflow_branch, service_key,
 * is_paid, late_flag, client_id, order_id, assigned_owner_user_id,
 * company_number, ard_from/to, ard_deadline_from/to, sort_by, sort_order.
 */
router.get(
  '/list',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  controller.listPortfolios
);

/**
 * Additional one-off (`*_aos`) portfolio KPIs. Query: period (required), start_date/end_date for custom.
 * Optional: portfolio_type, service_key, client_id, assigned_owner_user_id.
 */
router.get(
  '/kpi',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  controller.getPortfolioKpis
);

/**
 * Additional one-off services that create `service_portfolios` (excludes snapshot-only e.g. RBO).
 */
router.get(
  '/additional-one-off-services',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  controller.listAdditionalOneOffPortfolioServices
);

router.get(
  '/:portfolio_id/activities',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  controller.listPortfolioActivities
);

router.get(
  '/:portfolio_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  controller.getPortfolioById
);

module.exports = router;
