/**
 * BullMQ consumer for token-less order form rows (`order_form_unlinked`).
 * Start with the API (default) or set ENABLE_ORDER_FORM_UNLINKED_WORKER=false on API-only hosts
 * and ORDER_FORM_UNLINKED_REMOTE_WORKER=true to enqueue for another process.
 */
const { Worker } = require('bullmq');
const { getBullmqConnection } = require('../queues/redis.connection');
const { isOrderFormUnlinkedWorkerExplicitlyDisabled } = require('../queues/order-form-unlinked.queue');
const orderFormRequestService = require('../modules/order-form-requests/order-form-request.service');
const logger = require('../infrastructure/logger/logger');
const { attachWorkerJobLogging } = require('../infrastructure/observability/job-log.util');
const { runWithJobContext } = require('../logger/request-context');

const connection = getBullmqConnection();

let worker;

function startOrderFormUnlinkedWorker() {
  if (worker) return;
  if (isOrderFormUnlinkedWorkerExplicitlyDisabled()) {
    logger.info('Order form unlinked worker not started (ENABLE_ORDER_FORM_UNLINKED_WORKER is false)');
    return;
  }

  worker = new Worker(
    'orderFormUnlinked',
    async (job) => {
      return runWithJobContext(job, async () => {
        if (job.name === 'process-unlinked') {
          return orderFormRequestService.processUnlinkedOrderFormJob(job.data.unlinkedId);
        }
        return null;
      });
    },
    {
      connection,
      concurrency: Math.max(1, parseInt(process.env.ORDER_FORM_UNLINKED_WORKER_CONCURRENCY || '2', 10)),
    }
  );

  orderFormRequestService
    .recoverStaleUnlinkedOrderForms(logger)
    .then((r) => {
      if (r?.recovered > 0) {
        logger.info('Recovered stale order_form_unlinked rows on worker start', r);
      }
    })
    .catch((e) => {
      logger.error('Stale order_form_unlinked recovery failed on worker start', {
        message: e?.message || e,
      });
    });

  attachWorkerJobLogging(worker, 'orderFormUnlinked');

  worker.on('failed', async (job, err) => {
    logger.error('orderFormUnlinked job failed', {
      jobId: job?.id,
      message: err?.message || err,
      attemptsMade: job?.attemptsMade,
    });
    const unlinkedId = job?.data?.unlinkedId;
    const maxAttempts = Math.max(1, parseInt(process.env.ORDER_FORM_UNLINKED_JOB_ATTEMPTS || '3', 10));
    if (!unlinkedId || !job || job.attemptsMade < maxAttempts) return;
    try {
      await orderFormRequestService.markUnlinkedFailed(
        unlinkedId,
        err?.message || 'Order form unlinked job failed after retries'
      );
    } catch (markErr) {
      logger.error('orderFormUnlinked: could not mark row failed after job exhaustion', {
        unlinkedId,
        message: markErr?.message || markErr,
      });
    }
  });
}

module.exports = { startOrderFormUnlinkedWorker };
