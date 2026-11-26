/**
 * Outlook routes for lead flow: health, auth status, and email list from lead inbox.
 * All email endpoints are protected; structure allows future extension for CRM lead creation.
 */

const express = require('express');
const outlookService = require('./outlook.service');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');

const router = express.Router();
const outlookWebhookController = require('./outlook-webhook.controller');

// ── Public (no auth) ─────────────────────────────────────────────────────
router.post('/webhooks/graph', outlookWebhookController.handleGraphWebhook);
router.get('/webhooks/graph', outlookWebhookController.handleGraphWebhook);
router.get('/health', (req, res) =>
  res.json({ status: 'ok', service: 'outlook', timestamp: new Date().toISOString() })
);
router.get('/auth/status', async (req, res, next) => {
  try {
    const data = await outlookService.getAuthStatus();
    res.json(data);
  } catch (err) {
    next(err);
  }
});
router.get('/permissions', async (req, res, next) => {
  try {
    const data = await outlookService.getPermissions();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// ── Protected: lead inbox emails ─────────────────────────────────────────
router.use(authMiddleware);
router.get('/emails', requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW), async (req, res, next) => {
  try {
    const top = req.query.top;
    const data = await outlookService.listLeadInboxEmails({ top });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
