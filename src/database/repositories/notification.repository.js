const { normalizeId, parseOptionalId } = require('../../shared/utils/id.util.js');

const TABLE = 'public.notifications';

/** Pagination: default and max limit for list endpoint to prevent heavy queries. */
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    assignedByUserId: row.assigned_by_user_id ?? null,
    type: row.type ?? 'assignment',
    entityType: row.entity_type,
    entityId: row.entity_id,
    title: row.title ?? null,
    message: row.message,
    isRead: row.is_read === true,
    readAt: row.read_at ?? null,
    deletedAt: row.deleted_at ?? null,
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
    createdAt: row.created_at,
  };
}

/**
 * Create a notification. Pass client when inside a transaction (e.g. after reassignLead).
 * When uniqueKey is provided, duplicate inserts (same key) are ignored (returns null).
 * data: { userId, assignedByUserId?, type?, entityType, entityId, title?, message, metadata?, uniqueKey? }
 */
async function create(client, data) {
  const type = data.type ?? 'assignment';
  const uniqueKey = data.uniqueKey ?? null;

  if (uniqueKey) {
    const res = await client.query(
      `INSERT INTO ${TABLE} (user_id, assigned_by_user_id, type, entity_type, entity_id, title, message, metadata, unique_key)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7, $8::jsonb, $9)
       ON CONFLICT (unique_key) WHERE unique_key IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        normalizeId(data.userId),
        data.assignedByUserId != null ? parseOptionalId(data.assignedByUserId) : null,
        type,
        data.entityType,
        data.entityId,
        data.title ?? null,
        data.message,
        data.metadata ? JSON.stringify(data.metadata) : '{}',
        uniqueKey,
      ]
    );
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }

  const res = await client.query(
    `INSERT INTO ${TABLE} (user_id, assigned_by_user_id, type, entity_type, entity_id, title, message, metadata)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7, $8::jsonb)
     RETURNING *`,
    [
      normalizeId(data.userId),
      data.assignedByUserId != null ? parseOptionalId(data.assignedByUserId) : null,
      type,
      data.entityType,
      data.entityId,
      data.title ?? null,
      data.message,
      data.metadata ? JSON.stringify(data.metadata) : '{}',
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

const NOT_DELETED = 'deleted_at IS NULL';

/**
 * List notifications for a user. Only returns notifications where user_id = userId and deleted_at IS NULL.
 * filters: { isRead?: boolean, entityType?: string, type?: string, sort?: 'newest_first'|'oldest_first', limit?, offset? }
 */
async function list(client, userId, filters = {}) {
  const conditions = ['user_id = $1', NOT_DELETED];
  const params = [userId];
  let i = 2;

  if (filters.isRead === true) {
    conditions.push('is_read = true');
  } else if (filters.isRead === false) {
    conditions.push('is_read = false');
  }
  if (filters.entityType) {
    conditions.push(`entity_type = $${i}`);
    params.push(filters.entityType);
    i++;
  }
  if (filters.type) {
    conditions.push(`type = $${i}`);
    params.push(filters.type);
    i++;
  }

  const order = filters.sort === 'oldest_first' ? 'ASC' : 'DESC';
  const rawLimit = parseInt(filters.limit, 10);
  const limit = Math.min(Math.max(1, Number.isNaN(rawLimit) ? DEFAULT_PAGE_LIMIT : rawLimit), MAX_PAGE_LIMIT);
  const rawOffset = parseInt(filters.offset, 10);
  const offset = Math.max(0, Number.isNaN(rawOffset) ? 0 : rawOffset);

  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at ${order}
     LIMIT $${i} OFFSET $${i + 1}`,
    [...params, limit, offset]
  );

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE ${conditions.join(' AND ')}`,
    params
  );
  const total = countRes.rows[0] ? countRes.rows[0].total : 0;

  return { rows: res.rows.map((r) => toRow(r)), total };
}

/**
 * Get unread count for a user (for badge e.g. "11"). Excludes soft-deleted.
 */
async function getUnreadCount(client, userId) {
  const res = await client.query(
    `SELECT COUNT(*)::int AS count FROM ${TABLE}
     WHERE user_id = $1 AND is_read = false AND ${NOT_DELETED}`,
    [userId]
  );
  return res.rows[0] ? res.rows[0].count : 0;
}

/**
 * Mark one notification as read. Returns updated notification or null if not found or not owned by user.
 */
async function markAsRead(client, notificationId, userId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_read = true, read_at = now()
     WHERE id = $1 AND user_id = $2 AND ${NOT_DELETED}
     RETURNING *`,
    [notificationId, userId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Mark all notifications for a user as read (only non-deleted).
 */
async function markAllAsRead(client, userId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_read = true, read_at = now()
     WHERE user_id = $1 AND is_read = false AND ${NOT_DELETED}
     RETURNING id`,
    [userId]
  );
  return res.rowCount || 0;
}

/**
 * Soft delete (dismiss): set deleted_at so notification no longer appears in list/count.
 */
async function softDelete(client, notificationId, userId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET deleted_at = now()
     WHERE id = $1 AND user_id = $2 AND ${NOT_DELETED}
     RETURNING *`,
    [notificationId, userId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Delete notifications older than the given number of days (for cron cleanup).
 * @param client - DB client
 * @param olderThanDays - e.g. 90
 * @returns {Promise<number>} number of rows deleted
 */
async function deleteOlderThan(client, olderThanDays) {
  const res = await client.query(
    `DELETE FROM ${TABLE}
     WHERE created_at < now() - ($1::text || ' days')::interval
     RETURNING id`,
    [String(olderThanDays)]
  );
  return res.rowCount || 0;
}

/** Sanitized limit/offset for list (same bounds as list()). Use in service meta. */
function sanitizePagination(filters) {
  const rawLimit = parseInt(filters?.limit, 10);
  const rawOffset = parseInt(filters?.offset, 10);
  return {
    limit: Math.min(Math.max(1, Number.isNaN(rawLimit) ? DEFAULT_PAGE_LIMIT : rawLimit), MAX_PAGE_LIMIT),
    offset: Math.max(0, Number.isNaN(rawOffset) ? 0 : rawOffset),
  };
}

module.exports = {
  toRow,
  create,
  list,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  softDelete,
  deleteOlderThan,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  sanitizePagination,
};
