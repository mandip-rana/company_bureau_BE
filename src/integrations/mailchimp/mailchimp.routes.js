const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const mailchimpController = require('./mailchimp.controller');
const mailchimpHistoryController = require('./mailchimpHistoryController');

const router = express.Router();

router.use(authMiddleware);

router.get(
  '/campaigns',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  (req, res) => mailchimpHistoryController.getAllCampaigns(req, res)
);
router.post(
  '/campaigns',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  (req, res) => mailchimpHistoryController.createCampaign(req, res)
);
router.get(
  '/campaigns/:id',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  (req, res) => mailchimpHistoryController.getCampaignById(req, res)
);
router.patch(
  '/campaigns/:id',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  (req, res) => mailchimpHistoryController.updateCampaign(req, res)
);
router.delete(
  '/campaigns/:id',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.DELETE),
  (req, res) => mailchimpHistoryController.deleteCampaign(req, res)
);

router.post(
  '/broadcast',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  (req, res) => mailchimpController.sendBroadcast(req, res)
);

module.exports = router;
