const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const documentGenerationController = require('./document-generation.controller');

const router = express.Router();
router.use(authMiddleware);

/** Generated documents: allow users with either Clients or Orders section permissions (OR). */
const GENERATED_DOCS_RBAC_SECTIONS = [RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.ORDERS];

router.post(
  '/save',
  requirePermission(GENERATED_DOCS_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  documentGenerationController.saveDocument
);
router.get(
  '/orders/:order_id/services/:service_id',
  requirePermission(GENERATED_DOCS_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  documentGenerationController.listGeneratedDocumentsByOrderService
);
router.post(
  '/:id/generate-pdf',
  requirePermission(GENERATED_DOCS_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  documentGenerationController.generatePdf
);

module.exports = router;
