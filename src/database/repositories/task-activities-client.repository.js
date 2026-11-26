const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'task_activities_client';

const TAG_LABELS = { AUTO: 'Auto', INTERNAL: 'Internal', EXTERNAL: 'External' };
const STATUS_LABELS = { COMPLETED: 'Completed', PENDING: 'Pending' };

function parseMetadata(row) {
  if (!row || row.metadata == null) return {};
  if (typeof row.metadata === 'object' && !Buffer.isBuffer(row.metadata)) return row.metadata;
  return {};
}

function relativeDueLabel(dueAt) {
  if (!dueAt) return null;
  const d = dueAt instanceof Date ? dueAt : new Date(dueAt);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const diffDays = Math.round((start(d) - start(now)) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (diffDays > 1) return `In ${diffDays} days`;
  if (diffDays < -1) return `${-diffDays} days ago`;
  return null;
}

function buildUiFields(row, parsedMeta, performerName, assigneeName) {
  const itemKind =
    row.item_kind ||
    (row.activity_type === 'task' || row.activity_type === 'task_status' ? 'task' : 'system');
  let referenceCode = row.reference_code != null && String(row.reference_code).trim()
    ? String(row.reference_code).trim()
    : null;
  if (!referenceCode) {
    if (itemKind === 'task') {
      referenceCode =
        parsedMeta.taskCode != null
          ? String(parsedMeta.taskCode)
          : parsedMeta.task_code != null
            ? String(parsedMeta.task_code)
            : null;
    }
    if (!referenceCode && itemKind === 'system') {
      const at = String(row.activity_type || '');
      const oc = parsedMeta.orderCode ?? parsedMeta.order_code;
      if (oc != null && String(oc).trim() && at.startsWith('order_')) {
        referenceCode = String(oc).trim();
      } else {
        referenceCode = 'System';
      }
    }
  }

  const dueAt = row.due_at ?? parsedMeta.dueAt ?? parsedMeta.due_at ?? null;
  const assignedToUserId = row.assigned_to_user_id ?? parsedMeta.assignedToUserId ?? null;
  const assignedToName =
    assigneeName ||
    (parsedMeta.assignedToName != null ? String(parsedMeta.assignedToName) : null) ||
    null;

  const rawStatus = parsedMeta.taskStatus || row.activity_status || null;
  const st = rawStatus != null ? String(rawStatus).toUpperCase() : '';
  const isPendingHighlight =
    itemKind === 'task'
      ? st !== 'COMPLETED' && st !== 'CANCELLED'
      : row.activity_status === 'PENDING' || row.activity_status === 'pending';

  return {
    kind: itemKind,
    referenceCode,
    dueAt,
    dueRelative: dueAt ? relativeDueLabel(dueAt) : null,
    assignedToUserId: assignedToUserId != null ? normalizeId(assignedToUserId) : null,
    assignedToName,
    sentOn: row.created_at,
    createdOn: row.created_at,
    isPendingHighlight: Boolean(isPendingHighlight),
  };
}

function toRow(row) {
  if (!row) return null;
  const parsedMeta = parseMetadata(row);
  const performerName =
    row.performed_by_display != null && String(row.performed_by_display).trim()
      ? String(row.performed_by_display).trim()
      : row.performer_first_name != null || row.performer_last_name != null
        ? [row.performer_first_name, row.performer_last_name].filter(Boolean).join(' ').trim() || null
        : null;
  const assigneeName =
    row.assignee_first_name != null || row.assignee_last_name != null
      ? [row.assignee_first_name, row.assignee_last_name].filter(Boolean).join(' ').trim() || null
      : null;

  const activityTag = row.activity_tag ? TAG_LABELS[row.activity_tag] || row.activity_tag : null;
  const activityStatus = row.activity_status
    ? STATUS_LABELS[row.activity_status] || row.activity_status
    : null;

  const ui = buildUiFields(row, parsedMeta, performerName, assigneeName);

  return {
    id: row.id,
    clientId: row.client_id,
    activityType: row.activity_type,
    title: row.title,
    description: row.description,
    timestamp: row.created_at,
    performedBy: row.performed_by,
    userName: performerName || null,
    isInternal: row.is_internal === true,
    createdAt: row.created_at,
    callDurationMinutes: row.call_duration_minutes != null ? row.call_duration_minutes : null,
    activityTag,
    activityStatus,
    oldValue: row.old_value || null,
    newValue: row.new_value || null,
    metadata: parsedMeta,
    itemKind: row.item_kind || null,
    referenceCode: row.reference_code ?? null,
    dueAt: row.due_at ?? null,
    assignedToUserId: row.assigned_to_user_id ?? null,
    taskId: row.task_id ?? null,
    ui,
  };
}

/**
 * @param {object} data
 * @param {number} data.clientId
 * @param {string} [data.activityType]
 * @param {string} [data.itemKind]
 * @param {string|null} [data.referenceCode]
 * @param {Date|string|null} [data.dueAt]
 * @param {number|null} [data.assignedToUserId]
 * @param {number|null} [data.taskId]
 */
async function create(dbClient, data) {
  const metaJson =
    data.metadata && typeof data.metadata === 'object' ? JSON.stringify(data.metadata) : '{}';
  const itemKind = data.itemKind ?? (data.activityType === 'task' ? 'task' : 'system');
  const res = await dbClient.query(
    `INSERT INTO ${TABLE}
      (client_id, activity_type, title, description, performed_by, performed_by_display,
       is_internal, activity_tag, activity_status, old_value, new_value, call_duration_minutes, metadata,
       item_kind, reference_code, due_at, assigned_to_user_id, task_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, $17, $18)
     RETURNING *`,
    [
      data.clientId,
      data.activityType ?? 'system',
      data.title ?? 'Activity',
      data.description ?? null,
      data.performedBy ?? null,
      data.performedByDisplay ?? null,
      data.isInternal === true,
      data.activityTag ?? null,
      data.activityStatus ?? null,
      data.oldValue ?? null,
      data.newValue ?? null,
      data.callDurationMinutes ?? null,
      metaJson,
      itemKind,
      data.referenceCode ?? null,
      data.dueAt ?? null,
      data.assignedToUserId ?? null,
      data.taskId ?? null,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByClientId(dbClient, clientId, options = {}) {
  const excludeTypes = Array.isArray(options.excludeActivityTypes) ? options.excludeActivityTypes : [];
  const params = [clientId];
  let where = 'WHERE t.client_id = $1';
  if (excludeTypes.length) {
    params.push(excludeTypes);
    where += ` AND NOT (t.activity_type = ANY($2::varchar[]))`;
  }
  const res = await dbClient.query(
    `SELECT t.id, t.client_id, t.activity_type, t.title, t.description,
            t.performed_by, t.performed_by_display, t.is_internal, t.created_at,
            t.call_duration_minutes, t.activity_tag, t.activity_status, t.old_value, t.new_value,
            t.metadata, t.item_kind, t.reference_code, t.due_at, t.assigned_to_user_id, t.task_id,
            u.first_name AS performer_first_name, u.last_name AS performer_last_name,
            a.first_name AS assignee_first_name, a.last_name AS assignee_last_name
     FROM ${TABLE} t
     LEFT JOIN users u ON u.id = t.performed_by
     LEFT JOIN users a ON a.id = t.assigned_to_user_id
     ${where}
     ORDER BY t.created_at DESC`,
    params
  );
  return res.rows.map(toRow);
}

/** Client timeline rows whose JSON metadata references this order (orderId / order_id), scoped to the order's client. */
async function listByOrderId(dbClient, orderId) {
  const oid = normalizeId(orderId);
  if (!oid || Number.isNaN(oid)) return [];
  const res = await dbClient.query(
    `SELECT t.id, t.client_id, t.activity_type, t.title, t.description,
            t.performed_by, t.performed_by_display, t.is_internal, t.created_at,
            t.call_duration_minutes, t.activity_tag, t.activity_status, t.old_value, t.new_value,
            t.metadata, t.item_kind, t.reference_code, t.due_at, t.assigned_to_user_id, t.task_id,
            u.first_name AS performer_first_name, u.last_name AS performer_last_name,
            a.first_name AS assignee_first_name, a.last_name AS assignee_last_name
     FROM ${TABLE} t
     INNER JOIN orders o ON o.id = $1 AND o.client_id = t.client_id
     LEFT JOIN users u ON u.id = t.performed_by
     LEFT JOIN users a ON a.id = t.assigned_to_user_id
     WHERE (
       (NULLIF(trim(t.metadata->>'orderId'), '') IS NOT NULL
         AND (t.metadata->>'orderId') = $1::text)
       OR (NULLIF(trim(t.metadata->>'order_id'), '') IS NOT NULL
         AND (t.metadata->>'order_id') = $1::text)
     )
     ORDER BY t.created_at DESC`,
    [oid]
  );
  return res.rows.map(toRow);
}

module.exports = {
  create,
  listByClientId,
  listByOrderId,
  toRow,
};
