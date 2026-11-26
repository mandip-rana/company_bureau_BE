const { Worker } = require('bullmq');
const { getBullmqConnection, getRedisConnectionLogHint } = require('../queues/redis.connection');
const logger = require('../infrastructure/logger/logger');
const taskAutomationService = require('../modules/tasks/task-automation.service');
const { attachWorkerJobLogging } = require('../infrastructure/observability/job-log.util');
const { runWithJobContext } = require('../logger/request-context');

let worker;

function startTaskAutomationWorker() {
  if (worker) return;
  worker = new Worker(
    'taskAutomation',
    async (job) => {
      return runWithJobContext(job, async () => {
        if (job.name === 'create-task') {
          await taskAutomationService.runDelayedCreateJob(job.data || {});
        }
      });
    },
    {
      connection: getBullmqConnection(),
      concurrency: Math.max(1, parseInt(process.env.TASK_AUTOMATION_WORKER_CONCURRENCY || '5', 10)),
    }
  );

  attachWorkerJobLogging(worker, 'taskAutomation');

  worker.on('failed', (job, err) => {
    logger.error('Task automation worker job failed', {
      jobId: job?.id,
      name: job?.name,
      message: err?.message,
    });
  });

  logger.info('Task automation BullMQ worker started', { redis: getRedisConnectionLogHint() });
}

async function stopTaskAutomationWorker() {
  if (!worker) return;
  await worker.close();
  worker = null;
}

module.exports = {
  startTaskAutomationWorker,
  stopTaskAutomationWorker,
};
