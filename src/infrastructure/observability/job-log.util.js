const { pool } = require('../../config/database');
const backgroundJobLogRepo = require('../../database/repositories/background-job-log.repository');
const { getRequestContext } = require('../request-context/request-context');

const jobStartTimes = new WeakMap();

function isJobLogPersistEnabled() {
  return String(process.env.JOB_LOG_PERSIST || 'true').toLowerCase() !== 'false';
}

function sanitizeJobMetadata(data) {
  if (!data || typeof data !== 'object') return {};
  const keys = [
    'clientId',
    'orderId',
    'orderServiceId',
    'orderServiceStageId',
    'campaignId',
    'logId',
    'unlinkedId',
    'ruleId',
    'taskId',
    'source',
  ];
  const out = {};
  for (const key of keys) {
    if (data[key] != null && data[key] !== '') out[key] = String(data[key]);
  }
  return out;
}

/**
 * @param {{
 *   queueName: string,
 *   jobName?: string|null,
 *   jobId?: string|null,
 *   status: string,
 *   attempt?: number,
 *   durationMs?: number|null,
 *   errorMessage?: string|null,
 *   metadata?: object,
 *   requestId?: string|null,
 * }} event
 */
async function recordBackgroundJobLog(event) {
  if (!isJobLogPersistEnabled() || !event?.queueName || !event?.status) return;
  try {
    const ctx = getRequestContext();
    const client = await pool.connect();
    try {
      await backgroundJobLogRepo.insert(client, {
        requestId: event.requestId ?? ctx?.requestId ?? null,
        queueName: event.queueName,
        jobName: event.jobName ?? null,
        jobId: event.jobId ?? null,
        status: event.status,
        attempt: event.attempt ?? 1,
        durationMs: event.durationMs ?? null,
        errorMessage: event.errorMessage ?? null,
        metadata: event.metadata ?? {},
      });
    } finally {
      client.release();
    }
  } catch (_) {
    /* non-blocking */
  }
}

function recordJobCreated(queueName, job) {
  if (!job) return;
  recordBackgroundJobLog({
    queueName,
    jobName: job.name,
    jobId: job.id != null ? String(job.id) : null,
    status: 'created',
    requestId: job.data?.requestId ?? null,
    metadata: sanitizeJobMetadata(job.data),
  });
}

/**
 * Attach started / completed / failed logging to a BullMQ worker.
 * @param {import('bullmq').Worker} worker
 * @param {string} queueName
 */
function attachWorkerJobLogging(worker, queueName) {
  if (!worker || !queueName) return;

  worker.on('active', (job) => {
    jobStartTimes.set(job, Date.now());
    recordBackgroundJobLog({
      queueName,
      jobName: job.name,
      jobId: job.id != null ? String(job.id) : null,
      status: 'started',
      attempt: (job.attemptsMade ?? 0) + 1,
      requestId: job.data?.requestId ?? null,
      metadata: sanitizeJobMetadata(job.data),
    });
  });

  worker.on('completed', (job) => {
    const started = jobStartTimes.get(job);
    recordBackgroundJobLog({
      queueName,
      jobName: job.name,
      jobId: job.id != null ? String(job.id) : null,
      status: 'completed',
      attempt: job.attemptsMade ?? 1,
      durationMs: started ? Date.now() - started : null,
      requestId: job.data?.requestId ?? null,
      metadata: sanitizeJobMetadata(job.data),
    });
  });

  worker.on('failed', (job, err) => {
    const started = job ? jobStartTimes.get(job) : null;
    recordBackgroundJobLog({
      queueName,
      jobName: job?.name ?? null,
      jobId: job?.id != null ? String(job.id) : null,
      status: 'failed',
      attempt: job?.attemptsMade ?? 1,
      durationMs: started ? Date.now() - started : null,
      requestId: job?.data?.requestId ?? null,
      errorMessage: err?.message ?? String(err),
      metadata: sanitizeJobMetadata(job?.data),
    });
  });
}

module.exports = {
  sanitizeJobMetadata,
  recordBackgroundJobLog,
  recordJobCreated,
  attachWorkerJobLogging,
  isJobLogPersistEnabled,
};
