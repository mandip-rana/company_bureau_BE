const express = require('express');
const multer = require('multer');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const controller = require('./client.controller');
const clientDocumentsController = require('../documents/client-document.controller');
const clientContactsController = require('../contacts/client-contact.controller');

const router = express.Router();
router.use(authMiddleware);

const storage = multer.memoryStorage();
const upload = multer({ storage });

router.post('/create', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE), controller.createManualClient);
router.get('/list', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.listClients);
router.get(
  '/search/compact',
  requirePermission([RBAC_SECTIONS.CLIENTS, RBAC_SECTIONS.CATALOG_SERVICES], RBAC_ACTIONS.VIEW),
  controller.searchClientsCompact
);
router.get('/search', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.searchClients);
router.get('/kpi', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.getClientKpis);
router.get(
  '/:client_id/aml/onboarding-email/preview',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.previewManualAmlOnboardingEmail
);
router.post(
  '/:client_id/aml/onboarding-email/send',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE),
  controller.sendManualAmlOnboardingEmail
);
router.post(
  '/:client_id/aml/sync-idv',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.refreshClientAmlIdv
);
router.post('/:client_id/aml/sync', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT), controller.syncClientAml);
router.post(
  '/:client_id/aml/manual-process',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.manualProcessClientAml
);
router.get('/:client_id/activities', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.getClientActivities);
router.get('/:client_id/leads', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.getAssociatedLeads);
router.post(
  '/:client_id/order-form-requests',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE),
  controller.createOrderFormRequest
);
router.get(
  '/:client_id/recurring-services',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.listRecurringServices
);
router.get(
  '/:client_id/contacts/search',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  clientContactsController.search
);
router.get(
  '/:client_id/contacts',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  clientContactsController.list
);
router.post(
  '/:client_id/contacts',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE),
  clientContactsController.create
);
router.get(
  '/:client_id/contacts/:contact_id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  clientContactsController.getById
);
router.put(
  '/:client_id/contacts/:contact_id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  clientContactsController.update
);
router.delete(
  '/:client_id/contacts/:contact_id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  clientContactsController.remove
);
router.get(
  '/:client_id/documents/search',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  clientDocumentsController.search
);
router.get('/:client_id/documents', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), clientDocumentsController.list);
router.post(
  '/:client_id/documents',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.CREATE),
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
  ]),
  clientDocumentsController.create
);
router.get(
  '/:client_id/documents/:document_id',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  clientDocumentsController.getById
);
router.patch(
  '/:client_id/registered-company-name',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.updateRegisteredCompanyName
);
router.get(
  '/:client_id/pa-documents',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.getPaClientDocuments
);
router.get(
  '/:client_id/reliance-letter',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.getPaRelianceLetter
);
router.post(
  '/:client_id/reliance-letter/review',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.reviewPaRelianceLetter
);
router.get(
  '/:client_id/onboarding-form',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW),
  controller.getPaOnboardingForm
);
router.post(
  '/:client_id/onboarding-form/review',
  requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT),
  controller.reviewPaOnboardingForm
);
router.get('/:client_id', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.VIEW), controller.getClientById);
router.put('/:client_id', requirePermission(RBAC_SECTIONS.CLIENTS, RBAC_ACTIONS.EDIT), controller.updateClient);

module.exports = router;
