const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const notesController = require('./notes.controller');

const router = express.Router();

router.use(authMiddleware);

router.get(
  '/:lead_id/leads/search',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  notesController.searchLeadNotes
);
router.get(
  '/:lead_id/leads',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  notesController.getLeadNotes
);
router.post(
  '/:lead_id/leads',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE),
  notesController.createLeadNote
);
router.get(
  '/:client_id/clients/search',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  notesController.searchClientNotes
);
router.get(
  '/:client_id/clients',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  notesController.getClientNotes
);
router.post(
  '/:client_id/clients/orders/:order_id/services/:service_id',
  requirePermission([RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.ORDERS], RBAC_ACTIONS.CREATE),
  notesController.createClientNoteForOrderService
);
router.post(
  '/:client_id/clients',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE),
  notesController.createClientNote
);
router.get(
  '/:order_id/orders/search',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  notesController.searchOrderNotes
);
router.get(
  '/:order_id/orders',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  notesController.getOrderNotes
);
router.post(
  '/:order_id/orders',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE),
  notesController.createOrderNote
);

module.exports = router;
