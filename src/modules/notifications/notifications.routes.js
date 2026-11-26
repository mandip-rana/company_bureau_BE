const express = require('express');
const router = express.Router();
const authMiddleware = require('../../middleware/auth.middleware');
const { requirePermission } = require('../../rbac/rbac.middleware');
const { RBAC_SECTIONS, RBAC_ACTIONS } = require('../../shared/constants');
const notificationController = require('./notification.controller');

router.use(authMiddleware);

router.get(
  '/list',
  requirePermission(RBAC_SECTIONS.NOTIFICATIONS, RBAC_ACTIONS.VIEW),
  notificationController.getNotifications
);
router.get(
  '/unread-count',
  requirePermission(RBAC_SECTIONS.NOTIFICATIONS, RBAC_ACTIONS.VIEW),
  notificationController.getUnreadCount
);
router.patch(
  '/:notification_id/read',
  requirePermission(RBAC_SECTIONS.NOTIFICATIONS, RBAC_ACTIONS.EDIT),
  notificationController.markAsRead
);
router.post(
  '/mark-all-read',
  requirePermission(RBAC_SECTIONS.NOTIFICATIONS, RBAC_ACTIONS.EDIT),
  notificationController.markAllAsRead
);
router.delete(
  '/:notification_id',
  requirePermission(RBAC_SECTIONS.NOTIFICATIONS, RBAC_ACTIONS.DELETE),
  notificationController.dismiss
);

module.exports = router;
