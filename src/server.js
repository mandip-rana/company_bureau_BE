require('dotenv').config();
require('./bootstrap/disable-console');
const http = require('http');
const app = require('./app');
const config = require('./config/env');
const { getAllowedOrigins } = require('./config/cors');
const logger = require('./infrastructure/logger/logger');
const { validateAmlProductionConfig } = require('./modules/aml/aml-production-config');
const emailLeadCron = require('./cron/email-lead-processor');
const emailRetentionCron = require('./cron/email-retention.cron');
const emailCampaignScheduler = require('./cron/email-campaign-scheduler');
const orderFormRequestExpiryCron = require('./cron/order-form-request-expiry');
const readymadeReservedExpiryCron = require('./cron/readymade-reserved-expiry');
const amlOnboardingReminderCron = require('./cron/aml-onboarding-reminder-cron');
const passwordResetOtpCleanupCron = require('./cron/password-reset-otp-cleanup.cron');
const orderServiceDocumentRetentionCron = require('./cron/order-service-document-retention.cron');
const fetchTranscriptsCron = require('./cron/fetchTranscripts');
const { Server } = require('socket.io');
const notificationSocket = require('./modules/notifications/notification.socket');
const paPortalNotificationSocket = require('./modules/pa-portal/pa-portal-notification.socket');
const emailSocket = require('./modules/email/email.socket');

const server = http.createServer(app);

const corsOrigins = getAllowedOrigins();
const io = new Server(server, {
  cors: {
    origin: corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
  },
});
notificationSocket.attach(io);
paPortalNotificationSocket.attach(io);
emailSocket.attach(io);

try {
  validateAmlProductionConfig();
} catch (e) {
  logger.error('AML production configuration failed', { message: e.message });
  process.exit(1);
}

server.listen(config.port, () => {
  logger.info(`Company Bureau CRM running on http://localhost:${config.port}`);
  try {
    const { isSwaggerEnabled, SWAGGER_MOUNT_PATH } = require('./docs/swagger/config');
    if (isSwaggerEnabled()) {
      logger.info(`Swagger API docs: http://localhost:${config.port}${SWAGGER_MOUNT_PATH}`);
    }
  } catch (_) {
    /* swagger optional */
  }
  emailLeadCron.start();
  emailRetentionCron.start();
  passwordResetOtpCleanupCron.start();
  orderServiceDocumentRetentionCron.start();
  orderFormRequestExpiryCron.start();
  readymadeReservedExpiryCron.start();
  amlOnboardingReminderCron.start();
  if (String(process.env.ENABLE_3CX_TRANSCRIPT_CRON || '').toLowerCase() === 'true') {
    fetchTranscriptsCron.start();
    logger.info('3CX transcript sync cron started (every 15 minutes)');
  }
  if (String(process.env.ENABLE_EMAIL_CAMPAIGN_CRON || '').toLowerCase() === 'true') {
    emailCampaignScheduler.start();
  }
  if (String(process.env.ENABLE_EMAIL_CAMPAIGN_WORKER || '').toLowerCase() === 'true') {
    try {
      const { startEmailCampaignWorkers } = require('./workers/email-campaign.worker');
      startEmailCampaignWorkers();
    } catch (e) {
      logger.error('Failed to start email campaign workers', { message: e.message });
    }
  }
  // AML queue jobs (ensure-profile) only run when a Worker is connected to Redis.
  // Default ON so submit → profile sync works without extra env; set ENABLE_AML_WORKER=false on API-only hosts.
  // If false, either set AML_REMOTE_WORKER=true (enqueue for a separate worker) or post-submit AML runs inline — see aml.queue.js.
  const { isAmlWorkerExplicitlyDisabled } = require('./config/aml-worker.env');
  if (!isAmlWorkerExplicitlyDisabled()) {
    try {
      const { startAmlWorker } = require('./workers/aml.worker');
      startAmlWorker();
    } catch (e) {
      logger.error('Failed to start AML worker', { message: e.message });
    }
  }
  try {
    const { startOrderFormUnlinkedWorker } = require('./workers/order-form-unlinked.worker');
    startOrderFormUnlinkedWorker();
    const orderFormRequestService = require('./modules/order-form-requests/order-form-request.service');
    orderFormRequestService
      .recoverStaleUnlinkedOrderForms(logger)
      .then((r) => {
        if (r?.recovered > 0) {
          logger.info('Recovered stale order_form_unlinked rows on API start', r);
        }
      })
      .catch((e) => {
        logger.error('Stale order_form_unlinked recovery failed on API start', {
          message: e.message,
        });
      });
  } catch (e) {
    logger.error('Failed to start order form unlinked worker', { message: e.message });
  }
  const taskAutomationWorkerDisabled =
    String(process.env.ENABLE_TASK_AUTOMATION_WORKER || '').toLowerCase() === 'false';
  if (!taskAutomationWorkerDisabled) {
    try {
      const { startTaskAutomationWorker } = require('./workers/task-automation.worker');
      startTaskAutomationWorker();
    } catch (e) {
      logger.error('Failed to start task automation worker', { message: e.message });
    }
  }
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', {
    error: reason?.message || String(reason),
    stack: reason?.stack,
  });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception', {
    error: err?.message || String(err),
    stack: err?.stack,
  });
  process.exit(1);
});

process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down');
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down');
  server.close(() => process.exit(0));
});