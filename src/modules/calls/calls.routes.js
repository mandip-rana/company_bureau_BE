const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const controller = require('./calls.controller');

const router = express.Router();

function callsWebhookGuard(req, res, next) {
  const secret = process.env.CALLS_WEBHOOK_SECRET;
  if (!secret || !String(secret).trim()) return next();

  const sentHeader = req.headers['x-calls-webhook-secret'] || req.headers['x-webhook-secret'];
  const authHeader = req.headers.authorization;
  const sentBearer =
    typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const ok = sentHeader === secret || sentBearer === secret;
  if (!ok) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return next();
}

router.post('/3CX-webhook', callsWebhookGuard, controller.webhook);

router.use(authMiddleware);

router.get('/', requirePermission(RBAC_SECTIONS.CALLS, RBAC_ACTIONS.VIEW), controller.list);
router.get(
  '/client/:clientId',
  requirePermission([RBAC_SECTIONS.CALLS, RBAC_SECTIONS.CLIENTS], RBAC_ACTIONS.VIEW),
  controller.listByClientId
);
router.patch(
  '/:id/assign',
  requirePermission(RBAC_SECTIONS.CALLS, RBAC_ACTIONS.EDIT),
  controller.assignClient
);
router.delete(
  '/:id',
  requirePermission(RBAC_SECTIONS.CALLS, RBAC_ACTIONS.DELETE),
  controller.remove
);

module.exports = router;
