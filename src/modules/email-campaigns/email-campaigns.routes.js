const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const emailCampaignController = require('./email-campaign.controller');

const router = express.Router();

/** Public: email clients load this URL without Bearer token (optional `.gif` suffix for clients/CDNs). */
const trackOpenHandler = (req, res) => emailCampaignController.trackOpen(req, res);
router.get('/track/open/:token.gif', trackOpenHandler);
router.get('/track/open/:token', trackOpenHandler);

router.use(authMiddleware);

router.get('/entities', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.getEntities(req, res)
);

router.post('/groups', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE), (req, res) =>
  emailCampaignController.createGroup(req, res)
);
router.get('/groups', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.listGroups(req, res)
);
router.patch('/groups/:group_id', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT), (req, res) =>
  emailCampaignController.updateGroupById(req, res)
);
router.get('/groups/:group_id/entities', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.listGroupEntities(req, res)
);
router.get('/groups/:group_id/campaigns', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.listCampaignsByGroup(req, res)
);

router.post('/groups/:group_id/campaigns', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE), (req, res) =>
  emailCampaignController.createCampaignDraft(req, res)
);

router.get('/campaigns/:campaign_id', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.getCampaignById(req, res)
);
router.post('/campaigns/:campaign_id/cancel', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT), (req, res) =>
  emailCampaignController.cancelCampaign(req, res)
);
router.post('/campaigns/:campaign_id/send', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT), (req, res) =>
  emailCampaignController.sendCampaign(req, res)
);
router.post('/campaigns/:campaign_id/retry-failed', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT), (req, res) =>
  emailCampaignController.retryFailedRecipients(req, res)
);
router.post('/campaigns/:campaign_id/send-test', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT), (req, res) =>
  emailCampaignController.sendCampaignTest(req, res)
);

router.get('/lead/search', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.searchLeads(req, res)
);
router.get('/client/search', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.searchClients(req, res)
);
router.get('/order/search', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), (req, res) =>
  emailCampaignController.searchOrders(req, res)
);

module.exports = router;
