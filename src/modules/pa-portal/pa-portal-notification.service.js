const { pool } = require('../../config/database');
const paNotificationRepo = require('../../database/repositories/pa-notification.repository');

/**
 * Create a PA portal notification (inside or outside a transaction).
 * Pass `client` when already in a DB transaction.
 */
async function create(client, data) {
  return paNotificationRepo.create(client, data);
}

function mapNotificationToApi(row) {
  if (!row) return null;
  return {
    id: row.id,
    paClientId: row.paClientId,
    type: row.type,
    entityType: row.referenceType ?? null,
    entityId: row.referenceId ?? null,
    referenceType: row.referenceType ?? null,
    referenceId: row.referenceId ?? null,
    title: row.title,
    message: row.message ?? null,
    isRead: row.isRead === true,
    readAt: row.readAt ?? null,
    deletedAt: row.deletedAt ?? null,
    createdAt: row.createdAt,
  };
}

/**
 * List notifications for the authenticated PA client.
 * filters: { isRead?, referenceType?, entityType?, type?, sort?, limit?, offset?, page? }
 */
async function list(paClientId, filters = {}) {
  const result = await paNotificationRepo.list(pool, paClientId, filters);
  const { limit, offset } = paNotificationRepo.sanitizePagination(filters);
  return {
    notifications: result.rows.map(mapNotificationToApi),
    meta: {
      total: result.total,
      limit,
      offset,
    },
  };
}

async function getUnreadCount(paClientId) {
  return paNotificationRepo.getUnreadCount(pool, paClientId);
}

async function markAsRead(notificationId, paClientId) {
  const row = await paNotificationRepo.markAsRead(pool, notificationId, paClientId);
  return mapNotificationToApi(row);
}

async function markAllAsRead(paClientId) {
  return paNotificationRepo.markAllAsRead(pool, paClientId);
}

async function dismiss(notificationId, paClientId) {
  const row = await paNotificationRepo.softDelete(pool, notificationId, paClientId);
  return mapNotificationToApi(row);
}

module.exports = {
  create,
  mapNotificationToApi,
  list,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  dismiss,
};
