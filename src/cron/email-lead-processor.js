/**
 * When ENABLE_CRON=true:
 * 1. Fetch cron (every 2 min): SYSTEM mailbox only; saves to incoming_emails.
 * 2. Incoming-to-lead cron (every 6 min): unprocessed incoming_emails -> enquiry + lead
 *    (only when ENABLE_EMAIL_LEAD_AUTO_CREATE=true).
 * 3. Staff mail fetcher (every 4 min): PERSONAL/SHARED mailboxes from outlook_mailboxes; delegated token.
 * 4. Notification cleanup (daily): delete notifications older than 90 days.
 * Set ENABLE_CRON=false or omit to disable.
 */

const cron = require('node-cron');
const emailLeadService = require('../modules/leads/services/email-lead.service');
const staffMailFetcher = require('./staff-mail-fetcher');
const taskReminderService = require('../modules/tasks/services/task-reminder.service');
const notificationService = require('../modules/notifications/notification.service');
const outlookWebhookService = require('../integrations/outlook/outlook-webhook.service');
const logger = require('../infrastructure/logger/logger');

const FETCH_CRON_SCHEDULE = '*/2 * * * *';
const INCOMING_TO_LEAD_CRON_SCHEDULE = '*/6 * * * *';
const STAFF_MAIL_FETCH_SCHEDULE = '*/4 * * * *';
const TASK_REMINDER_SCHEDULE = '*/10 * * * *';
const NOTIFICATION_CLEANUP_SCHEDULE = '0 2 * * *'; // 02:00 UTC daily
const NOTIFICATION_CLEANUP_DAYS = 90;
const WEBHOOK_RENEW_SCHEDULE = '0 5 * * *'; // 05:00 UTC daily

const isEnabled = () => String(process.env.ENABLE_CRON || '').toLowerCase() === 'true';
const isEmailLeadAutoCreateEnabled = () => emailLeadService.isEmailLeadAutoCreateEnabled();
const isWebhookEnabled = () =>
  String(process.env.ENABLE_OUTLOOK_WEBHOOKS || '').toLowerCase() === 'true';

let fetchTask = null;
let incomingToLeadTask = null;
let staffMailFetchTask = null;
let taskReminderTask = null;
let notificationCleanupTask = null;
let webhookRenewTask = null;

function runFetch() {
  return emailLeadService
    .runFetchEmailsToIncomingCycle()
    .then((result) => {
      if (result.ran && (result.saved > 0 || result.skipped > 0)) {
        logger.info('EmailFetchCron result', result);
      }
      return result;
    })
    .catch((err) => {
      logger.error('EmailFetchCron run failed', { error: err.message, stack: err.stack });
      throw err;
    });
}

function runIncomingToLead() {
  return emailLeadService
    .runIncomingToEnquiryLeadCycle()
    .then((result) => {
      if (result.ran && (result.processed > 0 || result.skipped > 0 || result.errors > 0)) {
        logger.info('IncomingToLeadCron result', result);
      }
      return result;
    })
    .catch((err) => {
      logger.error('IncomingToLeadCron run failed', { error: err.message, stack: err.stack });
      throw err;
    });
}

function runStaffMailFetch() {
  return staffMailFetcher
    .run()
    .then((result) => {
      if (
        result.ran &&
        (result.saved > 0 || result.skipped > 0 || result.errors > 0 || result.mailboxes > 0)
      ) {
        logger.info('StaffMailFetcher result', result);
      }
      return result;
    })
    .catch((err) => {
      logger.error('StaffMailFetcher run failed', { error: err.message, stack: err.stack });
      return { ran: false, error: err.message };
    });
}

function runTaskReminders() {
  return taskReminderService
    .runDueReminders()
    .then((result) => {
      if (result.ran) {
        logger.info('TaskReminderCron ran', {
          sent: result.sent ?? 0,
          failed: result.failed ?? 0,
          skipped: result.skipped ?? 0,
        });
      } else {
        logger.warn('TaskReminderCron did not run', { error: result.error });
      }
      return result;
    })
    .catch((err) => {
      logger.error('TaskReminderCron run failed', { error: err.message, stack: err.stack });
      return { ran: false, error: err.message };
    });
}

