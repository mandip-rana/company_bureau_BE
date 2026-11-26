/**
 * Nightly cleanup of expired forgot-password OTP rows.
 * Matches other CRM maintenance crons (email retention, notification cleanup).
 */

const cron = require('node-cron');
const passwordResetOtpRepo = require('../database/repositories/password-reset-otp.repository');
const paPasswordResetOtpRepo = require('../database/repositories/pa-password-reset-otp.repository');
const logger = require('../infrastructure/logger/logger');

const SCHEDULE = process.env.PASSWORD_RESET_OTP_CLEANUP_CRON_SCHEDULE || '0 3 * * *'; // 03:00 UTC daily
const RETENTION_DAYS = parseInt(process.env.PASSWORD_RESET_OTP_RETENTION_DAYS || '7', 10);

let task = null;

function isEnabled() {
  return String(process.env.ENABLE_PASSWORD_RESET_OTP_CLEANUP_CRON || 'true').toLowerCase() !== 'false';
}

async function run() {
  const [crmDeleted, paDeleted] = await Promise.all([
    passwordResetOtpRepo.deleteExpiredOlderThanDays(RETENTION_DAYS),
    paPasswordResetOtpRepo.deleteExpiredOlderThanDays(RETENTION_DAYS),
  ]);
  const deletedCount = crmDeleted + paDeleted;
  if (deletedCount > 0) {
    logger.info('PasswordResetOtpCleanupCron completed', {
      deletedCount,
      crmDeleted,
      paDeleted,
      retentionDays: RETENTION_DAYS,
    });
  }
  return { deletedCount, crmDeleted, paDeleted, retentionDays: RETENTION_DAYS };
}

function start() {
  if (!isEnabled()) {
    logger.info('PasswordResetOtpCleanupCron disabled');
    return;
  }
  if (task) return;
  task = cron.schedule(
    SCHEDULE,
    () => {
      run().catch((err) =>
        logger.error('PasswordResetOtpCleanupCron failed', { error: err.message, stack: err.stack })
      );
    },
    { timezone: 'UTC' }
  );
  logger.info('PasswordResetOtpCleanupCron scheduled', {
    schedule: SCHEDULE,
    retentionDays: RETENTION_DAYS,
  });
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run, isEnabled };
