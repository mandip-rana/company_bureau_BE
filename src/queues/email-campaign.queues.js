const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../shared/utils/id.util.js');
const { Queue } = require('bullmq');
const { getBullmqConnection } = require('./redis.connection');
const { enrichJobData } = require('../logger/request-context');

const SEND_THROTTLE_MS = parseInt(process.env.EMAIL_CAMPAIGN_SEND_DELAY_MS || '200', 10);

let campaignProcessQueue;
let emailSendQueue;

function getCampaignProcessQueue() {
  if (!campaignProcessQueue) {
    campaignProcessQueue = new Queue('emailCampaignProcess', { connection: getBullmqConnection() });
  }
  return campaignProcessQueue;
}

function getEmailSendQueue() {
  if (!emailSendQueue) {
    emailSendQueue = new Queue('emailCampaignSend', { connection: getBullmqConnection() });
  }
  return emailSendQueue;
}

async function enqueueProcessCampaign(campaignId) {
  return getCampaignProcessQueue().add(
    'process-campaign',
    enrichJobData({ campaignId: normalizeId(campaignId) }),
    {
      jobId: `process-campaign-${campaignId}`,
      removeOnComplete: 500,
      removeOnFail: 200,
    }
  );
}

async function enqueueSendEmail({ logId, campaignId }, delayMs = 0) {
  return getEmailSendQueue().add(
    'send-email',
    enrichJobData({ logId: normalizeId(logId), campaignId: normalizeId(campaignId) }),
    {
      jobId: `send-email-${logId}`,
      delay: Math.max(0, delayMs),
      attempts: Math.max(1, parseInt(process.env.EMAIL_CAMPAIGN_MAX_LOG_RETRIES || process.env.EMAIL_CAMPAIGN_SEND_ATTEMPTS || '3', 10)),
      backoff: { type: 'exponential', delay: Math.max(1000, parseInt(process.env.EMAIL_CAMPAIGN_SEND_BACKOFF_MS || '5000', 10)) },
      removeOnComplete: 1000,
      removeOnFail: 500,
    }
  );
}

function getSendThrottleMs() {
  return SEND_THROTTLE_MS;
}

module.exports = {
  getCampaignProcessQueue,
  getEmailSendQueue,
  enqueueProcessCampaign,
  enqueueSendEmail,
  getSendThrottleMs,
  getBullmqConnection,
};