function runNotificationCleanup() {
  return notificationService
    .cleanupOlderThanDays(NOTIFICATION_CLEANUP_DAYS)
    .then((result) => {
      if (result.deleted > 0) {
        logger.info('NotificationCleanupCron ran', {
          deleted: result.deleted,
          olderThanDays: result.olderThanDays,
        });
      }
      return result;
    })
    .catch((err) => {
      logger.error('NotificationCleanupCron run failed', { error: err.message, stack: err.stack });
      return { deleted: 0, error: err.message };
    });
}

function start() {
  if (!isEnabled()) {
    logger.info('Email crons disabled', {
      reason: 'ENABLE_CRON is not true',
      hint: 'Set ENABLE_CRON=true in .env to enable',
    });
    return;
  }
  fetchTask = cron.schedule(FETCH_CRON_SCHEDULE, runFetch, { scheduled: true, timezone: 'UTC' });
  if (isEmailLeadAutoCreateEnabled()) {
    incomingToLeadTask = cron.schedule(INCOMING_TO_LEAD_CRON_SCHEDULE, runIncomingToLead, {
      scheduled: true,
      timezone: 'UTC',
    });
  } else {
    logger.info('Incoming-to-lead cron not scheduled', {
      reason: 'ENABLE_EMAIL_LEAD_AUTO_CREATE is not true',
      hint: 'Set ENABLE_EMAIL_LEAD_AUTO_CREATE=true in .env to create leads from SYSTEM emails',
    });
  }
  staffMailFetchTask = cron.schedule(STAFF_MAIL_FETCH_SCHEDULE, runStaffMailFetch, {
    scheduled: true,
    timezone: 'UTC',
  });
  taskReminderTask = cron.schedule(TASK_REMINDER_SCHEDULE, runTaskReminders, {
    scheduled: true,
    timezone: 'UTC',
  });
  notificationCleanupTask = cron.schedule(NOTIFICATION_CLEANUP_SCHEDULE, runNotificationCleanup, {
    scheduled: true,
    timezone: 'UTC',
  });
  if (isWebhookEnabled()) {
    webhookRenewTask = cron.schedule(
      WEBHOOK_RENEW_SCHEDULE,
      () => {
        outlookWebhookService
          .renewSubscriptionsForActiveMailboxes()
          .then((r) => logger.info('Outlook webhook subscription renew', r))
          .catch((err) =>
            logger.error('Outlook webhook subscription renew failed', { error: err.message })
          );
      },
      { scheduled: true, timezone: 'UTC' }
    );
  }
  logger.info('Email crons scheduled', {
    fetch: 'every 2 minutes (SYSTEM)',
    incomingToLead: isEmailLeadAutoCreateEnabled()
      ? 'every 6 minutes'
      : 'disabled (ENABLE_EMAIL_LEAD_AUTO_CREATE)',
    staffMailFetch: 'every 4 minutes',
    taskReminders: 'every 10 minutes',
    notificationCleanup: `daily at 02:00 UTC (older than ${NOTIFICATION_CLEANUP_DAYS} days)`,
    outlookWebhooks: isWebhookEnabled() ? 'subscription renew daily 05:00 UTC' : 'disabled',
  });
}

function stop() {
  if (fetchTask) {
    fetchTask.stop();
    fetchTask = null;
  }
  if (incomingToLeadTask) {
    incomingToLeadTask.stop();
    incomingToLeadTask = null;
  }
  if (staffMailFetchTask) {
    staffMailFetchTask.stop();
    staffMailFetchTask = null;
  }
  if (taskReminderTask) {
    taskReminderTask.stop();
    taskReminderTask = null;
  }
  if (notificationCleanupTask) {
    notificationCleanupTask.stop();
    notificationCleanupTask = null;
  }
  if (webhookRenewTask) {
    webhookRenewTask.stop();
    webhookRenewTask = null;
  }
  logger.info('Email crons stopped');
}

function triggerNow() {
  return Promise.all([
    runFetch(),
    runIncomingToLead(),
    runStaffMailFetch(),
    runTaskReminders(),
    runNotificationCleanup(),
  ]);
}

module.exports = {
  start,
  stop,
  run: triggerNow,
  isEnabled,
  isEmailLeadAutoCreateEnabled,
};
