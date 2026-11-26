/**
 * BullMQ workers for email campaigns (process-campaign + send-email).
 * Start with ENABLE_EMAIL_CAMPAIGN_WORKER=true (same process as API or separate PM2 app).
 */
const { Worker } = require('bullmq');
const { getBullmqConnection } = require('../queues/redis.connection');
const emailCampaignService = require('../modules/email-campaigns/email-campaign.service');
const logger = require('../infrastructure/logger/logger');
const { attachWorkerJobLogging } = require('../infrastructure/observability/job-log.util');
const { runWithJobContext } = require('../logger/request-context');

const connection = getBullmqConnection();

const sendLimiter = {
  max: Math.max(1, parseInt(process.env.EMAIL_CAMPAIGN_LIMITER_MAX || '5', 10)),
  duration: Math.max(100, parseInt(process.env.EMAIL_CAMPAIGN_LIMITER_DURATION_MS || '1000', 10)),
};

let processWorker;
let sendWorker;

function startEmailCampaignWorkers() {
  if (processWorker || sendWorker) return;

  processWorker = new Worker(
    'emailCampaignProcess',
    async (job) => {
      return runWithJobContext(job, async () => {
        if (job.name === 'process-campaign') {
          await emailCampaignService.runProcessCampaignJob(job.data.campaignId);
        }
      });
    },
    {
      connection,
      concurrency: parseInt(process.env.EMAIL_CAMPAIGN_PROCESS_CONCURRENCY || '2', 10),
      limiter: {
        max: Math.max(1, parseInt(process.env.EMAIL_CAMPAIGN_PROCESS_LIMITER_MAX || '10', 10)),
        duration: Math.max(100, parseInt(process.env.EMAIL_CAMPAIGN_PROCESS_LIMITER_DURATION_MS || '1000', 10)),
      },
    }
  );

  sendWorker = new Worker(
    'emailCampaignSend',
    async (job) => {
      return runWithJobContext(job, async () => {
        if (job.name === 'send-email') {
          await emailCampaignService.runSendEmailJob(
            { logId: job.data.logId, campaignId: job.data.campaignId },
            job
          );
        }
      });
    },
    {
      connection,
      concurrency: parseInt(process.env.EMAIL_CAMPAIGN_SEND_CONCURRENCY || '5', 10),
      limiter: sendLimiter,
    }
  );

  attachWorkerJobLogging(processWorker, 'emailCampaignProcess');
  attachWorkerJobLogging(sendWorker, 'emailCampaignSend');

  processWorker.on('failed', (job, err) => {
    logger.error('emailCampaignProcess job failed', { jobId: job?.id, message: err.message });
  });
  sendWorker.on('failed', (job, err) => {
    logger.error('emailCampaignSend job failed', { jobId: job?.id, message: err.message });
  });

  logger.info('Email campaign BullMQ workers started');
}

async function stopEmailCampaignWorkers() {
  const closers = [];
  if (processWorker) closers.push(processWorker.close());
  if (sendWorker) closers.push(sendWorker.close());
  processWorker = null;
  sendWorker = null;
  await Promise.all(closers);
}

module.exports = { startEmailCampaignWorkers, stopEmailCampaignWorkers };
