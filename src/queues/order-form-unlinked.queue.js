const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../shared/utils/id.util.js');
const { Queue } = require('bullmq');
const { getBullmqConnection, getRedisConnectionLogHint } = require('./redis.connection');
const defaultLogger = require('../infrastructure/logger/logger');
const { enrichJobData } = require('../logger/request-context');

const QUEUE_NAME = 'orderFormUnlinked';

function isOrderFormUnlinkedWorkerExplicitlyDisabled() {
  const v = process.env.ENABLE_ORDER_FORM_UNLINKED_WORKER;
  return (
    v !== undefined &&
    String(v).trim() !== '' &&
    ['false', '0', 'no', 'off'].includes(String(v).trim().toLowerCase())
  );
}

function isOrderFormUnlinkedRemoteWorkerEnabled() {
  return String(process.env.ORDER_FORM_UNLINKED_REMOTE_WORKER || '').toLowerCase() === 'true';
}

/** When false, process jobs inline (setImmediate) after HTTP accept — same idea as AML queue. */
function shouldEnqueueOrderFormUnlinkedJobs() {
  return !isOrderFormUnlinkedWorkerExplicitlyDisabled() || isOrderFormUnlinkedRemoteWorkerEnabled();
}

let orderFormUnlinkedQueue;

function getOrderFormUnlinkedQueue() {
  if (!orderFormUnlinkedQueue) {
    orderFormUnlinkedQueue = new Queue(QUEUE_NAME, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: Math.max(1, parseInt(process.env.ORDER_FORM_UNLINKED_JOB_ATTEMPTS || '3', 10)),
        backoff: {
          type: 'exponential',
          delay: Math.max(1000, parseInt(process.env.ORDER_FORM_UNLINKED_JOB_BACKOFF_MS || '5000', 10)),
        },
        removeOnComplete: { count: 2000 },
        removeOnFail: { count: 5000 },
      },
    });
  }
  return orderFormUnlinkedQueue;
}

async function enqueueProcessUnlinkedOrderForm(unlinkedId, log) {
  const q = getOrderFormUnlinkedQueue();
  const l = log || defaultLogger;
  const id = normalizeId(unlinkedId);
  const attempts = Math.max(1, parseInt(process.env.ORDER_FORM_UNLINKED_JOB_ATTEMPTS || '3', 10));
  const backoffMs = Math.max(1000, parseInt(process.env.ORDER_FORM_UNLINKED_JOB_BACKOFF_MS || '5000', 10));
  const job = await q.add(
    'process-unlinked',
    enrichJobData({ unlinkedId: id }),
    {
      jobId: `order-form-unlinked-${id}`,
      attempts,
      backoff: { type: 'exponential', delay: backoffMs },
    }
  );
  l.info('order form unlinked job enqueued', {
    queue: QUEUE_NAME,
    jobId: job.id,
    unlinkedId: id,
    redis: getRedisConnectionLogHint(),
  });
  return job;
}

function runProcessUnlinkedInline(unlinkedId, log) {
  const orderFormRequestService = require('../modules/order-form-requests/order-form-request.service');
  const l = log || defaultLogger;
  setImmediate(() => {
    orderFormRequestService.processUnlinkedOrderFormJob(normalizeId(unlinkedId)).catch((e) => {
      l.error('order form unlinked inline process failed', {
        unlinkedId: normalizeId(unlinkedId),
        message: e?.message || e,
        stack: e?.stack,
      });
    });
  });
}

/**
 * After persisting `order_form_unlinked`, run worker or inline fallback.
 */
function scheduleProcessUnlinkedOrderForm(unlinkedId, log) {
  const l = log || defaultLogger;
  const enqueue = shouldEnqueueOrderFormUnlinkedJobs();
  l.info('order form unlinked: scheduling process', {
    unlinkedId: normalizeId(unlinkedId),
    delivery: enqueue ? 'bullmq' : 'inline',
    redis: getRedisConnectionLogHint(),
  });
  if (!enqueue) {
    runProcessUnlinkedInline(unlinkedId, l);
    return Promise.resolve();
  }
  return enqueueProcessUnlinkedOrderForm(unlinkedId, l).catch((err) => {
    l.error('Failed to enqueue order form unlinked job', {
      unlinkedId: normalizeId(unlinkedId),
      err: err?.message || err,
      redis: getRedisConnectionLogHint(),
    });
    const fallbackOff =
      String(process.env.ORDER_FORM_UNLINKED_QUEUE_FALLBACK_INLINE || 'true').toLowerCase() ===
      'false';
    if (!fallbackOff) {
      l.warn('order form unlinked: falling back to inline after enqueue failure', {
        unlinkedId: normalizeId(unlinkedId),
      });
      runProcessUnlinkedInline(unlinkedId, l);
    }
  });
}

module.exports = {
  QUEUE_NAME,
  getOrderFormUnlinkedQueue,
  enqueueProcessUnlinkedOrderForm,
  scheduleProcessUnlinkedOrderForm,
  shouldEnqueueOrderFormUnlinkedJobs,
  isOrderFormUnlinkedWorkerExplicitlyDisabled,
};
