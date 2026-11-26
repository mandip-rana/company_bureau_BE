const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const commissionController = require('./commission.controller');

const router = express.Router();
router.use(authMiddleware);

const commissionAdmin = RBAC_SECTIONS.COMMISSION_ADMIN;

/** Nav visibility: My Commission + Admin Commission only. */
router.get('/access', commissionController.getAccess);

/** My Commission — token + eligible department membership, filter by ?month=YYYY-MM */
router.get('/me', commissionController.getMyCommission);

/** Admin Commission Management — salesperson list from auth token, ?month= &search= */
router.get(
  '/admin',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.getAdminManagement
);

/** Admin View button — same overview as /me for the selected salesperson */
router.get(
  '/admin/salespersons/:userId',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.getAdminSalespersonCommission
);

/** Get / set commission-eligible departments */
router.get(
  '/admin/departments',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.getCommissionDepartments
);

router.put(
  '/admin/departments',
  requirePermission(commissionAdmin, RBAC_ACTIONS.EDIT),
  commissionController.setCommissionDepartments
);

/** Slab settings (departments managed via /admin/departments) */
router.get(
  '/admin/settings/history',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.getAdminSettingsHistory
);

router.get(
  '/admin/settings',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.getAdminSettings
);

router.put(
  '/admin/settings',
  requirePermission(commissionAdmin, RBAC_ACTIONS.EDIT),
  commissionController.updateAdminSettings
);

/** Participant enrollment (commission_participants table) */
router.get(
  '/admin/participants',
  requirePermission(commissionAdmin, RBAC_ACTIONS.VIEW),
  commissionController.listParticipants
);

router.post(
  '/admin/participants',
  requirePermission(commissionAdmin, RBAC_ACTIONS.EDIT),
  commissionController.addParticipant
);

router.delete(
  '/admin/participants/:userId',
  requirePermission(commissionAdmin, RBAC_ACTIONS.EDIT),
  commissionController.removeParticipant
);

module.exports = router;
