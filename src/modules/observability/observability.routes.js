const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const controller = require('./observability.controller');

const router = express.Router();
router.use(authMiddleware);

router.get(
  '/dashboard/meta',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.getDashboardMeta
);

router.get(
  '/request-traces',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.listRequestTraces
);

router.get(
  '/request-traces/:requestId',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.getRequestTraceDetail
);

router.get(
  '/auth-events',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.listAuthAuditEvents
);

router.get(
  '/background-jobs/summary',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.getBackgroundJobsSummary
);

router.get(
  '/background-jobs',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.listBackgroundJobLogs
);

router.get(
  '/integrations',
  requirePermission(RBAC_SECTIONS.SYSTEM_LOGS, RBAC_ACTIONS.VIEW),
  controller.listIntegrationRequestLogs
);

module.exports = router;
