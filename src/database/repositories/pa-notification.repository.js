const { normalizeId, requireId } = require('../../shared/utils/id.util.js');

const TABLE = 'pa_notifications';

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;
const NOT_DELETED = 'deleted_at IS NULL';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: normalizeId(row.pa_client_id),
    title: row.title,
    message: row.message ?? null,
    type: row.type,
    referenceType: row.reference_type ?? null,
    referenceId: row.reference_id != null ? normalizeId(row.reference_id) : null,
    isRead: row.is_read === true,
    createdAt: row.created_at,
    readAt: row.read_at ?? null,
    deletedAt: row.deleted_at ?? null,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (pa_client_id, title, message, type, reference_type, reference_id)
     VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid)
     RETURNING *`,
    [
      requireId(data.paClientId, 'pa_client_id'),
      data.title,
      data.message ?? null,
      data.type ?? 'info',
      data.referenceType ?? null,
      data.referenceId != null ? normalizeId(data.referenceId) : null,
    ]
  );
  const row = toRow(res.rows[0]);
  if (row) {
    setImmediate(() => {
      try {
        const paPortalNotificationSocket = require('../../modules/pa-portal/pa-portal-notification.socket');
        paPortalNotificationSocket.notifyPaClientLive(row.paClientId, row);
      } catch (_) {
        /* socket optional */
      }
    });
  }
  return row;
}

function sanitizePagination(filters = {}) {
  const rawLimit = parseInt(filters.limit, 10);
  const rawOffset = parseInt(filters.offset, 10);
  const rawPage = parseInt(filters.page, 10);
  let offset = Math.max(0, Number.isNaN(rawOffset) ? 0 : rawOffset);
  const limit = Math.min(
    Math.max(1, Number.isNaN(rawLimit) ? DEFAULT_PAGE_LIMIT : rawLimit),
    MAX_PAGE_LIMIT
  );
  if (!Number.isNaN(rawPage) && rawPage > 0 && Number.isNaN(rawOffset)) {
    offset = (rawPage - 1) * limit;
  }
  return { limit, offset };
}

/**
 * List notifications for a PA client (non-deleted only).
 * filters: { isRead?, referenceType?, entityType?, type?, sort?, limit?, offset?, page?, unreadOnly? }
 */
async function list(client, paClientId, filters = {}) {
  const pid = requireId(paClientId, 'pa_client_id');
  const conditions = ['pa_client_id = $1', NOT_DELETED];
  const params = [pid];
  let i = 2;

  if (filters.isRead === true) {
    conditions.push('is_read = true');
  } else if (filters.isRead === false) {
    conditions.push('is_read = false');
  } else if (filters.unreadOnly === true) {
    conditions.push('is_read = false');
  }

  const referenceType = filters.referenceType || filters.entityType;
  if (referenceType) {
    conditions.push(`reference_type = $${i}`);
    params.push(String(referenceType).trim());
    i++;
  }
  if (filters.type) {
    conditions.push(`type = $${i}`);
    params.push(String(filters.type).trim());
    i++;
  }

  const order = filters.sort === 'oldest_first' ? 'ASC' : 'DESC';
  const { limit, offset } = sanitizePagination(filters);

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
  const total = countRes.rows[0]?.total ?? 0;

  return { rows: res.rows.map((r) => toRow(r)), total };
}

async function getUnreadCount(client, paClientId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT COUNT(*)::int AS count FROM ${TABLE}
     WHERE pa_client_id = $1::uuid AND is_read = false AND ${NOT_DELETED}`,
    [pid]
  );
  return res.rows[0]?.count ?? 0;
}

async function markAsRead(client, notificationId, paClientId) {
  const nid = requireId(notificationId, 'notification_id');
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_read = true, read_at = COALESCE(read_at, NOW())
     WHERE id = $1::uuid AND pa_client_id = $2::uuid AND ${NOT_DELETED}
     RETURNING *`,
    [nid, pid]
  );
  return toRow(res.rows[0]);
}

async function markAllAsRead(client, paClientId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_read = true, read_at = COALESCE(read_at, NOW())
     WHERE pa_client_id = $1::uuid AND is_read = false AND ${NOT_DELETED}
     RETURNING id`,
    [pid]
  );
  return res.rowCount ?? 0;
}

async function softDelete(client, notificationId, paClientId) {
  const nid = requireId(notificationId, 'notification_id');
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `UPDATE ${TABLE}
     SET deleted_at = NOW()
     WHERE id = $1::uuid AND pa_client_id = $2::uuid AND ${NOT_DELETED}
     RETURNING *`,
    [nid, pid]
  );
  return toRow(res.rows[0]);
}

async function countUnread(client, paClientId) {
  return getUnreadCount(client, paClientId);
}

/** @deprecated use list() */
async function listByPaClientId(client, paClientId, { unreadOnly = false, limit = 50, offset = 0 } = {}) {
  const result = await list(client, paClientId, {
    unreadOnly,
    limit,
    offset,
    sort: 'newest_first',
  });
  return result.rows;
}

/** @deprecated use markAsRead() */
async function markRead(client, id, paClientId) {
  return markAsRead(client, id, paClientId);
}

/** @deprecated use markAllAsRead() */
async function markAllRead(client, paClientId) {
  await markAllAsRead(client, paClientId);
}

module.exports = {
  toRow,
  create,
  list,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  softDelete,
  countUnread,
  listByPaClientId,
  markRead,
  markAllRead,
  sanitizePagination,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
};
