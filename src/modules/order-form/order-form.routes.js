const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const orderFormController = require('./order-form.controller');
const orderFormRequestController = require('../order-form-requests/order-form-request.controller');

/** Order form: allow users with either Clients or Orders section permissions (OR). */
const ORDER_FORM_RBAC_SECTIONS = [RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.ORDERS];

const router = express.Router();

/** Public — Gravity Form prefill on load (token in query string). */
router.get('/prefill', (req, res) => orderFormRequestController.getOrderFormPrefill(req, res));
/** Public — resolve catalog service price for token-linked client (PA / standard / client override). */
router.get('/price', (req, res) => orderFormRequestController.getOrderFormPrice(req, res));

router.use(authMiddleware);

router.post(
  '/create',
  requirePermission(ORDER_FORM_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  orderFormController.createOrderForm
);
router.get(
  '/list',
  requirePermission(ORDER_FORM_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  orderFormController.getAllOrderForms
);
router.get(
  '/:form_id',
  requirePermission(ORDER_FORM_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  orderFormController.getOrderFormById
);

module.exports = router;
