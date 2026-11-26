const cron = require('node-cron');
const logger = require('../infrastructure/logger/logger');
const systemSettingsRepo = require('../database/repositories/system-settings.repository');
const emailCampaignService = require('../modules/email-campaigns/email-campaign.service');

const LOCK_KEY = 'email_campaign_schedule_cron_lock';
const LOCK_TTL_SEC = 120;

let task = null;

function start() {
  if (task) return;
  task = cron.schedule(
    '* * * * *',
    async () => {
      const got = await systemSettingsRepo.acquireLock(LOCK_KEY, LOCK_TTL_SEC);
      if (!got) return;
      try {
        const r = await emailCampaignService.enqueueDueScheduledCampaigns();
        if (r.enqueued > 0) {
          logger.info('Email campaign scheduler enqueued campaigns', r);
        }
      } catch (e) {
        logger.error('Email campaign scheduler failed', { message: e.message, stack: e.stack });
      } finally {
        await systemSettingsRepo.releaseLock(LOCK_KEY);
      }
    },
    { timezone: 'UTC' }
  );
  logger.info('Email campaign scheduler cron started (every minute)');
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop };
