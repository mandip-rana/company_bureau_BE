const { pool } = require('../../config/database');
const requestTraceSummaryRepo = require('../../database/repositories/request-trace-summary.repository');
const authAuditLogRepo = require('../../database/repositories/auth-audit-log.repository');
const backgroundJobLogRepo = require('../../database/repositories/background-job-log.repository');
const integrationRequestLogRepo = require('../../database/repositories/integration-request-log.repository');
const { isBullBoardEnabled } = require('../../infrastructure/bull-board/bull-board.router');
const { getAmlQueue } = require('../../queues/aml.queue');
const { getCampaignProcessQueue, getEmailSendQueue } = require('../../queues/email-campaign.queues');
const { getOrderFormUnlinkedQueue } = require('../../queues/order-form-unlinked.queue');
const { getTaskAutomationQueue } = require('../../queues/task-automation.queue');
const { getRequestContext } = require('../../infrastructure/request-context/request-context');
const { hashForLogs } = require('../../infrastructure/request-context/ip-hash.util');
const {
  normalizeRoutePath,
  shouldPersistRequestTrace,
} = require('../../infrastructure/request-context/route-normalize.util');
const { resolveActorFromRequest } = require('../../infrastructure/request-context/actor.util');
const { isValidId, normalizeId } = require('../../shared/utils/id.util.js');

/**
 * Fire-and-forget persistence for Log Dashboard (never blocks response).
 * @param {import('express').Request} req
 * @param {{ statusCode: number, durationMs: number, errorMessage?: string|null }} meta
 */
function persistRequestTraceSummary(req, meta) {
  const ctx = getRequestContext();
  if (!ctx?.requestId) return;

  const path = String(req.originalUrl || req.path || '').split('?')[0];
  const route = normalizeRoutePath(path);
  const payload = {
    method: req.method,
    path,
    statusCode: meta.statusCode,
    durationMs: meta.durationMs,
  };

  if (!shouldPersistRequestTrace(payload)) return;

  const actor = resolveActorFromRequest(req);

  setImmediate(async () => {
    const client = await pool.connect();
    try {
      await requestTraceSummaryRepo.insert(client, {
        requestId: ctx.requestId,
        method: req.method,
        route,
        path,
        statusCode: meta.statusCode,
        durationMs: meta.durationMs,
        actorType: actor.actorType,
        actorId: actor.actorId,
        ipHash: hashForLogs(req.ip || req.socket?.remoteAddress),
        userAgent:
          req.headers?.['user-agent'] != null
            ? String(req.headers['user-agent']).slice(0, 512)
            : null,
        errorMessage: meta.errorMessage ?? null,
      });
    } catch (_) {
      /* non-blocking */
    } finally {
      client.release();
    }
  });
}

async function listRequestTraces(query = {}) {
  const client = await pool.connect();
  try {
    return requestTraceSummaryRepo.list(client, query);
  } finally {
    client.release();
  }
}

async function listAuthAuditEvents(query = {}) {
  const client = await pool.connect();
  try {
    return authAuditLogRepo.list(client, query);
  } finally {
    client.release();
  }
}

async function listBackgroundJobLogs(query = {}) {
  const client = await pool.connect();
  try {
    return backgroundJobLogRepo.list(client, query);
  } finally {
    client.release();
  }
}

async function listIntegrationRequestLogs(query = {}) {
  const client = await pool.connect();
  try {
    return integrationRequestLogRepo.list(client, query);
  } finally {
    client.release();
  }
}

