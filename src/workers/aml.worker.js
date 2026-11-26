const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../shared/utils/id.util.js');
/**
 * BullMQ worker for AML orchestration (ensure-profile).
 * Started from server.js by default (same Redis as the queue). Set ENABLE_AML_WORKER=false to disable in this process.
 */
const { Worker } = require('bullmq');
const { getBullmqConnection, getRedisConnectionLogHint } = require('../queues/redis.connection');
const amlOrchestration = require('../modules/aml/aml-orchestration.service');
const logger = require('../infrastructure/logger/logger');
const { attachWorkerJobLogging } = require('../infrastructure/observability/job-log.util');
const { runWithJobContext } = require('../logger/request-context');

let amlWorker;

function startAmlWorker() {
  if (amlWorker) return;

  const connection = getBullmqConnection();

  amlWorker = new Worker(
    'amlOrchestration',
    async (job) => {
      return runWithJobContext(job, async () => {
        if (job.name === 'ensure-profile') {
          const { clientId, context } = job.data;
          await amlOrchestration.ensureAmlProfileForClient(normalizeId(clientId), context || {});
        }
      });
    },
    {
      connection,
      concurrency: Math.max(1, parseInt(process.env.AML_WORKER_CONCURRENCY || '3', 10)),
    }
  );

  attachWorkerJobLogging(amlWorker, 'amlOrchestration');

  amlWorker.on('failed', (job, err) => {
    const attempts = job?.opts?.attempts ?? 1;
    const made = job?.attemptsMade ?? 0;
    const exhausted = made >= attempts;
    if (exhausted) {
      logger.error('AML job dead-lettered (retries exhausted)', {
        jobId: job?.id,
        clientId: job?.data?.clientId,
        attemptsMade: made,
        message: err?.message,
      });
    } else {
      logger.warn('AML job failed, will retry', {
        jobId: job?.id,
        clientId: job?.data?.clientId,
        attemptsMade: made,
        message: err?.message,
      });
    }
  });

  logger.info('AML BullMQ worker started', { redis: getRedisConnectionLogHint() });
}

async function stopAmlWorker() {
  if (!amlWorker) return;
  await amlWorker.close();
  amlWorker = null;
}

module.exports = { startAmlWorker, stopAmlWorker };
