const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const taskRepo = require('../../database/repositories/task.repository');
const taskChecklistRepo = require('../../database/repositories/task-checklist.repository');
const taskReminderEventRepo = require('../../database/repositories/task-reminder-event.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const departmentRepo = require('../../database/repositories/department.repository');
const enquiryServiceMappingRepo = require('../../database/repositories/enquiry-service-mapping.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const orderService = require('../orders/order.service');
const userRepo = require('../../database/repositories/user.repository');
const dropdownRepo = require('../../database/repositories/dropdown.repository');
const leadActivityService = require('../leads/services/lead-activity.service');
const clientActivityService = require('../clients/services/client-activity.service');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const constants = require('../../shared/constants');
const { generateTaskCode } = require('./task-code.generator');
const {
  persistTaskAttachments,
  withAttachmentUrls,
  resolveTaskAttachmentsForUpdate,
  softDeleteAttachmentFromList,
} = require('./task-attachment.service');
const logger = require('../../infrastructure/logger/logger');

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TASK_TYPE_ID = process.env.DEFAULT_TASK_TYPE_ID || null;

let cachedDefaultTaskTypeId = null;

/** Resolve default "Follow-up" task type option id (env or DB lookup). */
async function resolveDefaultTaskTypeId(dbClient) {
  if (DEFAULT_TASK_TYPE_ID && isValidId(DEFAULT_TASK_TYPE_ID)) return DEFAULT_TASK_TYPE_ID;
  if (cachedDefaultTaskTypeId) return cachedDefaultTaskTypeId;
  const res = await dbClient.query(
    `SELECT o.id
     FROM dropdown_options o
     INNER JOIN dropdown_categories c ON c.id = o.category_id
     WHERE c.key = 'task_type' AND o.is_active = true
       AND (LOWER(o.label) LIKE '%follow-up%' OR LOWER(o.label) LIKE '%follow up%')
     ORDER BY o.sort_order ASC NULLS LAST, o.id ASC
     LIMIT 1`
  );
  cachedDefaultTaskTypeId = res.rows[0]?.id ?? null;
  return cachedDefaultTaskTypeId;
}

/** Static order-form submit review task (temporary until dynamic automation is stable). */
const ORDER_FORM_SUBMIT_REVIEW_SUBJECT_PREFIX = 'Review submitted order form - ';
const ORDER_FORM_SUBMIT_REVIEW_DESCRIPTION =
  'Review the submitted order form details and proceed with AML submission and next process steps.';
const STATIC_ORDER_FORM_TASK_TYPE_ID = process.env.ORDER_FORM_SUBMIT_TASK_TYPE_ID || null;
const STATIC_ORDER_FORM_ACTIVITY_TYPE_ID = process.env.ORDER_FORM_SUBMIT_ACTIVITY_TYPE_ID || null;
const ORDER_FORM_REVIEW_ADVISORY_LOCK_SPACE = 918273001;

const TASK_STATUS = {
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

function normalizeStatus(input) {
  if (!input || typeof input !== 'string') return TASK_STATUS.TODO;
  const trimmed = input
    .trim()
    .toUpperCase()
    .replace(/[\s'-]+/g, '_');
  if (Object.values(TASK_STATUS).includes(trimmed)) return trimmed;
  return TASK_STATUS.TODO;
}

function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + 'T00:00:00.000Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = parseInt(ddmmyy[1], 10);
    const month = parseInt(ddmmyy[2], 10) - 1;
    const year = parseInt(ddmmyy[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function resolveTaskKpiDateRange(period, startDateParam, endDateParam) {
  const now = new Date();
  let startDate;
  let endDate;

  if (period === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (period === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (period === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      return {
        error: 'start_date and end_date are required for custom_date (YYYY-MM-DD or DD/MM/YYYY)',
      };
    }
    if (startDate > endDate) return { error: 'start_date must be before or equal to end_date' };
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return { error: 'period must be this_month, this_year, or custom_date' };
  }

  return { startDate, endDate };
}

/**
 * Sync enquiries.followup_date for a lead from the next pending follow-up task.
 * Logic: pending = status NOT IN (COMPLETED, CANCELLED), start_at >= NOW(); take earliest; set enquiry.followup_date to that date or null.
 * Call within an existing transaction (client).
 */
async function syncEnquiryFollowupDateForLead(client, leadId) {
  const lead = await leadRepo.findById(client, leadId);
  if (!lead || lead.enquiryId == null) return;
  const nextStartAt = await taskRepo.getNextPendingFollowupStartAt(client, leadId);
  const dateVal = nextStartAt
    ? nextStartAt instanceof Date
      ? nextStartAt.toISOString().slice(0, 10)
      : String(nextStartAt).slice(0, 10)
    : null;
  await enquiryRepo.updateFollowupDate(client, lead.enquiryId, dateVal);
}

function parseDateTime(value) {
  if (!value) return null;
  // Date-only (YYYY-MM-DD) → treat as start of that day in UTC so validation is consistent
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Build reminder email body with task details. Used when creating task_reminder_events.
 */
function buildTaskReminderBody(subject, description, followupType, startAt, endAt, priority, territory, lead) {
  const lines = [
    `Task: ${subject}`,
    '',
    description ? `Notes: ${description}` : null,
    followupType ? `Type: ${followupType}` : null,
    `Scheduled start: ${startAt instanceof Date ? startAt.toISOString() : startAt}`,
    endAt ? `Scheduled end: ${endAt instanceof Date ? endAt.toISOString() : endAt}` : null,
    priority ? `Priority: ${priority}` : null,
    territory ? `Territory: ${territory}` : null,
  ];
  if (lead) {
    const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim() || 'N/A';
    const company = lead.companyName || 'N/A';
    lines.push('', 'Lead:', `  ${leadName} - ${company}`, lead.email ? `  ${lead.email}` : null);
  }
  return lines.filter(Boolean).join('\n');
}

function computeReminderSchedule(now, endAt, reminderEnabled, remindBeforeMinutes, assignedToUserId) {
  let enabled = Boolean(reminderEnabled);
  if (!assignedToUserId) enabled = false;
  if (!enabled) return { reminderEnabled: false, reminderScheduledAt: null, remindBeforeMinutes: null };

  let scheduledAt = null;
  const mins = remindBeforeMinutes != null && !Number.isNaN(Number(remindBeforeMinutes)) ? Number(remindBeforeMinutes) : null;

  if (mins && mins > 0) {
    const ms = mins * 60 * 1000;
    const candidate = new Date(endAt.getTime() - ms);
    if (candidate > now) scheduledAt = candidate;
    else enabled = false;
  } else {
    const endDateStr = endAt.toISOString().slice(0, 10);
    const endReminderTime = new Date(`${endDateStr}T09:00:00.000Z`);
    if (now < endReminderTime) scheduledAt = endReminderTime;
    else enabled = false;
  }

  return {
    reminderEnabled: enabled,
    reminderScheduledAt: enabled ? scheduledAt : null,
    remindBeforeMinutes: enabled ? mins : null,
  };
}

async function enrichTasksWithCodes(client, tasks) {
  if (!tasks || !tasks.length) return tasks;

  const leadIds = [];
  const clientIds = [];
  const orderIds = [];
  const deptIds = [];

  for (const t of tasks) {
    if (t.entityType === 'lead' && t.leadId) leadIds.push(normalizeId(t.leadId));
    if (t.clientId) clientIds.push(normalizeId(t.clientId));
    if (t.orderId) orderIds.push(normalizeId(t.orderId));
    if (t.departmentId) deptIds.push(normalizeId(t.departmentId));
  }

  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  const uLeadIds = uniq(leadIds);
  const uClientIds = uniq(clientIds);
  const uOrderIds = uniq(orderIds);
  const uDeptIds = uniq(deptIds);

  const leads = uLeadIds.length ? await leadRepo.findByIds(client, uLeadIds) : [];
  const leadById = new Map(leads.map((l) => [idKey(l.id), l]).filter(([k]) => k));

  const enquiryIds = leads.map((l) => normalizeId(l.enquiryId)).filter((n) => n && isValidId(n));
  const selectionsByEnquiry = enquiryIds.length
    ? await enquiryServiceMappingRepo.listSelectionsForEnquiries(client, enquiryIds)
    : {};

  const clients = uClientIds.length ? await clientRepo.findByIds(client, uClientIds) : [];
  const clientById = new Map(clients.map((c) => [idKey(c.id), c]).filter(([k]) => k));

  const orderCodeById = uOrderIds.length ? await orderRepo.findOrderCodesByIds(client, uOrderIds) : new Map();

  for (const oid of uOrderIds) {
    const key = normalizeId(oid);
    if (!key || orderCodeById.get(key)) continue;
    const row = await orderRepo.findById(client, key);
    if (row?.orderCode && String(row.orderCode).trim()) {
      orderCodeById.set(key, String(row.orderCode).trim());
    }
  }

  const depts = uDeptIds.length ? await departmentRepo.findByIds(client, uDeptIds) : [];
  const deptById = new Map(depts.map((d) => [idKey(d.id), d]).filter(([k]) => k));

  return tasks.map((t) => {
    let leadCode = null;
    let subServices = [];
    if (t.entityType === 'lead' && t.leadId) {
      const lead = leadById.get(idKey(t.leadId));
      leadCode = lead?.leadCode ?? null;
      const sel = lead?.enquiryId
        ? enquiryServiceMappingRepo.getSelectionsForEnquiry(selectionsByEnquiry, lead.enquiryId)
        : null;
      subServices = sel?.subServices ?? [];
    }

    const c = t.clientId ? clientById.get(idKey(t.clientId)) : null;
    const clientCode = c?.clientCode ?? null;
    const orderCode = t.orderId ? orderCodeById.get(normalizeId(t.orderId)) ?? null : null;
    const dept = t.departmentId ? deptById.get(idKey(t.departmentId)) : null;
    const departmentName = dept?.name ?? null;

    return {
      ...t,
      leadCode,
      subServices,
      clientCode,
      orderCode,
      departmentName,
    };
  });
}

function buildChecklistSummary(items) {
  const total = Array.isArray(items) ? items.length : 0;
  const completed = Array.isArray(items) ? items.filter((x) => x && x.isCompleted === true).length : 0;
  return {
    total,
    completed,
    pending: Math.max(total - completed, 0),
  };
}

function attachChecklistFields(task, checklistItems) {
  const summary = buildChecklistSummary(checklistItems);
  const cleaned = task && typeof task === 'object' ? { ...task } : {};
  delete cleaned.checklist;
  delete cleaned.checklist_items;
  delete cleaned.checklist_summary;
  delete cleaned.checklist_done_count;
  delete cleaned.checklist_pending_count;
  return {
    ...cleaned,
    checklistItems,
    checklistSummary: summary,
    checklistDoneCount: summary.completed,
    checklistPendingCount: summary.pending,
  };
}

async function enrichTasksWithChecklist(client, tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) return tasks;
  const taskIds = tasks.map((t) => t?.id).filter((x) => x != null);
  const checklistByTaskId = await taskChecklistRepo.listByTaskIds(client, taskIds);
  return tasks.map((task) => {
    const key = task?.id != null ? normalizeId(task.id) : null;
    const checklistItems = key && checklistByTaskId.has(key) ? checklistByTaskId.get(key) : [];
    return attachChecklistFields(task, checklistItems);
  });
}

function normalizeAttachments(input) {
  if (input == null) return [];
  const arr = Array.isArray(input) ? input : [input];
  const out = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const name = (raw.name ?? raw.filename ?? raw.fileName ?? '').toString().trim();
    const contentType = (raw.contentType ?? raw.content_type ?? '').toString().trim() || null;
    const contentBase64 =
      (raw.contentBytes ?? raw.content_base64 ?? raw.contentBase64 ?? raw.base64 ?? null) != null
        ? String(raw.contentBytes ?? raw.content_base64 ?? raw.contentBase64 ?? raw.base64).trim()
        : null;
    const url = raw.url != null && String(raw.url).trim() !== '' ? String(raw.url).trim() : null;
    const key = raw.key != null && String(raw.key).trim() !== '' ? String(raw.key).trim() : null;
    const idRaw = raw.id ?? raw.attachmentId ?? raw.attachment_id ?? null;
    const id = idRaw != null && String(idRaw).trim() !== '' ? String(idRaw).trim() : null;
    if (!name && !contentBase64 && !url) continue;
    out.push({
      id,
      name: name || null,
      contentType,
      contentBase64,
      url,
      key,
      sizeBytes: raw.sizeBytes ?? raw.size_bytes ?? null,
    });
  }
  const MAX_ATTACHMENTS = 20;
  return out.slice(0, MAX_ATTACHMENTS);
}

function resolveAttachmentsUpdateMode(data) {
  const raw =
    data.attachments_mode ?? data.attachmentsMode ?? data.attachment_mode ?? data.attachmentMode;
  if (raw != null && String(raw).trim().toLowerCase() === 'replace') return 'replace';
  if (data.replace_attachments === true || data.replaceAttachments === true) return 'replace';
  return 'append';
}

function normalizeChecklistItemsInput(input) {
  if (input == null) return [];
  const arr = Array.isArray(input) ? input : [input];
  const out = [];
  for (const raw of arr) {
    if (raw == null) continue;
    const title =
      typeof raw === 'string'
        ? raw.trim()
        : String(raw.title ?? raw.label ?? raw.text ?? '').trim();
    if (!title) continue;
    out.push(title);
  }
  return out;
}

async function createTask(data, currentUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const leadId = parseOptionalId(data.lead_id ?? data.leadId);
    if (!leadId || !isValidId(leadId)) {
      const err = new Error('lead_id is required and must be a valid id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const leadWithEnquiry = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);

    const assignedToUserId = data.assigned_to_user_id ?? data.assignedToUserId ?? null;
    const subject = (data.subject || '').trim();
    if (!subject) {
      const err = new Error('subject is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const startAt = parseDateTime(data.start_at ?? data.startAt);
    const now = new Date();
    // Allow when start_at date (UTC) is today or in the future (date-only inputs like "2026-03-14" are valid)
    const todayStr = now.toISOString().slice(0, 10);
    const startAtDateStr = startAt.toISOString().slice(0, 10);
    if (startAtDateStr < todayStr) {
      const err = new Error('start_at must be today or a future date');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const endAt = parseDateTime(data.end_at ?? data.endAt);
    if (!endAt) {
      const err = new Error('end_at is required and must be a valid date-time');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const hasTaskTypeId = data.task_type_id !== undefined || data.taskTypeId !== undefined;
    const taskTypeId = hasTaskTypeId
      ? parseOptionalId(data.task_type_id ?? data.taskTypeId)
      : await resolveDefaultTaskTypeId(client);
    const activityTypeId = parseOptionalId(data.activity_type_id ?? data.activityTypeId);
    if (!taskTypeId || !isValidId(taskTypeId)) {
      const err = new Error('task_type_id is required and must be a valid id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!activityTypeId || !isValidId(activityTypeId)) {
      const err = new Error('activity_type_id is required and must be a valid id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const taskTypeOpt = await dropdownRepo.findOptionByIdAndKey(client, taskTypeId, 'task_type');
    const activityTypeOpt = await dropdownRepo.findOptionByIdAndKey(
      client,
      activityTypeId,
      'activity_type'
    );
    if (!taskTypeOpt) {
      const err = new Error('Invalid task_type_id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!activityTypeOpt) {
      const err = new Error('Invalid activity_type_id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const taskType = taskTypeOpt.label;
    const activityType = activityTypeOpt.label;
    const description = (data.description ?? data.notes ?? '').trim() || null;
    const departmentId = data.department_id ?? data.departmentId ?? null;
    const priority = (data.priority || '').trim() || null;
    const territory = (data.territory || '').trim() || null;
    let reminderEnabled = Boolean(data.reminder ?? data.reminder_enabled ?? data.reminderEnabled);
    const remindBeforeMinutesRaw =
      data.remind_before_minutes ?? data.remindBeforeMinutes ?? data.remind_before ?? null;
    const remindBeforeMinutes =
      remindBeforeMinutesRaw != null && !Number.isNaN(Number(remindBeforeMinutesRaw))
        ? Number(remindBeforeMinutesRaw)
        : null;

    const notifyMe = Boolean(data.notify_me ?? data.notifyMe ?? false);
    const checklistTitles = normalizeChecklistItemsInput(
      data.checklist_items ?? data.checklistItems ?? data.checklist
    );

    const taskCode = await generateTaskCode(client);

    let reminderScheduledAt = null;
    if (!assignedToUserId) {
      reminderEnabled = false;
    }
    if (reminderEnabled && remindBeforeMinutes && remindBeforeMinutes > 0 && assignedToUserId) {
      // New flow: reminder at (endAt - remindBeforeMinutes)
      const ms = remindBeforeMinutes * 60 * 1000;
      const candidate = new Date(endAt.getTime() - ms);
      if (candidate > now) {
        reminderScheduledAt = candidate;
      } else {
        reminderEnabled = false;
      }
    } else if (reminderEnabled && !remindBeforeMinutes && assignedToUserId) {
      // New flow: reminder at 9 AM UTC on end_at date. Schedule if now < endReminderTime
      // (handles tasks created days earlier, e.g. created Mar 5, end Mar 7 → reminder at Mar 7 09:00 UTC)
      const endDateStr = endAt.toISOString().slice(0, 10); // YYYY-MM-DD UTC
      const endReminderTime = new Date(`${endDateStr}T09:00:00.000Z`);
      if (now < endReminderTime) {
        reminderScheduledAt = endReminderTime;
      } else {
        reminderEnabled = false;
      }
    }

    const persistedAttachments = await persistTaskAttachments(normalizeAttachments(data.attachments));

    const task = await taskRepo.create(client, {
      taskCode,
      leadId,
      entityType: 'lead',
      entityId: leadId,
      taskType,
      activityType,
      subject,
      description,
      startAt,
      endAt,
      departmentId,
      assignedToUserId,
      assignedByUserId: currentUserId ?? null,
      priority,
      territory,
      status: TASK_STATUS.TODO,
      reminderEnabled,
      remindBeforeMinutes: reminderEnabled ? remindBeforeMinutes : null,
      reminderScheduledAt,
      notifyMe,
      attachments: persistedAttachments,
    });

    for (const title of checklistTitles) {
      await taskChecklistRepo.create(client, {
        taskId: task.id,
        title,
      });
    }

    if (reminderEnabled && reminderScheduledAt && assignedToUserId) {
      const subjectLine = `Task Reminder: ${subject}`;
      const body = buildTaskReminderBody(
        subject,
        description,
        activityType,
        startAt,
        endAt,
        priority,
        territory,
        leadWithEnquiry
      );
      await taskReminderEventRepo.create(client, {
        taskId: task.id,
        userId: assignedToUserId,
        subject: subjectLine,
        body,
        scheduledAt: reminderScheduledAt,
        status: 'PENDING',
      });
    }

    let taskAssignedNotification = null;
    if (assignedToUserId) {
      taskAssignedNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: currentUserId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'task',
        entityId: task.id,
        title: 'Task assigned',
        message: `Task "${subject}" assigned to you.`,
        metadata: { leadId, taskCode: task.taskCode },
        uniqueKey: `assignment_task_${task.id}_user_${assignedToUserId}`,
      });
    }

    await syncEnquiryFollowupDateForLead(client, leadId);

    await client.query('COMMIT');
    if (assignedToUserId) {
      if (taskAssignedNotification) {
        notificationSocket.emitNewNotification(assignedToUserId, {
          id: taskAssignedNotification.id,
          title: taskAssignedNotification.title,
          message: taskAssignedNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
    }
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'task',
        title: 'Task created',
        description: subject,
        performedBy: currentUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'PENDING',
      },
      client
    );
    const linkedClientId = leadWithEnquiry?.clientId ?? null;
    if (linkedClientId) {
      await clientActivityService.logClientActivity(
        linkedClientId,
        {
          activityType: 'task',
          title: 'Task created',
          description: subject,
          performedBy: currentUserId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: 'PENDING',
          metadata: {
            taskId: task.id,
            taskCode: task.taskCode,
            leadId,
          },
        },
        client
      );
    }
    const taskWithChecklist = (await enrichTasksWithChecklist(client, [task]))[0];
    return withAttachmentUrls(taskWithChecklist);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('createTask failed', { error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Create a "global" task not strictly linked to a lead_id.
 * Supports:
 * - entity_type = 'lead'  → entity_id maps from lead_id
 * - entity_type = 'client' → entity_id maps from client_id (and optional order_id)
 *
 * Expected payload (snake_case supported; camelCase supported):
 * - lead_id/leadId (when entity_type='lead')
 * - client_id/clientId (when entity_type='client')
 * - order_id/orderId (optional when entity_type='client')
 * - followup_type/followupType (used as activity_type)
 * - task_type/taskType (optional, default 'Follow-up')
 * - subject, start_at, end_at, department_id, assigned_to_user_id, assigned_by_user_id,
 *   priority, territory, reminder_enabled/reminderEnabled, remind_before_minutes/remindBeforeMinutes,
 *   notify_me/notifyMe, attachments, is_overdue
 */
async function createGlobalTask(data, currentUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const assignedToUserId = data.assigned_to_user_id ?? data.assignedToUserId ?? null;

    const entityType =
      data.entity_type ?? data.entityType ?? (data.lead_id ?? data.leadId != null ? 'lead' : data.client_id ?? data.clientId != null ? 'client' : null);

    if (!entityType) {
      const err = new Error('entity_type (lead/client) is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const leadId = entityType === 'lead' ? parseOptionalId(data.lead_id ?? data.leadId) : null;
    // client_id is optional when entity_type is lead.
    const clientIdRaw = data.client_id ?? data.clientId ?? null;
    const clientId = clientIdRaw != null ? normalizeId(clientIdRaw) : null;
    const orderId = data.order_id ?? data.orderId ?? null;

    if (entityType === 'lead') {
      if (!leadId || !isValidId(leadId)) {
        const err = new Error('lead_id is required and must be a valid id when entity_type is lead');
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      const lead = await leadRepo.findById(client, leadId);
      if (!lead) {
        const err = new Error('Lead not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }
    } else if (entityType === 'client') {
      if (!clientId || !isValidId(clientId)) {
        const err = new Error('client_id is required and must be a valid id when entity_type is client');
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      const clientRow = await clientRepo.findById(client, clientId);
      if (!clientRow) {
        const err = new Error('Client not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }
    }

    const subject = (data.subject || '').trim();
    if (!subject) {
      const err = new Error('subject is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const now = new Date();
    // Global task create: FE sends only due date (end_at). start_at is saved as created-at timestamp.
    const startAt = now;

    const endAt = parseDateTime(data.end_at ?? data.endAt ?? data.due_date ?? data.dueDate);
    if (!endAt) {
      const err = new Error('end_at is required and must be a valid date-time');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const description = (data.description ?? data.notes ?? '').trim() || null;
    const departmentId = data.department_id ?? data.departmentId ?? null;
    const priority = (data.priority || '').trim() || null;
    const territory = (data.territory || '').trim() || null;

    const taskTypeId = parseOptionalId(data.task_type_id ?? data.taskTypeId);
    const activityTypeId = parseOptionalId(data.activity_type_id ?? data.activityTypeId);
    if (!taskTypeId || !isValidId(taskTypeId)) {
      const err = new Error('task_type_id is required and must be a valid id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!activityTypeId || !isValidId(activityTypeId)) {
      const err = new Error('activity_type_id is required and must be a valid id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const taskTypeOpt = await dropdownRepo.findOptionByIdAndKey(client, taskTypeId, 'task_type');
    const activityTypeOpt = await dropdownRepo.findOptionByIdAndKey(
      client,
      activityTypeId,
      'activity_type'
    );
    if (!taskTypeOpt) {
      const err = new Error('Invalid task_type_id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!activityTypeOpt) {
      const err = new Error('Invalid activity_type_id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const taskType = taskTypeOpt.label;
    const activityType = activityTypeOpt.label;

    let reminderEnabled = Boolean(data.reminder ?? data.reminder_enabled ?? data.reminderEnabled);
    const remindBeforeMinutesRaw =
      data.remind_before_minutes ?? data.remindBeforeMinutes ?? data.remind_before ?? null;
    const remindBeforeMinutes =
      remindBeforeMinutesRaw != null && !Number.isNaN(Number(remindBeforeMinutesRaw))
        ? Number(remindBeforeMinutesRaw)
        : null;

    const notifyMe = Boolean(data.notify_me ?? data.notifyMe ?? false);
    const checklistTitles = normalizeChecklistItemsInput(
      data.checklist_items ?? data.checklistItems ?? data.checklist
    );

    const taskCode = await generateTaskCode(client);

    const sched = computeReminderSchedule(now, endAt, reminderEnabled, remindBeforeMinutes, assignedToUserId);
    reminderEnabled = sched.reminderEnabled;
    const reminderScheduledAt = sched.reminderScheduledAt;

    const leadWithEnquiry =
      entityType === 'lead' && leadId
        ? await leadRepo.findByIdWithEnquiryAndClient(client, leadId)
        : null;

    const persistedAttachments = await persistTaskAttachments(normalizeAttachments(data.attachments));

    const { resolveOrderServiceIdForOrder, parsePositiveInt } = require('./task-order-service-link');
    const rawOsId = data.order_service_id ?? data.orderServiceId;
    let orderServiceId = parsePositiveInt(rawOsId);
    const orderIdNum = parsePositiveInt(orderId);
    if (!Number.isFinite(orderServiceId) && Number.isFinite(orderIdNum)) {
      orderServiceId = await resolveOrderServiceIdForOrder(client, orderIdNum, null);
    }
    const rawStageId = data.order_service_stage_id ?? data.orderServiceStageId;
    let orderServiceStageId = parsePositiveInt(rawStageId);
    if (!Number.isFinite(orderServiceStageId) && Number.isFinite(orderServiceId)) {
      const activeStage = await orderServiceStageRepo.findActiveByOrderServiceId(
        client,
        orderServiceId
      );
      orderServiceStageId = activeStage?.id != null ? Number(activeStage.id) : null;
    }

    const task = await taskRepo.create(client, {
      taskCode,
      leadId,
      clientId,
      orderId,
      orderServiceId,
      orderServiceStageId,
      taskType,
      activityType,
      entityType,
      entityId: entityType === 'lead' ? leadId : clientId,
      subject,
      description,
      startAt,
      endAt,
      departmentId,
      assignedToUserId,
      assignedByUserId: currentUserId ?? null,
      priority,
      territory,
      status: TASK_STATUS.TODO,
      reminderEnabled,
      remindBeforeMinutes: sched.remindBeforeMinutes,
      reminderScheduledAt,
      notifyMe,
      attachments: persistedAttachments,
    });

    for (const title of checklistTitles) {
      await taskChecklistRepo.create(client, {
        taskId: task.id,
        title,
      });
    }

    if (reminderEnabled && reminderScheduledAt && assignedToUserId) {
      const subjectLine = `Task Reminder: ${subject}`;
      const body = buildTaskReminderBody(
        subject,
        description,
        activityType,
        startAt,
        endAt,
        priority,
        territory,
        leadWithEnquiry
      );
      await taskReminderEventRepo.create(client, {
        taskId: task.id,
        userId: assignedToUserId,
        subject: subjectLine,
        body,
        scheduledAt: reminderScheduledAt,
        status: 'PENDING',
      });
    }

    let taskAssignedNotification = null;
    if (assignedToUserId) {
      taskAssignedNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: currentUserId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'task',
        entityId: task.id,
        title: 'Task assigned',
        message: `Task "${subject}" assigned to you.`,
        metadata: {
          leadId: task.leadId,
          clientId: entityType === 'client' ? clientId : null,
          taskCode: task.taskCode,
        },
        uniqueKey: `assignment_task_${task.id}_user_${assignedToUserId}`,
      });
    }

    await client.query('COMMIT');

    if (assignedToUserId) {
      if (taskAssignedNotification) {
        notificationSocket.emitNewNotification(assignedToUserId, {
          id: taskAssignedNotification.id,
          title: taskAssignedNotification.title,
          message: taskAssignedNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
    }

    if (entityType === 'lead' && leadId) {
      await syncEnquiryFollowupDateForLead(client, leadId);
      await leadActivityService.logLeadActivity(
        leadId,
        {
          activityType: 'task',
          title: 'Task created',
          description: subject,
          performedBy: currentUserId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: 'PENDING',
        },
        client
      );
      if (leadWithEnquiry?.clientId) {
        await clientActivityService.logClientActivity(
          leadWithEnquiry.clientId,
          {
            activityType: 'task',
            title: 'Task created',
            description: subject,
            performedBy: currentUserId ?? null,
            activityTag: 'INTERNAL',
            activityStatus: 'PENDING',
            metadata: {
              taskId: task.id,
              taskCode: task.taskCode,
              leadId,
              orderId: orderId != null ? normalizeId(orderId) : null,
            },
          },
          client
        );
      }
    } else if (entityType === 'client' && clientId) {
      await clientActivityService.logClientActivity(
        clientId,
        {
          activityType: 'task',
          title: 'Task created',
          description: subject,
          performedBy: currentUserId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: 'PENDING',
          metadata: {
            taskId: task.id,
            taskCode: task.taskCode,
            orderId: orderId != null ? normalizeId(orderId) : null,
            taskType,
            activityType,
          },
        },
        client
      );
    }

    const taskWithChecklist = (await enrichTasksWithChecklist(client, [task]))[0];
    return withAttachmentUrls(taskWithChecklist);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('createGlobalTask failed', { error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

function userDisplayName(user) {
  if (!user) return null;
  const parts = [user.first_name, user.last_name].filter(Boolean);
  return parts.length ? parts.join(' ').trim() : null;
}

/** Stored department → order service team → assignee user department (read-time fallback for legacy auto tasks). */
async function resolveTaskDepartmentFields(client, task, users = []) {
  const storedDeptId = task?.departmentId != null ? idKey(task.departmentId) : null;
  if (storedDeptId) {
    const depts = await departmentRepo.findByIds(client, [storedDeptId]);
    return {
      departmentId: storedDeptId,
      departmentName: depts[0]?.name ?? null,
    };
  }

  if (task?.orderServiceId && isValidId(task.orderServiceId)) {
    const svc = await orderServiceRepo.findById(client, task.orderServiceId);
    const teamId = svc?.teamId != null ? idKey(svc.teamId) : null;
    if (teamId) {
      const depts = await departmentRepo.findByIds(client, [teamId]);
      if (depts[0]) {
        return { departmentId: teamId, departmentName: depts[0].name ?? null };
      }
    }
  }

  const assignee = (users || []).find((u) => sameId(u.id, task?.assignedToUserId));
  const userDeptId = assignee?.departmentId != null ? idKey(assignee.departmentId) : null;
  if (userDeptId) {
    const depts = await departmentRepo.findByIds(client, [userDeptId]);
    if (depts[0]) {
      return { departmentId: userDeptId, departmentName: depts[0].name ?? null };
    }
  }

  return { departmentId: task?.departmentId ?? null, departmentName: null };
}

async function listTasks(filters, currentUserId, pagination = {}) {
  const client = await pool.connect();
  try {
    const f = {};
    if (filters.lead_id != null) f.leadId = Number(filters.lead_id);
    if (filters.assigned_to != null) f.assignedToUserId = Number(filters.assigned_to);
    if (filters.assigned_by != null) f.assignedByUserId = Number(filters.assigned_by);
    if (filters.status) f.status = normalizeStatus(filters.status);
    const { rows, countsByStatus, total } = await taskRepo.listByFiltersPaged(client, f, pagination);

    const userIds = new Set();
    rows.forEach((t) => {
      if (t.assignedToUserId != null) userIds.add(t.assignedToUserId);
      if (t.assignedByUserId != null) userIds.add(t.assignedByUserId);
    });
    const userIdList = Array.from(userIds);
    const users = userIdList.length ? await userRepo.findByIds(userIdList) : [];
    const nameByUserId = new Map(users.map((u) => [u.id, userDisplayName(u)]));

    let tasks = rows.map((t) => ({
      ...t,
      assignedToName: nameByUserId.get(t.assignedToUserId) ?? null,
      assignedByName: nameByUserId.get(t.assignedByUserId) ?? null,
    }));

    tasks = await enrichTasksWithCodes(client, tasks);
    tasks = await enrichTasksWithChecklist(client, tasks);
    tasks = tasks.map(withAttachmentUrls);

    const page = Number(pagination.page) > 0 ? Number(pagination.page) : 1;
    const limit =
      Number(pagination.limit) && Number(pagination.limit) > 0
        ? Math.min(Number(pagination.limit), 100)
        : 20;
    const totalPages = Math.max(Math.ceil(total / limit), 1);

    return {
      tasks,
      summary: {
        TODO: countsByStatus.TODO || 0,
        IN_PROGRESS: countsByStatus.IN_PROGRESS || 0,
        COMPLETED: countsByStatus.COMPLETED || 0,
        CANCELLED: countsByStatus.CANCELLED || 0,
        total,
      },
      meta: {
        total,
        page,
        limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

function normalizeIdArray(value) {
  if (!value) return [];
  const arr =
    Array.isArray(value) ? value : String(value).split(',').map((v) => v.trim()).filter(Boolean);
  const ids = [];
  const seen = new Set();
  for (const v of arr) {
    const num = typeof v === 'number' ? v : parseInt(v, 10);
    if (!Number.isNaN(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      ids.push(num);
    }
  }
  return ids;
}

function normalizeLabelArray(value) {
  if (!value) return [];
  const arr =
    Array.isArray(value) ? value : String(value).split(',').map((v) => v.trim()).filter(Boolean);
  const labels = [];
  const seen = new Set();
  for (const v of arr) {
    const key = v.toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      labels.push(v);
    }
  }
  return labels;
}

async function searchTasks(searchTerm, filters, currentUserId, pagination = {}) {
  const client = await pool.connect();
  try {
    const f = {};
    if (filters.lead_id != null) f.leadId = Number(filters.lead_id);
    const assignedIds = normalizeIdArray(filters.assigned_to);
    if (assignedIds.length) {
      f.assignedToUserIds = assignedIds;
    }
    if (filters.assigned_by != null) f.assignedByUserId = Number(filters.assigned_by);
    if (filters.status) f.status = normalizeStatus(filters.status);
    const priorityLabels = normalizeLabelArray(filters.priority);
    if (priorityLabels.length) {
      f.priorityLabels = priorityLabels;
    }

    const { rows, countsByStatus, total } = await taskRepo.searchTasksPaged(
      client,
      searchTerm,
      f,
      pagination
    );

    const userIds = new Set();
    rows.forEach((t) => {
      if (t.assignedToUserId != null) userIds.add(t.assignedToUserId);
      if (t.assignedByUserId != null) userIds.add(t.assignedByUserId);
    });
    const userIdList = Array.from(userIds);
    const users = userIdList.length ? await userRepo.findByIds(userIdList) : [];
    const nameByUserId = new Map(users.map((u) => [u.id, userDisplayName(u)]));

    let tasks = rows.map((t) => ({
      ...t,
      assignedToName: nameByUserId.get(t.assignedToUserId) ?? null,
      assignedByName: nameByUserId.get(t.assignedByUserId) ?? null,
    }));

    tasks = await enrichTasksWithCodes(client, tasks);
    tasks = await enrichTasksWithChecklist(client, tasks);
    tasks = tasks.map(withAttachmentUrls);

    const page = Number(pagination.page) > 0 ? Number(pagination.page) : 1;
    const limit =
      Number(pagination.limit) && Number(pagination.limit) > 0
        ? Math.min(Number(pagination.limit), 100)
        : 20;
    const totalPages = Math.max(Math.ceil(total / limit), 1);

    return {
      tasks,
      summary: {
        TODO: countsByStatus.TODO || 0,
        IN_PROGRESS: countsByStatus.IN_PROGRESS || 0,
        COMPLETED: countsByStatus.COMPLETED || 0,
        CANCELLED: countsByStatus.CANCELLED || 0,
        total,
      },
      meta: {
        total,
        page,
        limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function searchLeadsForTask(searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const page = Number(pagination.page) > 0 ? Number(pagination.page) : 1;
    const limit =
      Number(pagination.limit) && Number(pagination.limit) > 0
        ? Math.min(Number(pagination.limit), 100)
        : 20;

    const { rows, total } = await leadRepo.search(
      client,
      searchTerm,
      {},
      { page, limit, sortBy: 'created_at', sortOrder: 'DESC' }
    );

    const leads = rows.map((l) => ({
      id: l.id != null ? String(l.id) : null,
      leadCode: l.leadCode ?? null,
      clientId: l.clientId != null ? String(l.clientId) : null,
      clientCode: l.clientCode ?? null,
      createdAt: l.createdAt ?? null,
      firstName: l.firstName ?? null,
      lastName: l.lastName ?? null,
      email: l.email ?? null,
    }));

    const totalPages = Math.max(Math.ceil(total / limit), 1);
    return {
      leads,
      meta: {
        total,
        page,
        limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function searchClientsForTask(searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const page = Number(pagination.page) > 0 ? Number(pagination.page) : 1;
    const limit =
      Number(pagination.limit) && Number(pagination.limit) > 0
        ? Math.min(Number(pagination.limit), 100)
        : 20;

    const { rows, total } = await clientRepo.search(
      client,
      searchTerm,
      {},
      { page, limit, sortBy: 'created_at', sortOrder: 'DESC' }
    );

    const clients = rows.map((c) => ({
      id: c.id != null ? String(c.id) : null,
      clientCode: c.clientCode ?? null,
      createdAt: c.createdAt ?? null,
      contactName: c.primaryContactName ?? c.contactName ?? null,
      companyName: c.companyName ?? null,
      email: c.email ?? null,
    }));

    const totalPages = Math.max(Math.ceil(total / limit), 1);
    return {
      clients,
      meta: {
        total,
        page,
        limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function listOrdersByClientForTask(clientIdInput, pagination = {}) {
  const client = await pool.connect();
  try {
    const clientId = normalizeId(clientIdInput);
    if (!clientId || !isValidId(clientId)) {
      const err = new Error('client_id is required and must be a number');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const page = Number(pagination.page) > 0 ? Number(pagination.page) : 1;
    const limit =
      Number(pagination.limit) && Number(pagination.limit) > 0
        ? Math.min(Number(pagination.limit), 100)
        : 20;

    const rows = await orderRepo.listByClientId(client, clientId);
    const total = rows.length;
    const offset = (page - 1) * limit;
    const paged = rows.slice(offset, offset + limit);

    const orders = paged.map((o) => ({
      id: o.id != null ? String(o.id) : null,
      orderCode: o.orderCode ?? null,
      createdAt: o.createdAt ?? null,
      orderType: o.orderType ?? null,
    }));

    const totalPages = Math.max(Math.ceil(total / limit), 1);
    return {
      orders,
      meta: {
        total,
        page,
        limit,
        total_pages: totalPages,
      },
    };
  } finally {
    client.release();
  }
}

async function getTaskKpi(period, startDateParam, endDateParam) {
  const resolved = resolveTaskKpiDateRange(period, startDateParam, endDateParam);
  if (resolved.error) {
    const err = new Error(resolved.error);
    err.statusCode = 400;
    throw err;
  }
  const { startDate, endDate } = resolved;

  const client = await pool.connect();
  try {
    const counts = await taskRepo.getKpiCounts(client, startDate, endDate);
    const totalTasks = counts.totalTasks || 0;
    const todoTasks = counts.todoTasks || 0;
    const inProgressTasks = counts.inProgressTasks || 0;
    const completedTasks = counts.completedTasks || 0;
    const endDateOnly = startOfDay(endDate);
    const numberOfDays = Math.round((endDateOnly - startDate) / DAY_MS) + 1;

    return {
      allTasks: totalTasks,
      todoTasks,
      inProgressTasks,
      completedTasks,
      numberOfDays,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
    };
  } finally {
    client.release();
  }
}

async function runLodgeStageCompletionHook({ taskId, orderServiceId, orderId, userId }) {
  const lodgeCompletion = require('../orders/order-service-lodge-completion.service');
  await lodgeCompletion.tryActivateJobCompletedAfterChecklistDone({
    taskId,
    orderServiceId,
    orderId,
    performedByUserId: userId ?? null,
  });
}

async function updateTaskStatus(taskId, statusInput, userId = null, options = {}) {
  const id = normalizeId(taskId);
  if (!id || !isValidId(id)) {
    const err = new Error('Invalid task id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const normalizedStatus = normalizeStatus(statusInput);
  if (!Object.values(TASK_STATUS).includes(normalizedStatus)) {
    const err = new Error('Invalid status. Allowed: TODO, IN_PROGRESS, COMPLETED, CANCELLED');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await taskRepo.findById(client, id);
    if (!existing) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    if (existing.status === normalizedStatus) {
      await client.query('COMMIT');
      const withChecklist = (await enrichTasksWithChecklist(client, [existing]))[0];
      return withChecklist;
    }

    const updated = await taskRepo.updateStatus(client, id, normalizedStatus);

    if (normalizedStatus === TASK_STATUS.COMPLETED || normalizedStatus === TASK_STATUS.CANCELLED) {
      await taskReminderEventRepo.cancelPendingForTask(client, id);
    }

    if (existing.leadId) {
      await syncEnquiryFollowupDateForLead(client, existing.leadId);
    }

    let taskCompletedNotification = null;
    if (normalizedStatus === TASK_STATUS.COMPLETED) {
      if (existing.leadId) {
        const lead = await leadRepo.findById(client, existing.leadId);
        if (lead && lead.enquiryId) {
          await enquiryRepo.updateStatus(client, lead.enquiryId, 'Contacted');
          await leadActivityService.logLeadActivity(
            existing.leadId,
            {
              activityType: 'stage_update',
              title: 'Status: Contacted',
              description: 'Lead status set to Contacted (follow-up task completed)',
              performedBy: userId ?? null,
              activityTag: 'INTERNAL',
              newValue: 'Contacted',
            },
            client
          );
        }
      }
      if (existing.notifyMe && existing.assignedByUserId) {
        taskCompletedNotification = await notificationService.create(client, {
          userId: existing.assignedByUserId,
          assignedByUserId: userId ?? null,
          type: constants.NOTIFICATION_TYPES.STATUS_UPDATE,
          entityType: 'task',
          entityId: id,
          title: 'Task completed',
          message: `Task "${existing.subject ?? 'Task'}" was completed.`,
          metadata: { leadId: existing.leadId, taskCode: existing.taskCode },
          uniqueKey: `task_completed_${id}_notify_${existing.assignedByUserId}`,
        });
      }
    }

    await client.query('COMMIT');

    if (normalizedStatus === TASK_STATUS.COMPLETED || normalizedStatus === TASK_STATUS.CANCELLED) {
      await runLodgeStageCompletionHook({
        taskId: id,
        orderServiceId: options.orderServiceId,
        orderId: existing.orderId,
        userId,
      });
    }
    if (normalizedStatus === TASK_STATUS.COMPLETED && existing.assignedByUserId) {
      if (taskCompletedNotification) {
        notificationSocket.emitNewNotification(existing.assignedByUserId, {
          id: taskCompletedNotification.id,
          title: taskCompletedNotification.title,
          message: taskCompletedNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(existing.assignedByUserId).catch(() => {});
    }
    if (existing.leadId) {
      await leadActivityService.logLeadActivity(
        existing.leadId,
        {
          activityType: 'task',
          title: 'Task status updated',
          description: `${existing.subject ?? 'Task'} - ${normalizedStatus}`,
          performedBy: userId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: normalizedStatus === TASK_STATUS.COMPLETED ? 'COMPLETED' : 'PENDING',
        },
        client
      );
    }
    if (existing.clientId) {
      await clientActivityService.logClientActivity(
        existing.clientId,
        {
          activityType: 'task_status',
          itemKind: 'task',
          referenceCode: existing.taskCode ?? null,
          title: 'Task status updated',
          description: `${existing.subject ?? 'Task'} - ${normalizedStatus}`,
          performedBy: userId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: normalizedStatus === TASK_STATUS.COMPLETED ? 'COMPLETED' : 'PENDING',
          taskId: id,
          dueAt: existing.endAt ?? null,
          assignedToUserId: existing.assignedToUserId ?? null,
          metadata: {
            taskId: id,
            taskCode: existing.taskCode ?? null,
            leadId: existing.leadId ?? null,
            taskStatus: normalizedStatus,
          },
        },
        client
      );
    }
    if (!updated) return updated;
    const withChecklist = (await enrichTasksWithChecklist(client, [updated]))[0];
    return { ...withChecklist };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('updateTaskStatus failed', { taskId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

/**
 * One task per order: advisory lock + subject-prefix dedupe. Matches manual global-task API shape
 * (client + order, task_type_id 59, activity_type_id 61, department from assignee, notification on assign).
 */
async function createStaticOrderFormSubmitReviewTask(orderId, performedByUserId = null) {
  const oid = normalizeId(orderId);
  if (!oid || !isValidId(oid)) {
    return { created: false, reason: 'invalid_order_id' };
  }
  const client = await pool.connect();
  let taskAssignedNotification = null;
  const lockInt2 = advisoryLockKeyFromId(oid);
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [
      ORDER_FORM_REVIEW_ADVISORY_LOCK_SPACE,
      lockInt2,
    ]);

    const dup = await client.query(
      `SELECT id FROM tasks
       WHERE order_id = $1
         AND subject LIKE $2
         AND status NOT IN ('COMPLETED', 'CANCELLED')
       LIMIT 1
       FOR UPDATE`,
      [oid, `${ORDER_FORM_SUBMIT_REVIEW_SUBJECT_PREFIX}%`]
    );
    if (dup.rows.length > 0) {
      await client.query('COMMIT');
      return { created: false, reason: 'duplicate' };
    }

    const orderRow = await orderRepo.findById(client, oid);
    if (!orderRow?.id || !orderRow.clientId) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'order_or_client_missing' };
    }

    let assignedToUserId =
      orderRow.assignedToUserId != null ? normalizeId(orderRow.assignedToUserId) : null;
    if (!assignedToUserId) {
      const services = await orderServiceRepo.listByOrderId(client, oid);
      const first = services.find((s) => s.assignedToUserId != null);
      assignedToUserId = first ? normalizeId(first.assignedToUserId) : null;
    }
    if (!assignedToUserId) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'assignee_missing' };
    }

    const uRes = await client.query(`SELECT id, department_id FROM users WHERE id = $1`, [
      assignedToUserId,
    ]);
    if (!uRes.rows.length) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'assignee_user_not_found' };
    }
    const departmentId =
      uRes.rows[0].department_id != null ? normalizeId(uRes.rows[0].department_id) : null;

    const staticTaskTypeId =
      STATIC_ORDER_FORM_TASK_TYPE_ID && isValidId(STATIC_ORDER_FORM_TASK_TYPE_ID)
        ? STATIC_ORDER_FORM_TASK_TYPE_ID
        : await resolveDefaultTaskTypeId(client);
    let staticActivityTypeId = STATIC_ORDER_FORM_ACTIVITY_TYPE_ID;
    if (!staticActivityTypeId || !isValidId(staticActivityTypeId)) {
      const actRes = await client.query(
        `SELECT o.id
         FROM dropdown_options o
         INNER JOIN dropdown_categories c ON c.id = o.category_id
         WHERE c.key = 'activity_type' AND o.is_active = true
         ORDER BY o.sort_order ASC NULLS LAST, o.id ASC
         LIMIT 1`
      );
      staticActivityTypeId = actRes.rows[0]?.id ?? null;
    }
    const taskTypeOpt = await dropdownRepo.findOptionByIdAndKey(client, staticTaskTypeId, 'task_type');
    const activityTypeOpt = await dropdownRepo.findOptionByIdAndKey(
      client,
      staticActivityTypeId,
      'activity_type'
    );
    if (!taskTypeOpt || !activityTypeOpt) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'invalid_task_dropdown_ids' };
    }
    const taskType = taskTypeOpt.label;
    const activityType = activityTypeOpt.label;

    const orderCodeForSubject =
      orderRow.orderCode && String(orderRow.orderCode).trim()
        ? String(orderRow.orderCode).trim()
        : null;
    if (!orderCodeForSubject) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'order_code_missing' };
    }
    const subject = `${ORDER_FORM_SUBMIT_REVIEW_SUBJECT_PREFIX}${orderCodeForSubject}`;

    const assignedAt = new Date();
    const endAt = new Date(
      Date.UTC(
        assignedAt.getUTCFullYear(),
        assignedAt.getUTCMonth(),
        assignedAt.getUTCDate() + 1,
        23,
        59,
        59,
        999
      )
    );
    const startAt = assignedAt;

    const reminderEnabled = false;
    const remindBeforeMinutes = 15;
    const reminderScheduledAt = null;
    const notifyMe = true;

    const taskCode = await generateTaskCode(client);
    const clientId = normalizeId(orderRow.clientId);
    const { resolveOrderServiceIdForOrder } = require('./task-order-service-link');
    const linkedOrderServiceId = await resolveOrderServiceIdForOrder(client, oid, null);
    const lodgeStage =
      linkedOrderServiceId != null
        ? await orderServiceStageRepo.findActiveByOrderServiceId(client, linkedOrderServiceId)
        : null;

    const task = await taskRepo.create(client, {
      taskCode,
      taskType,
      activityType,
      entityType: 'client',
      entityId: clientId,
      clientId,
      orderId: oid,
      orderServiceId: linkedOrderServiceId,
      orderServiceStageId: lodgeStage?.id ?? null,
      subject,
      description: ORDER_FORM_SUBMIT_REVIEW_DESCRIPTION,
      startAt,
      endAt,
      departmentId,
      assignedToUserId,
      assignedByUserId: performedByUserId ?? null,
      priority: 'Low',
      territory: null,
      status: TASK_STATUS.TODO,
      reminderEnabled,
      remindBeforeMinutes,
      reminderScheduledAt,
      notifyMe,
      attachments: [],
      source: 'manual',
      automationRuleId: null,
    });

    if (assignedToUserId) {
      taskAssignedNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: performedByUserId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'task',
        entityId: task.id,
        title: 'Task assigned',
        message: `Task "${subject}" assigned to you.`,
        metadata: {
          clientId,
          orderId: oid,
          taskCode: task.taskCode,
        },
        uniqueKey: `assignment_task_${task.id}_user_${assignedToUserId}`,
      });
    }

    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'task',
        title: 'Task created',
        description: subject,
        performedBy: performedByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'PENDING',
        metadata: {
          taskId: task.id,
          taskCode: task.taskCode,
          orderId: oid,
          taskType,
          activityType,
          source: 'order_form_submit_static',
        },
      },
      client
    );

    await client.query('COMMIT');

    if (assignedToUserId && taskAssignedNotification) {
      notificationSocket.emitNewNotification(assignedToUserId, {
        id: taskAssignedNotification.id,
        title: taskAssignedNotification.title,
        message: taskAssignedNotification.message,
      });
      notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
    }

    return { created: true, taskId: task.id, subject };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('createStaticOrderFormSubmitReviewTask failed', { orderId: oid, err: e?.message });
    throw e;
  } finally {
    client.release();
  }
}

async function addChecklistItem(taskId, body = {}) {
  const tid = normalizeId(taskId);
  if (!tid || !isValidId(tid)) {
    const err = new Error('Invalid task id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const titleRaw = body.title ?? body.label ?? body.text ?? '';
  const title = String(titleRaw || '').trim();
  if (!title) {
    const err = new Error('Checklist item title is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const item = await taskChecklistRepo.create(client, { taskId: tid, title });
    await client.query('COMMIT');
    const checklistItems = await taskChecklistRepo.listByTaskId(client, tid);
    return {
      taskId: tid,
      item,
      checklistItems,
      checklistSummary: buildChecklistSummary(checklistItems),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function updateChecklistItem(taskId, itemId, body = {}, userId = null) {
  const tid = normalizeId(taskId);
  const iid = normalizeId(itemId);
  if (!tid || !iid || !isValidId(tid) || !isValidId(iid)) {
    const err = new Error('Invalid task id or checklist item id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const hasTitle = body.title !== undefined || body.label !== undefined || body.text !== undefined;
  const hasStatus = body.is_completed !== undefined || body.isCompleted !== undefined;
  if (!hasTitle && !hasStatus) {
    const err = new Error('Provide at least one field to update');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const patch = {};
  if (hasTitle) {
    const title = String(body.title ?? body.label ?? body.text ?? '').trim();
    if (!title) {
      const err = new Error('Checklist item title cannot be empty');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    patch.title = title;
  }
  if (hasStatus) {
    patch.isCompleted = body.is_completed === true || body.isCompleted === true;
    patch.completedByUserId = patch.isCompleted ? (userId ?? null) : null;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const existingItem = await taskChecklistRepo.findByIdForTask(client, tid, iid);
    if (!existingItem) {
      const err = new Error('Checklist item not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const item = await taskChecklistRepo.updateByIdForTask(client, tid, iid, patch);
    await client.query('COMMIT');
    const checklistItems = await taskChecklistRepo.listByTaskId(client, tid);
    return {
      taskId: tid,
      item,
      checklistItems,
      checklistSummary: buildChecklistSummary(checklistItems),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function deleteChecklistItem(taskId, itemId) {
  const tid = normalizeId(taskId);
  const iid = normalizeId(itemId);
  if (!tid || !iid || !isValidId(tid) || !isValidId(iid)) {
    const err = new Error('Invalid task id or checklist item id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const task = await taskRepo.findById(client, tid);
    if (!task) {
      const err = new Error('Task not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const deletedItem = await taskChecklistRepo.deleteByIdForTask(client, tid, iid);
    if (!deletedItem) {
      const err = new Error('Checklist item not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    await client.query('COMMIT');
    const checklistItems = await taskChecklistRepo.listByTaskId(client, tid);
    return {
      taskId: tid,
      deleted: true,
      deletedItemId: iid,
      checklistItems,
      checklistSummary: buildChecklistSummary(checklistItems),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  TASK_STATUS,
  createTask,
  createGlobalTask,
  createStaticOrderFormSubmitReviewTask,
  addChecklistItem,
  updateChecklistItem,
  deleteChecklistItem,
  async deleteTaskAttachment(taskId, attachmentId) {
    const id = normalizeId(taskId);
    if (!id || !isValidId(id)) {
      const err = new Error('Invalid task id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const attachmentRef = String(attachmentId || '').trim();
    if (!attachmentRef) {
      const err = new Error('Invalid attachment id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await taskRepo.findById(client, id);
      if (!existing) {
        const err = new Error('Task not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }
      const { attachments, removed, cleanup } = await softDeleteAttachmentFromList(
        existing.attachments,
        attachmentRef
      );
      const updated = await taskRepo.updateById(client, id, { attachments });
      await client.query('COMMIT');
      const enrichedWithCodes = (await enrichTasksWithCodes(client, [updated]))[0];
      const enriched = (await enrichTasksWithChecklist(client, [enrichedWithCodes]))[0];
      return {
        ...withAttachmentUrls(enriched),
        deletedAttachment: {
          id: removed?.id ?? attachmentRef,
          deleted: true,
          softDeleted: true,
          cleanup,
        },
      };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },
  async getTaskById(taskId) {
    const id = normalizeId(taskId);
    if (!id || !isValidId(id)) {
      const err = new Error('Invalid task id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const client = await pool.connect();
    try {
      const task = await taskRepo.findById(client, id);
      if (!task) {
        const err = new Error('Task not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }
      const userIds = [task.assignedToUserId, task.assignedByUserId].filter((v) => v != null);
      const users = userIds.length ? await userRepo.findByIds(userIds) : [];
      const nameById = new Map(
        users.map((u) => [idKey(u.id), userDisplayName(u)]).filter(([k]) => k)
      );
      const enrichedWithCodes = (await enrichTasksWithCodes(client, [task]))[0];
      const enriched = (await enrichTasksWithChecklist(client, [enrichedWithCodes]))[0];
      const departmentFields = await resolveTaskDepartmentFields(client, task, users);

      let orderDetails = {};
      let orderCode = enriched.orderCode ?? null;
      if (enriched.orderId != null && isValidId(enriched.orderId)) {
        const details = await orderService.getListStyleOrderById(enriched.orderId);
        if (details && typeof details === 'object') {
          orderDetails = details;
          if (details.orderCode && String(details.orderCode).trim()) {
            orderCode = String(details.orderCode).trim();
          }
        }
      }

      return withAttachmentUrls({
        ...enriched,
        ...departmentFields,
        orderCode,
        assignedToName: task.assignedToUserId
          ? nameById.get(idKey(task.assignedToUserId)) ?? null
          : null,
        assignedByName: task.assignedByUserId
          ? nameById.get(idKey(task.assignedByUserId)) ?? null
          : null,
        orderDetails,
      });
    } finally {
      client.release();
    }
  },
  async updateTask(taskId, data, currentUserId) {
    const id = normalizeId(taskId);
    if (!id || !isValidId(id)) {
      const err = new Error('Invalid task id');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await taskRepo.findById(client, id);
      if (!existing) {
        const err = new Error('Task not found');
        err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
        throw err;
      }

      const patch = {};

      // Subject/description
      if (data.subject !== undefined) {
        const s = typeof data.subject === 'string' ? data.subject.trim() : '';
        if (!s) {
          const err = new Error('subject must be a non-empty string');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        patch.subject = s;
      }
      if (data.description !== undefined || data.notes !== undefined) {
        const d = (data.description ?? data.notes ?? '').toString().trim();
        patch.description = d || null;
      }

      // Entity payload (single-source of truth): entity_type + lead_id/client_id (+ optional order_id)
      const incomingEntityType =
        data.entity_type !== undefined || data.entityType !== undefined
          ? (data.entity_type ?? data.entityType ?? '').toString().trim()
          : undefined;

      const incomingLeadId =
        data.lead_id !== undefined || data.leadId !== undefined ? data.lead_id ?? data.leadId : undefined;
      const incomingClientId =
        data.client_id !== undefined || data.clientId !== undefined ? data.client_id ?? data.clientId : undefined;
      const incomingOrderId =
        data.order_id !== undefined || data.orderId !== undefined ? data.order_id ?? data.orderId : undefined;

      if (incomingEntityType !== undefined) {
        if (incomingEntityType !== 'lead' && incomingEntityType !== 'client') {
          const err = new Error('entity_type must be lead or client');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        patch.entity_type = incomingEntityType;
      }

      // If entity_type is being changed (or if lead_id/client_id are provided), set entity_id accordingly.
      const effectiveEntityType = patch.entity_type ?? existing.entityType;
      if (incomingLeadId !== undefined || incomingClientId !== undefined || incomingEntityType !== undefined) {
        if (effectiveEntityType === 'lead') {
          const lid = parseOptionalId(incomingLeadId ?? existing.leadId);
          if (!lid || !isValidId(lid)) {
            const err = new Error('lead_id is required and must be a valid id when entity_type is lead');
            err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
            throw err;
          }
          patch.entity_id = lid;
          // lead can optionally store client_id for convenience
          if (incomingClientId !== undefined) {
            const cid = incomingClientId == null ? null : parseOptionalId(incomingClientId);
            patch.client_id = cid;
          }
          // order is not applicable for lead entity
          if (incomingOrderId !== undefined) {
            patch.order_id = null;
          }
        } else {
          const cid = parseOptionalId(incomingClientId ?? existing.clientId);
          if (!cid || !isValidId(cid)) {
            const err = new Error('client_id is required and must be a valid id when entity_type is client');
            err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
            throw err;
          }
          patch.entity_id = cid;
          patch.client_id = cid;
          if (incomingOrderId !== undefined) {
            patch.order_id = incomingOrderId == null ? null : parseOptionalId(incomingOrderId);
          }
        }
      }

      // Task type + activity type (ID-based)
      if (data.task_type_id !== undefined || data.taskTypeId !== undefined) {
        const taskTypeId = parseOptionalId(data.task_type_id ?? data.taskTypeId);
        if (!taskTypeId || !isValidId(taskTypeId)) {
          const err = new Error('task_type_id must be a valid id');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        const opt = await dropdownRepo.findOptionByIdAndKey(client, taskTypeId, 'task_type');
        if (!opt) {
          const err = new Error('Invalid task_type_id');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        patch.task_type = opt.label;
      }
      if (data.activity_type_id !== undefined || data.activityTypeId !== undefined) {
        const activityTypeId = parseOptionalId(data.activity_type_id ?? data.activityTypeId);
        if (!activityTypeId || !isValidId(activityTypeId)) {
          const err = new Error('activity_type_id must be a valid id');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        const opt = await dropdownRepo.findOptionByIdAndKey(client, activityTypeId, 'activity_type');
        if (!opt) {
          const err = new Error('Invalid activity_type_id');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        patch.activity_type = opt.label;
      }

      // Due date/end date
      let endAt = null;
      if (data.end_at !== undefined || data.endAt !== undefined || data.due_date !== undefined || data.dueDate !== undefined) {
        endAt = parseDateTime(data.end_at ?? data.endAt ?? data.due_date ?? data.dueDate);
        if (!endAt) {
          const err = new Error('end_at must be a valid date-time');
          err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
          throw err;
        }
        patch.end_at = endAt;
      } else {
        endAt = existing.endAt instanceof Date ? existing.endAt : new Date(existing.endAt);
      }

      // Assignment
      const nextAssignedTo =
        data.assigned_to_user_id !== undefined || data.assignedToUserId !== undefined
          ? (data.assigned_to_user_id ?? data.assignedToUserId ?? null)
          : undefined;
      if (nextAssignedTo !== undefined) {
        if (nextAssignedTo == null || nextAssignedTo === '') {
          patch.assigned_to_user_id = null;
        } else {
          const assigneeId = parseOptionalId(nextAssignedTo);
          if (!assigneeId || !isValidId(assigneeId)) {
            const err = new Error('assigned_to_user_id must be a valid id');
            err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
            throw err;
          }
          patch.assigned_to_user_id = assigneeId;
        }
      }

      // Reminder fields
      const reminderEnabledInput =
        data.reminder_enabled !== undefined || data.reminderEnabled !== undefined || data.reminder !== undefined
          ? Boolean(data.reminder ?? data.reminder_enabled ?? data.reminderEnabled)
          : undefined;
      const remindBeforeMinutesInput =
        data.remind_before_minutes !== undefined || data.remindBeforeMinutes !== undefined || data.remind_before !== undefined
          ? (data.remind_before_minutes ?? data.remindBeforeMinutes ?? data.remind_before ?? null)
          : undefined;

      let reminderEnabled =
        reminderEnabledInput !== undefined ? reminderEnabledInput : existing.reminderEnabled === true;
      let remindBeforeMinutes =
        remindBeforeMinutesInput !== undefined
          ? (remindBeforeMinutesInput != null ? Number(remindBeforeMinutesInput) : null)
          : existing.remindBeforeMinutes ?? null;

      const assignedToUserId =
        patch.assigned_to_user_id !== undefined ? patch.assigned_to_user_id : existing.assignedToUserId ?? null;

      const now = new Date();
      const sched = computeReminderSchedule(now, endAt, reminderEnabled, remindBeforeMinutes, assignedToUserId);
      reminderEnabled = sched.reminderEnabled;
      patch.reminder_enabled = reminderEnabled;
      patch.remind_before_minutes = sched.remindBeforeMinutes;
      patch.reminder_scheduled_at = sched.reminderScheduledAt;

      if (data.notify_me !== undefined || data.notifyMe !== undefined) {
        patch.notify_me = Boolean(data.notify_me ?? data.notifyMe);
      }
      if (data.priority !== undefined) patch.priority = (data.priority || '').toString().trim() || null;
      if (data.territory !== undefined) patch.territory = (data.territory || '').toString().trim() || null;
      if (data.department_id !== undefined || data.departmentId !== undefined) {
        patch.department_id = data.department_id ?? data.departmentId ?? null;
      }
      if (data.attachments !== undefined) {
        patch.attachments = await resolveTaskAttachmentsForUpdate(
          existing.attachments,
          normalizeAttachments(data.attachments),
          { mode: resolveAttachmentsUpdateMode(data) }
        );
      }

      // Reschedule reminders: cancel any pending and recreate if enabled
      await taskReminderEventRepo.cancelPendingForTask(client, id);
      const updated = await taskRepo.updateById(client, id, patch);

      // Reminder event create
      if (reminderEnabled && sched.reminderScheduledAt && assignedToUserId) {
        const subjectLine = `Task Reminder: ${updated.subject}`;
        const leadWithEnquiry =
          updated.entityType === 'lead' && updated.leadId
            ? await leadRepo.findByIdWithEnquiryAndClient(client, updated.leadId)
            : null;
        const body = buildTaskReminderBody(
          updated.subject,
          updated.description,
          updated.activityType,
          updated.startAt,
          updated.endAt,
          updated.priority,
          updated.territory,
          leadWithEnquiry
        );
        await taskReminderEventRepo.create(client, {
          taskId: id,
          userId: assignedToUserId,
          subject: subjectLine,
          body,
          scheduledAt: sched.reminderScheduledAt,
          status: 'PENDING',
        });
      }

      // If assignee changed, send assignment notification
      const prevAssignee = existing.assignedToUserId ?? null;
      const newAssignee = updated.assignedToUserId ?? null;
      let assignmentNotification = null;
      if (newAssignee && newAssignee !== prevAssignee) {
        assignmentNotification = await notificationService.create(client, {
          userId: newAssignee,
          assignedByUserId: currentUserId ?? null,
          type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
          entityType: 'task',
          entityId: id,
          title: 'Task assigned',
          message: `Task \"${updated.subject}\" assigned to you.`,
          metadata: { leadId: updated.leadId ?? null, taskCode: updated.taskCode ?? null },
          uniqueKey: `assignment_task_${id}_user_${newAssignee}_v${Date.now()}`,
        });
      }

      await client.query('COMMIT');

      if (assignmentNotification && newAssignee) {
        notificationSocket.emitNewNotification(newAssignee, {
          id: assignmentNotification.id,
          title: assignmentNotification.title,
          message: assignmentNotification.message,
        });
        notificationSocket.emitUnreadCount(newAssignee).catch(() => {});
      }

      const updatedWithChecklist = (await enrichTasksWithChecklist(client, [updated]))[0];
      return withAttachmentUrls(updatedWithChecklist);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  },
  listTasks,
  updateTaskStatus,
  searchTasks,
  searchLeadsForTask,
  searchClientsForTask,
  listOrdersByClientForTask,
  getTaskKpi,
};
