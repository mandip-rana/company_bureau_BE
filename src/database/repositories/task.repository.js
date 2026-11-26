const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'tasks';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    taskCode: row.task_code ?? null,
    source: row.source != null ? String(row.source) : 'manual',
    automationRuleId: row.automation_rule_id != null ? String(row.automation_rule_id) : null,
    orderServiceId: row.order_service_id != null ? String(row.order_service_id) : null,
    orderServiceStageId: row.order_service_stage_id != null ? String(row.order_service_stage_id) : null,
    taskType: row.task_type ?? null,
    activityType: row.activity_type ?? null,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id ?? null,
    clientId: row.client_id ?? null,
    orderId: row.order_id ?? null,
    // Derived dynamically (do not store/drive correctness with a persisted flag)
    isOverdue: row.end_at
      ? (row.end_at instanceof Date ? row.end_at : new Date(row.end_at)) < new Date() &&
        row.status !== 'COMPLETED' &&
        row.status !== 'CANCELLED'
      : false,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    // Backward compatible response field (derived)
    leadId: row.entity_type === 'lead' ? row.entity_id : null,
    subject: row.subject,
    description: row.description,
    note: row.description,
    startAt: row.start_at,
    endAt: row.end_at,
    departmentId: row.department_id ?? null,
    assignedToUserId: row.assigned_to_user_id,
    assignedByUserId: row.assigned_by_user_id,
    priority: row.priority,
    territory: row.territory,
    status: row.status,
    reminderEnabled: row.reminder_enabled === true,
    remindBeforeMinutes: row.remind_before_minutes,
    reminderScheduledAt: row.reminder_scheduled_at,
    notifyMe: row.notify_me === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const entityType = data.entityType ?? data.entity_type ?? null;
  const entityId = data.entityId ?? data.entity_id ?? null;

  const clientId = data.clientId ?? data.client_id ?? null;
  const orderId = data.orderId ?? data.order_id ?? null;

  const activityType = data.activityType ?? data.activity_type ?? null;
  const taskType = data.taskType ?? data.task_type ?? null;

  const reminderEnabled = data.reminderEnabled ?? data.reminder_enabled ?? false;
  const remindBeforeMinutes = data.remindBeforeMinutes ?? data.remind_before_minutes ?? null;
  const reminderScheduledAt = data.reminderScheduledAt ?? data.reminder_scheduled_at ?? null;
  const notifyMe = data.notifyMe === true || data.notify_me === true;

  const source = data.source != null ? String(data.source).toLowerCase() : 'manual';
  const safeSource = source === 'auto' ? 'auto' : 'manual';
  const rawAutomationRuleId = data.automationRuleId ?? data.automation_rule_id;
  const parsedRuleId =
    rawAutomationRuleId != null && rawAutomationRuleId !== ''
      ? normalizeId(rawAutomationRuleId)
      : null;
  const safeAutomationRuleId =
    parsedRuleId != null && isValidId(parsedRuleId) ? parsedRuleId : null;
  const rawOsId = data.orderServiceId ?? data.order_service_id;
  const parsedOsId = rawOsId != null && rawOsId !== '' ? normalizeId(rawOsId) : null;
  const safeOrderServiceId = parsedOsId != null && isValidId(parsedOsId) ? parsedOsId : null;
  const rawStageId = data.orderServiceStageId ?? data.order_service_stage_id;
  const parsedStageId = rawStageId != null && rawStageId !== '' ? normalizeId(rawStageId) : null;
  const safeOrderServiceStageId =
    parsedStageId != null && isValidId(parsedStageId) ? parsedStageId : null;

  const res = await client.query(
    `INSERT INTO ${TABLE} (
       task_code,
       task_type,
       activity_type,
       entity_type,
       entity_id,
       client_id,
       order_id,
       order_service_id,
       order_service_stage_id,
       subject,
       description,
       start_at,
       end_at,
       department_id,
       assigned_to_user_id,
       assigned_by_user_id,
       priority,
       territory,
       status,
       reminder_enabled,
       remind_before_minutes,
       reminder_scheduled_at,
       notify_me,
       source,
       automation_rule_id,
       attachments
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26::jsonb)
     RETURNING *`,
    [
      data.taskCode ?? null,
      taskType,
      activityType,
      entityType,
      entityId,
      clientId,
      orderId,
      safeOrderServiceId,
      safeOrderServiceStageId,
      data.subject,
      data.description ?? null,
      data.startAt,
      data.endAt ?? null,
      data.departmentId ?? null,
      data.assignedToUserId ?? null,
      data.assignedByUserId ?? null,
      data.priority ?? null,
      data.territory ?? null,
      data.status ?? 'TODO',
      reminderEnabled,
      remindBeforeMinutes,
      reminderScheduledAt,
      notifyMe,
      safeSource,
      safeAutomationRuleId,
      JSON.stringify(data.attachments ?? []),
    ]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateStatus(client, id, status) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    [id, status]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateById(client, id, data = {}) {
  const allowed = [
    'task_type',
    'activity_type',
    'entity_type',
    'entity_id',
    'client_id',
    'order_id',
    'order_service_id',
    'order_service_stage_id',
    'subject',
    'description',
    'end_at',
    'department_id',
    'assigned_to_user_id',
    'priority',
    'territory',
    'reminder_enabled',
    'remind_before_minutes',
    'reminder_scheduled_at',
    'notify_me',
    'attachments',
    'source',
    'automation_rule_id',
  ];

  const sets = [];
  const params = [id];
  let i = 2;

  for (const key of allowed) {
    if (data[key] === undefined) continue;
    if (key === 'attachments') {
      sets.push(`${key} = $${i}::jsonb`);
      params.push(JSON.stringify(data[key] ?? []));
    } else {
      sets.push(`${key} = $${i}`);
      params.push(data[key]);
    }
    i++;
  }

  if (!sets.length) {
    const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }

  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByFilters(client, filters = {}) {
  const conditions = [];
  const params = [];
  let i = 1;

  if (filters.leadId != null) {
    conditions.push(`entity_type = 'lead' AND entity_id = $${i}`);
    params.push(filters.leadId);
    i++;
  }
  if (filters.assignedToUserId != null) {
    conditions.push(`assigned_to_user_id = $${i}`);
    params.push(filters.assignedToUserId);
    i++;
  }
  if (filters.assignedByUserId != null) {
    conditions.push(`assigned_by_user_id = $${i}`);
    params.push(filters.assignedByUserId);
    i++;
  }
  if (filters.userIdOr != null) {
    conditions.push(`(assigned_to_user_id = $${i} OR assigned_by_user_id = $${i})`);
    params.push(filters.userIdOr);
    i++;
  }
  if (filters.status) {
    conditions.push(`status = $${i}`);
    params.push(filters.status);
    i++;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     ${where}
     ORDER BY start_at DESC, id DESC`,
    params
  );
  return res.rows.map(toRow);
}

async function listByFiltersPaged(client, filters = {}, pagination = {}) {
  const conditions = [];
  const params = [];
  let i = 1;

  if (filters.leadId != null) {
    conditions.push(`entity_type = 'lead' AND entity_id = $${i}`);
    params.push(filters.leadId);
    i++;
  }
  if (filters.assignedToUserId != null) {
    conditions.push(`assigned_to_user_id = $${i}`);
    params.push(filters.assignedToUserId);
    i++;
  }
  if (filters.assignedByUserId != null) {
    conditions.push(`assigned_by_user_id = $${i}`);
    params.push(filters.assignedByUserId);
    i++;
  }
  if (filters.userIdOr != null) {
    conditions.push(`(assigned_to_user_id = $${i} OR assigned_by_user_id = $${i})`);
    params.push(filters.userIdOr);
    i++;
  }
  if (filters.status) {
    conditions.push(`status = $${i}`);
    params.push(filters.status);
    i++;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { page = 1, limit = 20 } = pagination;
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const offset = (Number(page) > 0 ? Number(page) - 1 : 0) * safeLimit;

  // Counts per status and total
  const countRes = await client.query(
    `SELECT status, COUNT(*)::int AS count
     FROM ${TABLE}
     ${where}
     GROUP BY status`,
    params
  );
  const countsByStatus = { TODO: 0, IN_PROGRESS: 0, COMPLETED: 0, CANCELLED: 0 };
  let total = 0;
  for (const row of countRes.rows) {
    const s = row.status;
    const c = row.count || 0;
    total += c;
    if (Object.prototype.hasOwnProperty.call(countsByStatus, s)) {
      countsByStatus[s] = c;
    }
  }

  // Page rows
  const pagedRes = await client.query(
    `SELECT * FROM ${TABLE}
     ${where}
     ORDER BY start_at DESC, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, safeLimit, offset]
  );

  return {
    rows: pagedRes.rows.map(toRow),
    countsByStatus,
    total,
  };
}

async function searchTasksPaged(client, searchTerm, filters = {}, pagination = {}) {
  const conditions = [];
  const params = [];
  let i = 1;

  if (filters.leadId != null) {
    conditions.push(`entity_type = 'lead' AND entity_id = $${i}`);
    params.push(filters.leadId);
    i++;
  }
  if (
    filters.assignedToUserIds &&
    Array.isArray(filters.assignedToUserIds) &&
    filters.assignedToUserIds.length
  ) {
    conditions.push(`assigned_to_user_id = ANY($${i}::uuid[])`);
    params.push(filters.assignedToUserIds);
    i++;
  }
  if (filters.assignedByUserId != null) {
    conditions.push(`assigned_by_user_id = $${i}`);
    params.push(filters.assignedByUserId);
    i++;
  }
  if (filters.userIdOr != null) {
    conditions.push(`(assigned_to_user_id = $${i} OR assigned_by_user_id = $${i})`);
    params.push(filters.userIdOr);
    i++;
  }
  if (filters.status) {
    conditions.push(`status = $${i}`);
    params.push(filters.status);
    i++;
  }

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  if (term) {
    const pattern = `%${term.replace(/%/g, '\\%')}%`;
    conditions.push(
      `(task_code ILIKE $${i} OR subject ILIKE $${i} OR description ILIKE $${i} OR activity_type::text ILIKE $${i} OR territory ILIKE $${i})`
    );
    params.push(pattern);
    i++;
  }

  if (
    filters.priorityLabels &&
    Array.isArray(filters.priorityLabels) &&
    filters.priorityLabels.length
  ) {
    const upperLabels = filters.priorityLabels.map((p) => String(p).toUpperCase());
    conditions.push(`UPPER(priority) = ANY($${i}::text[])`);
    params.push(upperLabels);
    i++;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { page = 1, limit = 20 } = pagination;
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const offset = (Number(page) > 0 ? Number(page) - 1 : 0) * safeLimit;

  const countRes = await client.query(
    `SELECT status, COUNT(*)::int AS count
     FROM ${TABLE}
     ${where}
     GROUP BY status`,
    params
  );
  const countsByStatus = { TODO: 0, IN_PROGRESS: 0, COMPLETED: 0, CANCELLED: 0 };
  let total = 0;
  for (const row of countRes.rows) {
    const s = row.status;
    const c = row.count || 0;
    total += c;
    if (Object.prototype.hasOwnProperty.call(countsByStatus, s)) {
      countsByStatus[s] = c;
    }
  }

  const pagedRes = await client.query(
    `SELECT * FROM ${TABLE}
     ${where}
     ORDER BY start_at DESC, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, safeLimit, offset]
  );

  return {
    rows: pagedRes.rows.map(toRow),
    countsByStatus,
    total,
  };
}

/**
 * KPI counts for tasks in a date range (based on start_at).
 */
async function getKpiCounts(client, startDate, endDate) {
  const res = await client.query(
    `SELECT
       COUNT(*)::int AS total_tasks,
       COUNT(*) FILTER (WHERE status = 'TODO')::int AS todo_tasks,
       COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress_tasks,
       COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_tasks
     FROM ${TABLE}
     WHERE start_at >= $1 AND start_at <= $2`,
    [startDate, endDate]
  );
  const r = res.rows[0] || {};
  return {
    totalTasks: r.total_tasks || 0,
    todoTasks: r.todo_tasks || 0,
    inProgressTasks: r.in_progress_tasks || 0,
    completedTasks: r.completed_tasks || 0,
  };
}

/**
 * Get the earliest pending follow-up start_at for a lead (CRM-grade logic).
 * Pending = status NOT IN (COMPLETED, CANCELLED). Includes both future and overdue tasks
 * so sales sees the next actionable follow-up; overdue tasks are not hidden.
 * Used to drive enquiries.followup_date. Portal can show "Overdue since X" when followup_date < today.
 * @returns {Promise<Date|null>} start_at of earliest pending task, or null
 */
async function getNextPendingFollowupStartAt(client, leadId) {
  const res = await client.query(
    `SELECT start_at FROM ${TABLE}
     WHERE entity_type = 'lead' AND entity_id = $1
       AND status NOT IN ('COMPLETED', 'CANCELLED')
     ORDER BY start_at ASC
     LIMIT 1`,
    [leadId]
  );
  const row = res.rows[0];
  return row && row.start_at ? row.start_at : null;
}

/**
 * When an order moves to another client: point tasks at the new client.
 * Client-scoped tasks also get entity_id = newClientId; lead-scoped tasks keep entity_id.
 */
async function relinkTasksForOrderToClient(client, orderId, newClientId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET client_id = $2,
         entity_id = CASE WHEN entity_type = 'client' THEN $2::uuid ELSE entity_id END,
         updated_at = CURRENT_TIMESTAMP
     WHERE order_id = $1`,
    [orderId, newClientId]
  );
  return res.rowCount ?? 0;
}

/** Tasks shown on client profile Task & Activity timeline (client-linked or entity client). */
async function listForClientActivityTimeline(client, clientId) {
  const res = await client.query(
    `SELECT t.*, u.first_name AS assignee_first_name, u.last_name AS assignee_last_name
     FROM ${TABLE} t
     LEFT JOIN users u ON u.id = t.assigned_to_user_id
     WHERE t.client_id = $1
        OR (t.entity_type = 'client' AND t.entity_id = $1)
     ORDER BY t.created_at DESC`,
    [clientId]
  );
  return res.rows;
}

/** Auto tasks for a specific order service + workflow stage instance. */
async function listAutoTasksByOrderServiceAndStage(client, orderServiceId, orderServiceStageId) {
  const osid = normalizeId(orderServiceId);
  const stid = normalizeId(orderServiceStageId);
  if (!isValidId(osid) || !isValidId(stid)) return [];
  const res = await client.query(
    `SELECT t.*,
            u.first_name AS assigned_to_first_name,
            u.last_name AS assigned_to_last_name
     FROM ${TABLE} t
     LEFT JOIN users u ON u.id = t.assigned_to_user_id
     WHERE t.order_service_id = $1
       AND t.order_service_stage_id = $2
       AND (
         LOWER(TRIM(COALESCE(t.source::text, ''))) = 'auto'
         OR t.automation_rule_id IS NOT NULL
       )
     ORDER BY t.created_at ASC, t.id ASC`,
    [osid, stid]
  );
  return res.rows;
}

/** Tasks linked to a specific order (order timeline). */
async function listForOrderActivityTimeline(client, orderId) {
  const oid = normalizeId(orderId);
  if (!isValidId(oid)) return [];
  const res = await client.query(
    `SELECT t.*, u.first_name AS assignee_first_name, u.last_name AS assignee_last_name
     FROM ${TABLE} t
     LEFT JOIN users u ON u.id = t.assigned_to_user_id
     WHERE t.order_id = $1
     ORDER BY t.created_at DESC`,
    [oid]
  );
  return res.rows;
}

/**
 * Tasks whose JSONB attachments include at least one soft-deleted item past retention (for cron purge).
 */
async function listTasksWithAttachmentRetentionCandidates(client, olderThanDays = 30, limit = 200) {
  const safeDays = Math.max(1, parseInt(olderThanDays, 10) || 30);
  const safeLimit = Math.min(500, Math.max(1, parseInt(limit, 10) || 200));
  const res = await client.query(
    `SELECT id, attachments
     FROM ${TABLE}
     WHERE attachments IS NOT NULL
       AND jsonb_typeof(attachments) = 'array'
       AND jsonb_array_length(attachments) > 0
       AND EXISTS (
         SELECT 1
         FROM jsonb_array_elements(attachments) elem
         WHERE COALESCE((elem->>'isDeleted')::boolean, (elem->>'is_deleted')::boolean, false) = true
           AND NULLIF(COALESCE(elem->>'deletedAt', elem->>'deleted_at'), '') IS NOT NULL
           AND (COALESCE(elem->>'deletedAt', elem->>'deleted_at'))::timestamptz
             <= NOW() - ($1::int * INTERVAL '1 day')
       )
     ORDER BY updated_at ASC, id ASC
     LIMIT $2`,
    [safeDays, safeLimit]
  );
  return res.rows.map((r) => ({
    id: normalizeId(r.id),
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
  }));
}

module.exports = {
  toRow,
  create,
  findById,
  updateStatus,
  updateById,
  listTasksWithAttachmentRetentionCandidates,
  listByFilters,
  listByFiltersPaged,
  searchTasksPaged,
  getKpiCounts,
  getNextPendingFollowupStartAt,
  relinkTasksForOrderToClient,
  listForClientActivityTimeline,
  listForOrderActivityTimeline,
  listAutoTasksByOrderServiceAndStage,
};
