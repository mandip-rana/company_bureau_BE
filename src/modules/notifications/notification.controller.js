const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const notificationService = require('./notification.service');
const notificationSocket = require('./notification.socket');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

/**
 * GET /notifications
 * Query: is_read (true|false), entity_type, sort (newest_first|oldest_first), limit, offset
 * Returns only notifications for the authenticated user (recipient).
 */
async function getNotifications(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const filters = {
      isRead: req.query.is_read === 'true' ? true : req.query.is_read === 'false' ? false : undefined,
      entityType: req.query.entity_type || undefined,
      type: req.query.type || undefined,
      sort: req.query.sort === 'oldest_first' ? 'oldest_first' : 'newest_first',
      limit: req.query.limit,
      offset: req.query.offset,
    };
    const result = await notificationService.list(userId, filters);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notifications retrieved successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/**
 * GET /notifications/unread-count
 * Returns { count } for badge (e.g. 11). Frontend can poll for live updates.
 */
async function getUnreadCount(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const count = await notificationService.getUnreadCount(userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Unread count retrieved successfully', { count });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/**
 * PATCH /notifications/:notification_id/read
 * Mark one notification as read. Only the recipient can mark their own.
 */
async function markAsRead(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const notificationId = parseRouteId(req.params.notification_id, 'notification_id');
    const notification = await notificationService.markAsRead(notificationId, userId);
    if (!notification) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Notification not found or already read', null);
    }
    notificationSocket.emitUnreadCount(userId).catch(() => {});
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notification marked as read', notification);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/**
 * POST /notifications/mark-all-read
 * Mark all notifications for the current user as read.
 */
async function markAllAsRead(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const updatedCount = await notificationService.markAllAsRead(userId);
    notificationSocket.emitUnreadCount(userId).catch(() => {});
    handleResponse(res, constants.HTTP_STATUS.OK, 'All notifications marked as read', { updatedCount });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/**
 * DELETE /notifications/:notification_id
 * Soft delete (dismiss): remove from list, e.g. swipe to remove. Only the recipient can dismiss.
 */
async function dismiss(req, res) {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const notificationId = parseRouteId(req.params.notification_id, 'notification_id');
    const notification = await notificationService.dismiss(notificationId, userId);
    if (!notification) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Notification not found or already dismissed', null);
    }
    notificationSocket.emitUnreadCount(userId).catch(() => {});
    handleResponse(res, constants.HTTP_STATUS.OK, 'Notification dismissed', notification);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  dismiss,
};
