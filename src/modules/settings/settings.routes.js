const express = require('express');
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const departmentController = require('./department.controller');
const roleController = require('./role.controller');

const router = express.Router();

router.use(authMiddleware);

// Departments (Settings > Departments). List also allowed for User Management (e.g. create-user flows).
const settingsOrUsersView = [RBAC_SECTIONS.SETTINGS, RBAC_SECTIONS.USERS];
router.get('/departments', requirePermission(settingsOrUsersView, RBAC_ACTIONS.VIEW), departmentController.list);
router.get('/departments/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.VIEW), departmentController.getById);
router.post('/departments', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.CREATE), departmentController.create);
router.patch('/departments/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.EDIT), departmentController.update);
router.delete('/departments/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.DELETE), departmentController.remove);

// Roles & permissions (Settings > Roles). ?with_permissions=true for full list with permissions
router.get('/roles/sections', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.VIEW), roleController.listSections);
router.get('/roles', requirePermission(settingsOrUsersView, RBAC_ACTIONS.VIEW), roleController.list);
router.get('/roles/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.VIEW), roleController.getById);
router.post('/roles', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.CREATE), roleController.create);
router.patch('/roles/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.EDIT), roleController.update);
router.delete('/roles/:id', requirePermission(RBAC_SECTIONS.SETTINGS, RBAC_ACTIONS.DELETE), roleController.remove);

module.exports = router;
