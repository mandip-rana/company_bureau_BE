/**
 * Email module routes: create-lead from email, assign to entity, attachment download.
 * Base path: /api/v1/emails
 * - create-lead, assign, attachment download: :messageId (Outlook Graph message id, or numeric email_id for backward compat)
 */

const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const emailController = require('./email.controller');

const router = express.Router();

router.use(authMiddleware);

router.post(
  '/:messageId/create-lead',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.CREATE),
  (req, res) => emailController.createLeadFromEmail(req, res)
);
router.post(
  '/:messageId/assign',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.EDIT),
  (req, res) => emailController.assignEmail(req, res)
);
router.get(
  '/:messageId/attachments/:attachment_id/download',
  requirePermission(RBAC_SECTIONS.EMAILS, RBAC_ACTIONS.VIEW),
  (req, res) => emailController.downloadAttachment(req, res)
);

module.exports = router;
