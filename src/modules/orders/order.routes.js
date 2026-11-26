const express = require('express');
const multer = require('multer');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const orderController = require('./order.controller');
const orderServiceDocumentController = require('./order-service-document.controller');
const orderServiceStageEmailController = require('./order-service-stage-email.controller');
const documentGenerationController = require('../document-generation/document-generation.controller');

const router = express.Router();
router.use(authMiddleware);

const storage = multer.memoryStorage();
const upload = multer({ storage });

router.get(
  '/list',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.listOrders
);
router.delete(
  '/documents/:document_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.DELETE),
  orderServiceDocumentController.deleteById
);
router.get(
  '/kpi',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderKpis
);
router.get(
  '/search',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.searchOrders
);
router.get(
  '/client/:client_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.listOrdersByClient
);
router.get(
  '/:order_id/services',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.listOrderServices
);
router.get(
  '/:order_id/sub-services',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.listAvailableSubServicesForOrder
);
router.get(
  '/:order_id/aml',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderAmlSummary
);
router.get(
  '/:order_id/formation-compliance-reminders/eligibility',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getFormationComplianceReminderEligibility
);
router.post(
  '/:order_id/formation-compliance-reminders/schedule',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.scheduleFormationComplianceReminders
);
router.post(
  '/:order_id/services',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.addOrderServices
);
router.get(
  '/:order_id/documents/search',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderServiceDocumentController.searchByOrder
);
router.get(
  '/:order_id/documents',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderServiceDocumentController.listByOrder
);
router.get(
  '/:order_id/services/:service_id/documents/preview',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  documentGenerationController.previewOrderServiceDocuments
);
router.get(
  '/:order_id/services/:service_id/documents',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderServiceDocumentController.listByService
);
router.post(
  '/:order_id/services/:service_id/documents',
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
  ]),
  orderServiceDocumentController.createForService
);
router.get(
  '/:order_id/services/:service_id/stages/:stage_id/documents',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderServiceDocumentController.list
);
router.get(
  '/:order_id/services/:service_id/incorporation-additional-info-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getIncorporationAdditionalInfoEmailPreview
);
router.get(
  '/:order_id/services/:service_id/ongoing-missing-info-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOngoingMissingInfoEmailPreview
);
router.get(
  '/:order_id/services/:service_id/incorporation-cro-return-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getIncorporationCroReturnEmailPreview
);
router.get(
  '/:order_id/services/:service_id/ongoing-return-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOngoingReturnEmailPreview
);
router.get(
  '/:order_id/services/:service_id/company-seal-order-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getCompanySealOrderEmailPreview
);
router.get(
  '/:order_id/services/:service_id/sign-docs-sent-to-client-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getSignDocsSentToClientEmailPreview
);
router.get(
  '/:order_id/services/:service_id/ongoing-sign-docs-sent-to-client-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOngoingSignDocsSentToClientEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-sign-docs-sent-to-client-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffSignDocsSentToClientEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-submitted-to-cro-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffSubmittedToCroEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-registered-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffRegisteredEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-missing-info-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffMissingInfoEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-return-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffReturnEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-late-fee-link-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffLateFeeLinkEmailPreview
);
router.get(
  '/:order_id/services/:service_id/additional-one-off-accounts-pending-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAdditionalOneOffAccountsPendingEmailPreview
);
router.get(
  '/:order_id/services/:service_id/ipn-application-vif-form-sent-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getIpnApplicationVifFormSentEmailPreview
);
router.post(
  '/:order_id/services/:service_id/ipn-application/vif-cro-submission-date',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.saveIpnApplicationVifCroSubmissionDate
);
router.post(
  '/:order_id/services/:service_id/ipn-application/ipn-number',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.saveIpnApplicationIpnNumber
);
router.get(
  '/:order_id/services/:service_id/stages/:stage_id/auto-tasks',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getAutoTasksByOrderServiceStage
);
router.get(
  '/:order_id/services/:service_id/compliance-fee-docs-invoice-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getComplianceFeeDocsInvoiceEmailPreview
);
router.get(
  '/:order_id/services/:service_id/pdf-pack-sent-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getPdfPackSentEmailPreview
);
router.patch(
  '/:order_id/services/:service_id/compliance-fee-service-cost',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchComplianceFeeServiceCost
);
router.patch(
  '/:order_id/services/:service_id/company-incorporation',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServiceCompanyIncorporation
);
router.get(
  '/:order_id/services/:service_id/recurring-service',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderServiceRecurringService
);
router.patch(
  '/:order_id/services/:service_id/recurring-service',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServiceRecurringService
);
router.patch(
  '/:order_id/services/:service_id/ipn',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServiceIpn
);
router.post(
  '/:order_id/services/:service_id/ard',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.submitOrderServiceArd
);
router.post(
  '/:order_id/services/:service_id/section-137-bond/bond-dates',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.saveSection137BondDates
);
router.get(
  '/:order_id/services/:service_id/section-137-bond/application-form-sent-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getSection137BondApplicationFormSentEmailPreview
);
router.get(
  '/:order_id/services/:service_id/section-137-bond/application-lodged-with-aviva-email',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getSection137BondAvivaLodgedEmailPreview
);
router.patch(
  '/:order_id/services/:service_id/is-paid',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServicePortfolioIsPaid
);
router.get(
  '/:order_id/services/:service_id/voluntary-strike-off/order-review',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getVoluntaryStrikeOffOrderReview
);
router.patch(
  '/:order_id/services/:service_id/voluntary-strike-off/annual-return-review',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchVoluntaryStrikeOffAnnualReturnReview
);
router.patch(
  '/:order_id/services/:service_id/voluntary-strike-off/invoice-status-review',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.confirmVoluntaryStrikeOffInvoiceStatusReview
);
router.post(
  '/:order_id/services/:service_id/voluntary-strike-off/order-review/complete',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.completeVoluntaryStrikeOffOrderReview
);
router.post(
  '/:order_id/services/:service_id/voluntary-strike-off/portfolio/lono-date',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.saveVoluntaryStrikeOffLonoDate
);
router.post(
  '/:order_id/services/:service_id/voluntary-strike-off/portfolio/newspaper-date',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.saveVoluntaryStrikeOffNewspaperDate
);
router.patch(
  '/:order_id/services/:service_id/unassigned-shelf-director',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServiceShelfDirectorUnassign
);
router.patch(
  '/:order_id/services/:service_id/assigned-shelf-director',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.patchOrderServiceAssignedShelfDirector
);
router.post(
  '/:order_id/services/:service_id/readymade-company/confirm-sold',
  orderController.confirmReadymadeCompanySoldForOrder
);
router.post(
  '/:order_id/services/:service_id/stages/:stage_id/documents/constitution-merge',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE),
  orderServiceDocumentController.createConstitutionMergedDocument
);
router.post(
  '/:order_id/services/:service_id/stages/:stage_id/documents',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE),
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'attachment', maxCount: 1 },
  ]),
  orderServiceDocumentController.create
);
router.get(
  '/:order_id/services/:service_id/stages/:stage_id/documents/:document_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderServiceDocumentController.getById
);
router.get(
  '/services/:service_id/stages-menus',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderServiceStages
);
router.patch(
  '/services/:service_id/stages/:stage_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.updateOrderServiceStageStatus
);
router.post(
  '/services/:service_id/assign',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.assignOrderService
);
router.post(
  '/services/:service_id/stages/:stage_id/action',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.applyOrderStageAction
);
router.post(
  '/:order_id/services/:service_id/stages/:stage_id/email-send',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.CREATE),
  orderServiceStageEmailController.sendStageEmail
);
router.get(
  '/:order_id/activity',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderActivity
);
router.get(
  '/:order_id/activities',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderActivities
);
router.get(
  '/:order_id/order-task',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderWithClientById
);
router.post(
  '/:order_id/transfer-client',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.EDIT),
  orderController.transferOrderToClient
);
router.get(
  '/:order_id',
  requirePermission(RBAC_SECTIONS.ORDERS, RBAC_ACTIONS.VIEW),
  orderController.getOrderById
);

module.exports = router;
