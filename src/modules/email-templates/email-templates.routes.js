const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const emailTemplateController = require('./email-template.controller');

const router = express.Router();

/** Email templates: allow users with Settings or Emails section permissions (OR). */
const EMAIL_TEMPLATES_RBAC_SECTIONS = [RBAC_SECTIONS.SETTINGS, RBAC_SECTIONS.EMAILS];

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({ status, message, data });
};

router.use(authMiddleware);

router.post(
  '/',
  requirePermission(EMAIL_TEMPLATES_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  (req, res) => emailTemplateController.createEmailTemplate(req, res, handleResponse)
);

router.get(
  '/list',
  requirePermission(EMAIL_TEMPLATES_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => emailTemplateController.listEmailTemplates(req, res, handleResponse)
);

router.get(
  '/:template_id',
  requirePermission(EMAIL_TEMPLATES_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => emailTemplateController.getEmailTemplateById(req, res, handleResponse)
);

router.patch(
  '/:template_id',
  requirePermission(EMAIL_TEMPLATES_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  (req, res) => emailTemplateController.updateEmailTemplate(req, res, handleResponse)
);

router.delete(
  '/:template_id',
  requirePermission(EMAIL_TEMPLATES_RBAC_SECTIONS, RBAC_ACTIONS.DELETE),
  (req, res) => emailTemplateController.deleteEmailTemplate(req, res, handleResponse)
);

module.exports = router;
