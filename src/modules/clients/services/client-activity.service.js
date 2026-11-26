const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../../shared/utils/id.util.js');
/**
 * Client Task & Activity timeline (table: task_activities_client + live tasks).
 */
const { pool } = require('../../../config/database');
const taskActivitiesClientRepo = require('../../../database/repositories/task-activities-client.repository');
const taskRepo = require('../../../database/repositories/task.repository');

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

/**
 * @param {number} clientId
 * @param {object} opts
 * @param {import('pg').PoolClient|null} [dbClient]
 */
async function logClientActivity(clientId, opts, dbClient = null) {
  const cid = normalizeId(clientId);
  if (!cid || Number.isNaN(cid)) return null;
  const data = {
    clientId: cid,
    activityType: opts.activityType ?? 'system',
    title: opts.title ?? 'Activity',
    description: opts.description ?? null,
    performedBy: opts.performedBy ?? null,
    performedByDisplay: opts.performedByDisplay ?? null,
    isInternal: opts.isInternal === true,
    activityTag: opts.activityTag ?? null,
    activityStatus: opts.activityStatus ?? null,
    oldValue: opts.oldValue ?? null,
    newValue: opts.newValue ?? null,
    callDurationMinutes: opts.callDurationMinutes ?? null,
    metadata: opts.metadata && typeof opts.metadata === 'object' ? opts.metadata : {},
    itemKind: opts.itemKind,
    referenceCode: opts.referenceCode,
    dueAt: opts.dueAt ?? null,
    assignedToUserId: opts.assignedToUserId ?? null,
    taskId: opts.taskId ?? null,
  };
  if (dbClient) {
    return taskActivitiesClientRepo.create(dbClient, data);
  }
  const c = await pool.connect();
  try {
    return taskActivitiesClientRepo.create(c, data);
  } finally {
    c.release();
  }
}

function mapTaskDbRowToTimelineItem(row) {
  const t = taskRepo.toRow(row);
  const assigneeName =
    row.assignee_first_name != null || row.assignee_last_name != null
      ? [row.assignee_first_name, row.assignee_last_name].filter(Boolean).join(' ').trim() || null
      : null;
  const rawStatus = t.status;
  const ui = {
    kind: 'task',
    referenceCode: t.taskCode || null,
    dueAt: t.endAt ?? null,
    dueRelative: relativeDueLabel(t.endAt),
    assignedToUserId: t.assignedToUserId ?? null,
    assignedToName: assigneeName,
    sentOn: t.createdAt ?? null,
    createdOn: t.createdAt ?? null,
    isPendingHighlight: rawStatus !== 'COMPLETED' && rawStatus !== 'CANCELLED',
  };
  return {
    id: `task:${t.id}`,
    source: 'task',
    sourceId: t.id,
    clientId: t.clientId,
    activityType: 'task',
    title: t.subject,
    description: t.description,
    timestamp: t.createdAt,
    performedBy: t.assignedByUserId,
    userName: null,
    isInternal: true,
    createdAt: t.createdAt,
    callDurationMinutes: null,
    activityTag: 'Internal',
    activityStatus:
      rawStatus === 'COMPLETED'
        ? 'Completed'
        : rawStatus === 'CANCELLED'
          ? 'Cancelled'
          : 'Pending',
    oldValue: null,
    newValue: null,
    metadata: {
      taskId: t.id,
      taskCode: t.taskCode,
      orderId: t.orderId,
      taskStatus: t.status,
      taskType: t.taskType,
      activityTypeLabel: t.activityType,
      isOverdue: t.isOverdue === true,
    },
    itemKind: 'task',
    referenceCode: t.taskCode,
    dueAt: t.endAt ?? null,
    assignedToUserId: t.assignedToUserId ?? null,
    taskId: t.id,
    ui,
    taskStatus: rawStatus,
  };
}

function mergeAndSortTimeline(activityRows, taskRows) {
  const fromTasks = taskRows.map(mapTaskDbRowToTimelineItem);
  const combined = [...activityRows, ...fromTasks];
  combined.sort((a, b) => {
    const ta = new Date(a.createdAt || a.timestamp || 0).getTime();
    const tb = new Date(b.createdAt || b.timestamp || 0).getTime();
    return tb - ta;
  });
  return combined;
}

function groupActivitiesByDate(activities) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const groups = { Today: [], Yesterday: [], Earlier: [] };
  for (const a of activities) {
    const createdAt = a.createdAt ? new Date(a.createdAt) : null;
    if (!createdAt) {
      groups.Earlier.push(a);
      continue;
    }
    if (createdAt >= startOfToday) groups.Today.push(a);
    else if (createdAt >= startOfYesterday) groups.Yesterday.push(a);
    else groups.Earlier.push(a);
  }
  const dateGroups = [];
  if (groups.Today.length) dateGroups.push({ dateGroup: 'Today', activities: groups.Today });
  if (groups.Yesterday.length) {
    dateGroups.push({ dateGroup: 'Yesterday', activities: groups.Yesterday });
  }
  if (groups.Earlier.length) dateGroups.push({ dateGroup: 'Earlier', activities: groups.Earlier });
  return dateGroups;
}

async function getActivitiesForSection(clientId) {
  const id = normalizeId(clientId);
  if (!id || Number.isNaN(id)) return [];
  const c = await pool.connect();
  try {
    const [activityRows, taskDbRows] = await Promise.all([
      taskActivitiesClientRepo.listByClientId(c, id, { excludeActivityTypes: ['task'] }),
      taskRepo.listForClientActivityTimeline(c, id),
    ]);
    const merged = mergeAndSortTimeline(activityRows, taskDbRows);
    return groupActivitiesByDate(merged);
  } finally {
    c.release();
  }
}

module.exports = {
  logClientActivity,
  getActivitiesForSection,
  groupActivitiesByDate,
  mergeAndSortTimeline,
  mapTaskDbRowToTimelineItem,
};
