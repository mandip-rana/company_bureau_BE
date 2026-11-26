const express = require('express');
const multer = require('multer');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const userController = require('./user.controller');

router.use(authMiddleware);

const storage = multer.memoryStorage();
const upload = multer({ storage });

router.get('/list', requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.VIEW), userController.list);
router.get('/search', requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.VIEW), userController.search);
router.get('/:id', requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.VIEW), userController.getById);

router.post(
  '/create',
  requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.CREATE),
  upload.single('profile_image'),
  userController.create
);
router.patch(
  '/:id',
  requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.EDIT),
  upload.single('profile_image'),
  userController.update
);

router.post(
  '/:id/send-set-password-email',
  requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.EDIT),
  userController.sendSetPasswordEmail
);

router.delete(
  '/:id',
  requirePermission(RBAC_SECTIONS.USERS, RBAC_ACTIONS.DELETE),
  userController.remove
);

module.exports = router;
