const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../shared/utils/id.util.js');
const { Queue } = require('bullmq');
const { getBullmqConnection, getRedisConnectionLogHint } = require('./redis.connection');
const defaultLogger = require('../infrastructure/logger/logger');
const { shouldEnqueueAmlJobs } = require('../config/aml-worker.env');
const { enrichJobData } = require('../logger/request-context');
const { recordJobCreated } = require('../infrastructure/observability/job-log.util');

const QUEUE_NAME = 'amlOrchestration';

const DEFAULT_ATTEMPTS = Math.max(1, parseInt(process.env.AML_JOB_ATTEMPTS || '6', 10));
const DEFAULT_BACKOFF_MS = Math.max(1000, parseInt(process.env.AML_JOB_BACKOFF_MS || '5000', 10));

let amlQueue;

function getAmlQueue() {
  if (!amlQueue) {
    amlQueue = new Queue(QUEUE_NAME, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: DEFAULT_ATTEMPTS,
        backoff: { type: 'exponential', delay: DEFAULT_BACKOFF_MS },
        removeOnComplete: { count: Math.max(100, parseInt(process.env.AML_JOB_REMOVE_ON_COMPLETE || '5000', 10)) },
        removeOnFail: { count: Math.max(100, parseInt(process.env.AML_JOB_REMOVE_ON_FAIL || '20000', 10)) },
      },
    });
  }
  return amlQueue;
}

/**
 * Enqueue AML profile sync (BullMQ). Retries + backoff + failed retention (dead-letter visibility in Redis).
 */
function resolveEnsureAmlJobId(clientId, context = {}) {
  const id = normalizeId(clientId);
  // Defer path uses source order_form_first_revision with full unified onboarding; separate id so it is not
  // dropped as DuplicateError when aml-ensure-${id} is already active from another entrypoint.
  if (context && context.source === 'order_form_first_revision') {
    return `aml-ensure-ofr1-${id}`;
  }
  return `aml-ensure-${id}`;
}

async function enqueueEnsureAmlProfile(clientId, context = {}, log) {
  const q = getAmlQueue();
  const l = log || defaultLogger;
  const jobId = resolveEnsureAmlJobId(clientId, context);
  let job;
  try {
    job = await q.add(
      'ensure-profile',
      enrichJobData({
        clientId: normalizeId(clientId),
        context: context || {},
      }),
      {
        // One active/waiting job per canonical id per entrypoint (default vs first order-form revision).
        jobId,
      }
    );
    recordJobCreated(QUEUE_NAME, job);
  } catch (err) {
    const dup =
      err?.name === 'DuplicateError' ||
      /duplicate/i.test(String(err?.message || ''));
    if (dup) {
      l.info('AML ensure-profile skipped: job already queued or active for client', {
        clientId: normalizeId(clientId),
        jobId,
        redis: getRedisConnectionLogHint(),
      });
      return null;
    }
    throw err;
  }
  l.info('AML ensure-profile job enqueued (BullMQ)', {
    queue: QUEUE_NAME,
    jobId: job.id,
    clientId: normalizeId(clientId),
    redis: getRedisConnectionLogHint(),
  });
  return job;
}

function runAmlEnsureInline(clientId, context, log) {
  const amlOrchestration = require('../modules/aml/aml-orchestration.service');
  const l = log || defaultLogger;
  setImmediate(() => {
    amlOrchestration
      .ensureAmlProfileForClient(normalizeId(clientId), context || {})
      .catch((e) =>
        l.error('AML ensureAmlProfileForClient failed (inline)', {
          clientId,
          err: e?.message || e,
        })
      );
  });
}

/**
 * After order submit / manual client: enqueue for BullMQ when a worker is expected, else run inline (same logic as POST .../aml/sync).
 * - ENABLE_AML_WORKER not false → local worker in this app enqueues + consumes.
 * - ENABLE_AML_WORKER=false + AML_REMOTE_WORKER=true → enqueue for another process.
 * - ENABLE_AML_WORKER=false without AML_REMOTE_WORKER → inline (fixes jobs stuck in Redis with no consumer).
 * On enqueue failure, inline fallback runs unless AML_QUEUE_FALLBACK_INLINE=false.
 */
function scheduleEnsureAmlProfile(clientId, context, logger) {
  const log = logger || defaultLogger;
  const enqueue = shouldEnqueueAmlJobs();
  log.info('AML post-submit: scheduling ensure-profile', {
    clientId: normalizeId(clientId),
    delivery: enqueue ? 'bullmq' : 'inline',
    redis: getRedisConnectionLogHint(),
  });
  if (!enqueue) {
    log.info('AML ensure-profile running inline (no queue)', { clientId: normalizeId(clientId) });
    runAmlEnsureInline(clientId, context, log);
    return Promise.resolve();
  }
  return enqueueEnsureAmlProfile(clientId, context, log).catch((err) => {
    log.error('Failed to enqueue AML ensure-profile job', {
      clientId,
      err: err?.message || err,
      redis: getRedisConnectionLogHint(),
    });
    const fallbackOff = String(process.env.AML_QUEUE_FALLBACK_INLINE || 'true').toLowerCase() === 'false';
    if (!fallbackOff) {
      log.warn('AML ensure-profile falling back to inline after enqueue failure', {
        clientId: normalizeId(clientId),
      });
      runAmlEnsureInline(clientId, context, log);
    }
  });
}

module.exports = {
  QUEUE_NAME,
  getAmlQueue,
  enqueueEnsureAmlProfile,
  scheduleEnsureAmlProfile,
};
