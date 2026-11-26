const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const leadController = require('./lead.controller');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');

const router = express.Router();

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({
    status,
    message,
    data,
  });
};

router.use(authMiddleware);

router.get('/list', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.listLeads(req, res, handleResponse)
);
router.get('/search', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.searchLeads(req, res, handleResponse)
);
// period=this_month Or period=this_year Or period=custom_date&start_date=2026-01-01&end_date=2026-01-31
router.get('/kpi', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getLeadKpis(req, res, handleResponse)
);
// Assignee optional: omit assigned_to_user_id (or assign_to / agent) to create an unassigned lead;
// assign later via PUT /:lead_id (assigned_to_user_id) or PUT /:lead_id/reassign.
router.post('/create', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE), (req, res) =>
  leadController.createLead(req, res, handleResponse)
);
router.get('/brochure-files', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getBrochureFiles(req, res, handleResponse)
);
router.get('/onboarding-files', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getOnboardingFiles(req, res, handleResponse)
);
router.get('/:lead_id', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getLeadById(req, res, handleResponse)
);
router.get('/:lead_id/assignee', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getLeadAssignee(req, res, handleResponse)
);
router.put('/:lead_id/status', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.updateLeadStatusHandler(req, res, handleResponse)
);
router.put('/:lead_id/rate', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.rateLead(req, res, handleResponse)
);
router.put('/:lead_id/reassign', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.reassignLead(req, res, handleResponse)
);
router.put('/:lead_id/do-not-contact', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.doNotContact(req, res, handleResponse)
);
router.put('/:lead_id/close', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.closeLeadHandler(req, res, handleResponse)
);
router.put('/:lead_id/lead-lost', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.markLeadLostHandler(req, res, handleResponse)
);
router.put('/:lead_id/revert-do-not-contact', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.revertDoNotContactHandler(req, res, handleResponse)
);
router.put('/:lead_id/revert-close', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.revertCloseLeadHandler(req, res, handleResponse)
);
router.put('/:lead_id/revert-lead-lost', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.revertLeadLostHandler(req, res, handleResponse)
);
router.put('/:lead_id/mark-standard-client', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.markStandardClientHandler(req, res, handleResponse)
);
router.get('/:lead_id/status-flags', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getLeadStatusFlagsHandler(req, res, handleResponse)
);
router.post('/:lead_id/send-brochure', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE), (req, res) =>
  leadController.sendBrochure(req, res, handleResponse)
);
router.post('/:lead_id/send-order-form', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE), (req, res) =>
  leadController.sendOrderForm(req, res, handleResponse)
);
router.get('/:lead_id/order-form-summary', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getOrderFormSummary(req, res, handleResponse)
);
router.get(
  '/:lead_id/brochure-email-preview',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => leadController.getLeadBrochureEmailPreviewHandler(req, res, handleResponse)
);
router.get(
  '/:lead_id/order-form-email-preview',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => leadController.getLeadOrderFormEmailPreviewHandler(req, res, handleResponse)
);
router.post('/:lead_id/order-form-revision', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE), (req, res) =>
  leadController.updateOrderFormRevision(req, res, handleResponse)
);
router.get(
  '/:lead_id/order-form-revision-history',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => leadController.getOrderFormRevisionHistory(req, res, handleResponse)
);
router.post('/:lead_id/convert-to-order', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE), (req, res) =>
  leadController.convertLeadToOrder(req, res, handleResponse)
);
router.get(
  '/:lead_id/pa-onboarding-email-preview',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => leadController.getLeadPaOnboardingEmailPreviewHandler(req, res, handleResponse)
);
router.post(
  '/:lead_id/send-reliance-letter',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE),
  (req, res) => leadController.sendRelianceLetter(req, res, handleResponse)
);
router.post(
  '/:lead_id/send-client-login',
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE),
  (req, res) => leadController.sendPaClientLogin(req, res, handleResponse)
);
router.put('/:lead_id', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT), (req, res) =>
  leadController.updateLead(req, res, handleResponse)
);
router.get('/:lead_id/activities', requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW), (req, res) =>
  leadController.getLeadActivities(req, res, handleResponse)
);

module.exports = router;
