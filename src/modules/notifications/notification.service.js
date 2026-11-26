const { pool } = require('../../config/database');
const notificationRepo = require('../../database/repositories/notification.repository');
const constants = require('../../shared/constants');

/**
 * Create a notification (e.g. when something is assigned to a user).
 * Call from within an existing transaction by passing the same client.
 * When uniqueKey is provided, duplicate events (same key) are ignored (returns null).
 * data: { userId, assignedByUserId?, type?, entityType, entityId, title?, message, metadata?, uniqueKey? }
 */
async function create(client, data) {
  return notificationRepo.create(client, {
    ...data,
    type: data.type ?? constants.NOTIFICATION_TYPES.ASSIGNMENT,
  });
}

/**
 * List notifications for the current user. Only returns non-deleted for userId (recipient).
 * filters: { isRead?, entityType?, type?, sort?, limit?, offset? }
 */
async function list(userId, filters = {}) {
  const result = await notificationRepo.list(pool, userId, filters);
  const { limit, offset } = notificationRepo.sanitizePagination(filters);
  return {
    notifications: result.rows,
    meta: {
      total: result.total,
      limit,
      offset,
    },
  };
}

/**
 * Unread count for badge (e.g. "11"). Excludes soft-deleted. Frontend can poll for live updates.
 */
async function getUnreadCount(userId) {
  return notificationRepo.getUnreadCount(pool, userId);
}

/**
 * Mark a single notification as read. Returns the updated notification or null if not found/unauthorized.
 */
async function markAsRead(notificationId, userId) {
  return notificationRepo.markAsRead(pool, notificationId, userId);
}

/**
 * Mark all notifications for the user as read (non-deleted only).
 */
async function markAllAsRead(userId) {
  return notificationRepo.markAllAsRead(pool, userId);
}

/**
 * Soft delete (dismiss): remove notification from user's list (e.g. swipe to remove).
 */
async function dismiss(notificationId, userId) {
  return notificationRepo.softDelete(pool, notificationId, userId);
}

/**
 * Delete notifications older than N days (for cron). Returns number deleted.
 */
async function cleanupOlderThanDays(olderThanDays = 90) {
  const client = await pool.connect();
  try {
    const deleted = await notificationRepo.deleteOlderThan(client, olderThanDays);
    return { deleted, olderThanDays };
  } finally {
    client.release();
  }
}

module.exports = {
  create,
  list,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  dismiss,
  cleanupOlderThanDays,
};
