const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const emailMailBodyController = require('./email-mail-body.controller');

const router = express.Router();

/** Email mail bodies: allow users with Leads/Clients/Orders permissions (OR). */
const EMAIL_MAIL_BODIES_RBAC_SECTIONS = [
  RBAC_SECTIONS.LEADS,
  RBAC_SECTIONS.CLIENTS,
  RBAC_SECTIONS.ORDERS,
];

const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({ status, message, data });
};

router.use(authMiddleware);

router.get(
  '/list',
  requirePermission(EMAIL_MAIL_BODIES_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => emailMailBodyController.listMailBodies(req, res, handleResponse)
);

router.post(
  '/standard',
  requirePermission(EMAIL_MAIL_BODIES_RBAC_SECTIONS, RBAC_ACTIONS.CREATE),
  (req, res) => emailMailBodyController.createStandardMailBody(req, res, handleResponse)
);

router.get(
  '/:mail_body_id',
  requirePermission(EMAIL_MAIL_BODIES_RBAC_SECTIONS, RBAC_ACTIONS.VIEW),
  (req, res) => emailMailBodyController.getMailBodyById(req, res, handleResponse)
);

router.patch(
  '/:mail_body_id',
  requirePermission(EMAIL_MAIL_BODIES_RBAC_SECTIONS, RBAC_ACTIONS.EDIT),
  (req, res) => emailMailBodyController.updateMailBodyById(req, res, handleResponse)
);

module.exports = router;

