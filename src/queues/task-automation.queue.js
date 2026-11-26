const { normalizeId } = require('../shared/utils/id.util.js');
const { Queue } = require('bullmq');
const { getBullmqConnection } = require('./redis.connection');
const { enrichJobData } = require('../logger/request-context');
const { recordJobCreated } = require('../infrastructure/observability/job-log.util');

const QUEUE_NAME = 'taskAutomation';

let taskAutomationQueue;

function getTaskAutomationQueue() {
  if (!taskAutomationQueue) {
    taskAutomationQueue = new Queue(QUEUE_NAME, {
      connection: getBullmqConnection(),
      defaultJobOptions: {
        attempts: Math.max(1, parseInt(process.env.TASK_AUTOMATION_JOB_ATTEMPTS || '5', 10)),
        backoff: {
          type: 'exponential',
          delay: Math.max(1000, parseInt(process.env.TASK_AUTOMATION_JOB_BACKOFF_MS || '5000', 10)),
        },
        removeOnComplete: { count: Math.max(100, parseInt(process.env.TASK_AUTOMATION_REMOVE_ON_COMPLETE || '5000', 10)) },
        removeOnFail: { count: Math.max(100, parseInt(process.env.TASK_AUTOMATION_REMOVE_ON_FAIL || '20000', 10)) },
      },
    });
  }
  return taskAutomationQueue;
}

async function enqueueTaskAutomationCreate(payload, delayMs) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const safeDelay = Math.max(0, Number(delayMs) || 0);
  const ruleId = normalizeId(p.ruleId);
  const orderServiceId = normalizeId(p.orderServiceId);
  const orderServiceStageId = normalizeId(p.orderServiceStageId);
  const jobId = `task-auto-create-r${ruleId}-os${orderServiceId}-st${orderServiceStageId}-${Date.now()}`;

  return getTaskAutomationQueue().add(
    'create-task',
    enrichJobData(p),
    {
      delay: safeDelay,
      jobId,
    }
  ).then((job) => {
    recordJobCreated(QUEUE_NAME, job);
    return job;
  });
}

module.exports = {
  QUEUE_NAME,
  getTaskAutomationQueue,
  enqueueTaskAutomationCreate,
};
