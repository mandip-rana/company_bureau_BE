const express = require('express');
const verifyJWT = require('../middleware/auth.middleware');
const { requirePermission } = require('../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../shared/constants');

const router = express.Router();

// Placeholder handlers for showing middleware integration.
router.get(
  '/',
  verifyJWT,
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.VIEW),
  (req, res) => res.status(200).json({ message: 'List leads (authorized)' })
);

router.post(
  '/',
  verifyJWT,
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.CREATE),
  (req, res) => res.status(201).json({ message: 'Create lead (authorized)' })
);

router.put(
  '/:id',
  verifyJWT,
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.EDIT),
  (req, res) => res.status(200).json({ message: `Update lead ${req.params.id} (authorized)` })
);

router.delete(
  '/:id',
  verifyJWT,
  requirePermission(RBAC_SECTIONS.LEADS, RBAC_ACTIONS.DELETE),
  (req, res) => res.status(200).json({ message: `Delete lead ${req.params.id} (authorized)` })
);

module.exports = router;