async function getBackgroundJobsSummary() {
  const queueDefs = [
    { queueName: 'amlOrchestration', getQueue: getAmlQueue },
    { queueName: 'emailCampaignProcess', getQueue: getCampaignProcessQueue },
    { queueName: 'emailCampaignSend', getQueue: getEmailSendQueue },
    { queueName: 'orderFormUnlinked', getQueue: getOrderFormUnlinkedQueue },
    { queueName: 'taskAutomation', getQueue: getTaskAutomationQueue },
  ];

  const queues = [];
  for (const def of queueDefs) {
    try {
      const counts = await def.getQueue().getJobCounts(
        'waiting',
        'active',
        'completed',
        'failed',
        'delayed',
        'paused'
      );
      queues.push({
        queueName: def.queueName,
        counts: {
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          completed: counts.completed ?? 0,
          failed: counts.failed ?? 0,
          delayed: counts.delayed ?? 0,
          paused: counts.paused ?? 0,
        },
      });
    } catch (_) {
      queues.push({
        queueName: def.queueName,
        counts: null,
        unavailable: true,
      });
    }
  }

  return {
    bullBoardEnabled: isBullBoardEnabled(),
    bullBoardPath: '/api/v1/admin/queues',
    queues,
  };
}

async function getRequestTraceDetail(requestId) {
  const rid = normalizeId(requestId);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid request id');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const traces = await requestTraceSummaryRepo.findByRequestId(client, rid);
    if (!traces.length) {
      const err = new Error('Request trace not found');
      err.statusCode = 404;
      throw err;
    }

    const linkedEvents = await findLinkedEventsByRequestId(client, rid);

    return {
      requestId: rid,
      traces,
      linkedEvents,
    };
  } finally {
    client.release();
  }
}

