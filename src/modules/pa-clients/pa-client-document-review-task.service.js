/**
 * CRM review tasks when PA portal documents are submitted or uploaded for review.
 * Assignee: enquiry / lead assignee (assigned_to_user_id).
 */

const { pool } = require('../../config/database');
const {
  normalizeId,
  requireId,
  isValidId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util');
const taskRepo = require('../../database/repositories/task.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const clientRepo = require('../../database/repositories/client.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const dropdownRepo = require('../../database/repositories/dropdown.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const constants = require('../../shared/constants');
const { generateTaskCode } = require('../tasks/task-code.generator');
const logger = require('../../infrastructure/logger/logger');

const TASK_STATUS_TODO = 'TODO';

const PA_ONBOARDING_REVIEW_SUBJECT_PREFIX = 'Review New Client Application Form - ';
const PA_RELIANCE_REVIEW_SUBJECT_PREFIX = 'Review Reliance Letter - ';
const PA_DOCUMENT_REVIEW_ADVISORY_LOCK_SPACE = 918273003;

const DOCUMENT_REVIEW_CONFIG = {
  onboarding_form: {
    subjectPrefix: PA_ONBOARDING_REVIEW_SUBJECT_PREFIX,
    description:
      'Review the submitted New Client Application Form and approve or reject it in CRM.',
    activitySource: 'pa_onboarding_form_review',
  },
  reliance_letter: {
    subjectPrefix: PA_RELIANCE_REVIEW_SUBJECT_PREFIX,
    description:
      'Review the uploaded signed Reliance Letter and approve or reject it in CRM.',
    activitySource: 'pa_reliance_letter_review',
  },
};

let cachedDefaultTaskTypeId = null;

async function resolveDefaultTaskTypeId(dbClient) {
  const envId = process.env.DEFAULT_TASK_TYPE_ID || process.env.ORDER_FORM_SUBMIT_TASK_TYPE_ID;
  if (envId && isValidId(envId)) return normalizeId(envId);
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

async function resolveDefaultActivityTypeId(dbClient) {
  const envId = process.env.ORDER_FORM_SUBMIT_ACTIVITY_TYPE_ID;
  if (envId && isValidId(envId)) return normalizeId(envId);
  const res = await dbClient.query(
    `SELECT o.id
     FROM dropdown_options o
     INNER JOIN dropdown_categories c ON c.id = o.category_id
     WHERE c.key = 'activity_type' AND o.is_active = true
     ORDER BY o.sort_order ASC NULLS LAST, o.id ASC
     LIMIT 1`
  );
  return res.rows[0]?.id ?? null;
}

async function resolveTaskTypeLabels(dbClient) {
  const taskTypeId = await resolveDefaultTaskTypeId(dbClient);
  const activityTypeId = await resolveDefaultActivityTypeId(dbClient);
  if (!taskTypeId || !activityTypeId) return null;
  const taskTypeOpt = await dropdownRepo.findOptionByIdAndKey(dbClient, taskTypeId, 'task_type');
  const activityTypeOpt = await dropdownRepo.findOptionByIdAndKey(
    dbClient,
    activityTypeId,
    'activity_type'
  );
  if (!taskTypeOpt || !activityTypeOpt) return null;
  return { taskType: taskTypeOpt.label, activityType: activityTypeOpt.label };
}

async function resolveLeadAssigneeUserId(dbClient, { leadId, crmClientId }) {
  let lid = leadId ? normalizeId(leadId) : null;
  if (!lid && crmClientId) {
    const paClient = await paClientRepo.findByClientId(dbClient, normalizeId(crmClientId));
    if (paClient?.leadId) lid = normalizeId(paClient.leadId);
  }
  if (!lid && crmClientId) {
    const clientRow = await clientRepo.findById(dbClient, normalizeId(crmClientId));
    if (clientRow?.enquiryId) {
      const leadRow = await leadRepo.findByEnquiryId(dbClient, clientRow.enquiryId);
      if (leadRow?.id) lid = normalizeId(leadRow.id);
    }
  }
  if (!lid || !isValidId(lid)) return null;
  const lead = await leadRepo.findByIdWithEnquiryAndClient(dbClient, lid);
  const assignee = lead?.assignedToUserId != null ? normalizeId(lead.assignedToUserId) : null;
  return assignee && isValidId(assignee) ? assignee : null;
}

function computeReviewTaskWindow() {
  const startAt = new Date();
  const endAt = new Date(
    Date.UTC(
      startAt.getUTCFullYear(),
      startAt.getUTCMonth(),
      startAt.getUTCDate() + 1,
      23,
      59,
      59,
      999
    )
  );
  return { startAt, endAt };
}

/**
 * @param {'onboarding_form'|'reliance_letter'} documentType
 * @param {{ paClientId?: string, crmClientId?: string, leadId?: string, paClientDocumentId?: string, performedByUserId?: string|null }} params
 */
async function createPaClientDocumentReviewTask(documentType, params = {}) {
  const config = DOCUMENT_REVIEW_CONFIG[documentType];
  if (!config) {
    return { created: false, reason: 'invalid_document_type' };
  }

  let crmClientId = params.crmClientId ? normalizeId(params.crmClientId) : null;
  const paClientId = params.paClientId ? normalizeId(params.paClientId) : null;

  const client = await pool.connect();
  let taskAssignedNotification = null;
  const lockKey = advisoryLockKeyFromId(`${crmClientId || paClientId || '0'}:${documentType}`);

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1::integer, $2::integer)', [
      PA_DOCUMENT_REVIEW_ADVISORY_LOCK_SPACE,
      lockKey,
    ]);

    if (!crmClientId && paClientId) {
      const paRow = await paClientRepo.findById(client, paClientId);
      crmClientId = paRow?.clientId ? normalizeId(paRow.clientId) : null;
    }
    if (!crmClientId || !isValidId(crmClientId)) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'client_missing' };
    }
    const cid = requireId(crmClientId, 'client_id');

    const dup = await client.query(
      `SELECT id FROM tasks
       WHERE client_id = $1::uuid
         AND subject LIKE $2
         AND status NOT IN ('COMPLETED', 'CANCELLED')
       LIMIT 1
       FOR UPDATE`,
      [cid, `${config.subjectPrefix}%`]
    );
    if (dup.rows.length > 0) {
      await client.query('COMMIT');
      return { created: false, reason: 'duplicate', taskId: dup.rows[0].id };
    }

    const clientRow = await clientRepo.findById(client, cid);
    if (!clientRow) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'client_not_found' };
    }

    const assignedToUserId = await resolveLeadAssigneeUserId(client, {
      leadId: params.leadId,
      crmClientId: cid,
    });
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

    const typeLabels = await resolveTaskTypeLabels(client);
    if (!typeLabels) {
      await client.query('ROLLBACK');
      return { created: false, reason: 'invalid_task_dropdown_ids' };
    }

    const label =
      (clientRow.clientCode && String(clientRow.clientCode).trim()) ||
      (clientRow.companyName && String(clientRow.companyName).trim()) ||
      'PA Client';
    const subject = `${config.subjectPrefix}${label}`;
    const { startAt, endAt } = computeReviewTaskWindow();
    const taskCode = await generateTaskCode(client);
    const performedByUserId =
      params.performedByUserId != null ? normalizeId(params.performedByUserId) : null;

    const task = await taskRepo.create(client, {
      taskCode,
      taskType: typeLabels.taskType,
      activityType: typeLabels.activityType,
      entityType: 'client',
      entityId: cid,
      clientId: cid,
      subject,
      description: config.description,
      startAt,
      endAt,
      departmentId,
      assignedToUserId,
      assignedByUserId: performedByUserId,
      priority: 'Low',
      territory: null,
      status: TASK_STATUS_TODO,
      reminderEnabled: false,
      remindBeforeMinutes: null,
      reminderScheduledAt: null,
      notifyMe: false,
      attachments: [],
      source: 'auto',
      automationRuleId: null,
    });

    if (assignedToUserId) {
      taskAssignedNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: performedByUserId,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'task',
        entityId: task.id,
        title: 'Task assigned',
        message: `Task "${subject}" assigned to you.`,
        metadata: {
          clientId: cid,
          taskCode: task.taskCode,
          documentType,
          paClientDocumentId: params.paClientDocumentId ?? null,
        },
        uniqueKey: `assignment_task_pa_doc_${task.id}_user_${assignedToUserId}`,
      });
    }

    await clientActivityService.logClientActivity(
      cid,
      {
        activityType: 'task',
        title: 'Task created (PA document review)',
        description: subject,
        performedBy: performedByUserId,
        activityTag: 'INTERNAL',
        activityStatus: 'PENDING',
        metadata: {
          taskId: task.id,
          taskCode: task.taskCode,
          clientId: cid,
          documentType,
          paClientDocumentId: params.paClientDocumentId ?? null,
          source: config.activitySource,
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
    logger.error('createPaClientDocumentReviewTask failed', {
      documentType,
      crmClientId,
      paClientId,
      err: e?.message,
    });
    throw e;
  } finally {
    client.release();
  }
}

function schedulePaClientDocumentReviewTask(documentType, params = {}, logLabel = 'PA-doc-review') {
  const run = (suffix) =>
    createPaClientDocumentReviewTask(documentType, params)
      .then((r) => {
        if (r.created) {
          logger.info(`${logLabel} review task created`, {
            documentType,
            taskId: r.taskId,
            clientId: params.crmClientId ?? null,
            paClientId: params.paClientId ?? null,
          });
        } else if (r.reason && r.reason !== 'duplicate') {
          logger.warn(`${logLabel} review task skipped`, {
            documentType,
            reason: r.reason,
            clientId: params.crmClientId ?? null,
            paClientId: params.paClientId ?? null,
          });
        }
        return r;
      })
      .catch((e) =>
        logger.error(`${logLabel} review task failed${suffix ? ` (${suffix})` : ''}`, {
          documentType,
          err: e?.message || e,
        })
      );

  setImmediate(() => {
    void (async () => {
      const first = await run('immediate');
      if (first && first.reason === 'assignee_missing') {
        await new Promise((res) => setTimeout(res, 20_000));
        await run('retry_assignee');
      }
    })();
  });
}

module.exports = {
  createPaClientDocumentReviewTask,
  schedulePaClientDocumentReviewTask,
  PA_ONBOARDING_REVIEW_SUBJECT_PREFIX,
  PA_RELIANCE_REVIEW_SUBJECT_PREFIX,
};
