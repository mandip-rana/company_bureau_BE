const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const assignmentRuleController = require('./assignment-rule.controller');

const router = express.Router();
router.use(authMiddleware);

router.get(
  '/list',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.VIEW),
  assignmentRuleController.listRules
);

router.get(
  '/service-catalog',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.VIEW),
  assignmentRuleController.listServiceCatalog
);

router.get(
  '/:id',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.VIEW),
  assignmentRuleController.getRuleById
);

router.post(
  '/create',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.CREATE),
  assignmentRuleController.createRule
);

router.patch(
  '/:id',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.EDIT),
  assignmentRuleController.updateRule
);

router.delete(
  '/:id',
  requirePermission([RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.DELETE),
  assignmentRuleController.deleteRule
);

module.exports = router;
