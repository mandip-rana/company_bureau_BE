const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const controller = require('./recurring-services.controller');

const router = express.Router();
router.use(authMiddleware);

router.get(
  '/list',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.listAllRecurringServices
);

router.get(
  '/:id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.getRecurringServiceById
);

router.patch(
  '/:id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.updateRecurringService
);

module.exports = router;