async function findLinkedEventsByRequestId(client, requestId) {
  const events = [];

  const authRes = await client.query(
    `SELECT id, portal, action, success, failure_reason, user_id, pa_client_id, created_at
     FROM auth_audit_logs WHERE request_id = $1 ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of authRes.rows) {
    events.push({
      source: 'auth_audit',
      id: row.id,
      title: row.action,
      success: row.success,
      createdAt: row.created_at,
      metadata: {
        portal: row.portal,
        failureReason: row.failure_reason,
        userId: row.user_id,
        paClientId: row.pa_client_id,
      },
    });
  }

  const stageRes = await client.query(
    `SELECT e.id, e.action, e.note, e.metadata, e.created_at, os.order_id
     FROM order_service_stage_events e
     JOIN order_services os ON os.id = e.order_service_id
     WHERE e.metadata->>'requestId' = $1
     ORDER BY e.created_at ASC`,
    [requestId]
  );
  for (const row of stageRes.rows) {
    events.push({
      source: 'order_stage',
      id: row.id,
      title: row.action,
      createdAt: row.created_at,
      metadata: {
        orderId: row.order_id,
        note: row.note,
        ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      },
    });
  }

  const autoRes = await client.query(
    `SELECT id, status, detail, entity_type, entity_id, task_id, created_at
     FROM task_automation_logs
     WHERE detail->>'requestId' = $1
     ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of autoRes.rows) {
    events.push({
      source: 'task_automation',
      id: row.id,
      title: row.status,
      createdAt: row.created_at,
      metadata: {
        entityType: row.entity_type,
        entityId: row.entity_id,
        taskId: row.task_id,
        ...(row.detail && typeof row.detail === 'object' ? row.detail : {}),
      },
    });
  }

  const clientActRes = await client.query(
    `SELECT id, activity_type, title, client_id, created_at, metadata
     FROM task_activities_client
     WHERE metadata->>'requestId' = $1
     ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of clientActRes.rows) {
    events.push({
      source: 'client_activity',
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      metadata: {
        activityType: row.activity_type,
        clientId: row.client_id,
        ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      },
    });
  }

  const paRes = await client.query(
    `SELECT id, action, order_id, pa_client_id, created_at, metadata_json
     FROM pa_activity_logs
     WHERE metadata_json->>'requestId' = $1
     ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of paRes.rows) {
    events.push({
      source: 'pa_activity',
      id: row.id,
      title: row.action,
      createdAt: row.created_at,
      metadata: {
        orderId: row.order_id,
        paClientId: row.pa_client_id,
        ...(row.metadata_json && typeof row.metadata_json === 'object' ? row.metadata_json : {}),
      },
    });
  }

  const jobRes = await client.query(
    `SELECT id, queue_name, job_name, job_id, status, attempt, duration_ms, error_message, created_at, metadata
     FROM background_job_logs
     WHERE request_id = $1
     ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of jobRes.rows) {
    events.push({
      source: 'background_job',
      id: row.id,
      title: `${row.queue_name}:${row.status}`,
      createdAt: row.created_at,
      metadata: {
        queueName: row.queue_name,
        jobName: row.job_name,
        jobId: row.job_id,
        status: row.status,
        attempt: row.attempt,
        durationMs: row.duration_ms,
        errorMessage: row.error_message,
        ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      },
    });
  }

  const intRes = await client.query(
    `SELECT id, integration, operation, method, endpoint, status_code, success, duration_ms, error_message, created_at
     FROM integration_request_logs
     WHERE request_id = $1
     ORDER BY created_at ASC`,
    [requestId]
  );
  for (const row of intRes.rows) {
    events.push({
      source: 'integration',
      id: row.id,
      title: row.operation,
      success: row.success,
      createdAt: row.created_at,
      metadata: {
        integration: row.integration,
        method: row.method,
        endpoint: row.endpoint,
        statusCode: row.status_code,
        durationMs: row.duration_ms,
        errorMessage: row.error_message,
      },
    });
  }

  events.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return events;
}

function getDashboardMeta() {
  return {
    sections: [
      {
        key: 'request_traces',
        title: 'API & Request Traces',
        description:
          'Mutations, errors, and slow requests. Search by Request ID for full technical trace.',
        filters: ['requestId', 'method', 'route', 'statusCode', 'actorType', 'dateRange'],
      },
      {
        key: 'auth_security',
        title: 'Authentication & Security',
        description: 'CRM and PA portal login, logout, and password-related events.',
        filters: ['portal', 'action', 'success', 'userId', 'dateRange'],
      },
      {
        key: 'request_investigator',
        title: 'Request Investigator',
        description:
          'Enter a Request ID to see HTTP summary plus linked business events (orders, tasks, automation).',
        filters: ['requestId'],
      },
      {
        key: 'business_activity',
        title: 'Business Activity (existing)',
        description:
          'Client timeline, order stage history, PA activity — use entity screens; link via Request ID when present.',
        embeddedIn: ['client_profile', 'order_detail', 'pa_portal'],
      },
      {
        key: 'integrations',
        title: 'Integrations',
        description: 'Outbound calls to AML HQ, Outlook, Xero, Mailchimp, and other third-party APIs.',
        apiPath: '/api/v1/observability/integrations',
        filters: ['integration', 'success', 'operation', 'requestId', 'dateRange'],
      },
      {
        key: 'background_jobs',
        title: 'Background Jobs',
        description: 'BullMQ queue activity: task automation, AML, email campaigns, order-form processing.',
        apiPath: '/api/v1/observability/background-jobs',
        summaryApiPath: '/api/v1/observability/background-jobs/summary',
        filters: ['queueName', 'status', 'jobId', 'requestId', 'dateRange'],
      },
    ],
    actorTypes: [
      { key: 'crm_user', label: 'CRM Staff' },
      { key: 'pa_user', label: 'PA Portal' },
      { key: 'anonymous', label: 'Anonymous / Public' },
      { key: 'api_key', label: 'API Key' },
    ],
    authActions: [
      'login_success',
      'login_failed',
      'logout',
      'password_reset_requested',
      'password_reset_completed',
      'signup_success',
    ],
    integrations: [
      { key: 'aml_hq', label: 'AML HQ' },
      { key: 'outlook', label: 'Microsoft Outlook' },
      { key: 'xero', label: 'Xero' },
      { key: 'mailchimp', label: 'Mailchimp' },
      { key: 'ses', label: 'Amazon SES' },
      { key: '3cx', label: '3CX Telephony' },
    ],
    jobStatuses: ['created', 'started', 'completed', 'failed'],
    queueNames: [
      'amlOrchestration',
      'taskAutomation',
      'emailCampaignProcess',
      'emailCampaignSend',
      'orderFormUnlinked',
    ],
  };
}

module.exports = {
  persistRequestTraceSummary,
  listRequestTraces,
  listAuthAuditEvents,
  listBackgroundJobLogs,
  listIntegrationRequestLogs,
  getBackgroundJobsSummary,
  getRequestTraceDetail,
  getDashboardMeta,
};
