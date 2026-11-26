const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const catalogServicesController = require('./catalog-services.controller');

const router = express.Router();
router.use(authMiddleware);

/** Settings > Services catalog (RBAC section key remains legacy `products` in DB). */
const servicesCatalogView = [RBAC_SECTIONS.CATALOG_SERVICES, RBAC_SECTIONS.SETTINGS];

router.get(
  '/list',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.listServices
);

router.get(
  '/xero-options',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.listXeroOptions
);

router.get(
  '/resolve-price',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.resolvePrice
);

router.post(
  '/create',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.CREATE),
  catalogServicesController.createService
);

router.get(
  '/:id/client-prices',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.listClientPrices
);

router.post(
  '/:id/client-prices',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.EDIT),
  catalogServicesController.createClientPrice
);

router.patch(
  '/:id/client-prices/:override_id',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.EDIT),
  catalogServicesController.updateClientPrice
);

router.delete(
  '/:id/client-prices/:override_id',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.DELETE),
  catalogServicesController.deleteClientPrice
);

router.get(
  '/:id/price-history',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.getPriceHistory
);

router.get(
  '/:id',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.VIEW),
  catalogServicesController.getServiceById
);

router.patch(
  '/:id',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.EDIT),
  catalogServicesController.updateService
);

router.delete(
  '/:id',
  requirePermission(servicesCatalogView, RBAC_ACTIONS.DELETE),
  catalogServicesController.deleteService
);

module.exports = router;
