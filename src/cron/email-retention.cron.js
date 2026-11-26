/**
 * GDPR retention: trim/purge email snapshots by age. Metadata + Graph refs kept.
 */

const cron = require('node-cron');
const { pool } = require('../config/database');
const incomingEmailRepo = require('../database/repositories/incoming-email.repository');
const logger = require('../infrastructure/logger/logger');

const SCHEDULE = '0 3 * * 0'; // Weekly Sunday 03:00 UTC
const SNAPSHOT_TRIM_MONTHS = parseInt(process.env.EMAIL_RETENTION_SNAPSHOT_MONTHS || '6', 10);
const SNAPSHOT_PURGE_MONTHS = parseInt(process.env.EMAIL_RETENTION_PURGE_MONTHS || '12', 10);

let task = null;

function isEnabled() {
  return String(process.env.ENABLE_EMAIL_RETENTION_CRON || 'true').toLowerCase() !== 'false';
}

async function run() {
  const client = await pool.connect();
  try {
    const result = await incomingEmailRepo.applyRetentionPass(client, {
      snapshotMonths: SNAPSHOT_TRIM_MONTHS,
      purgeSnapshotMonths: SNAPSHOT_PURGE_MONTHS,
    });
    logger.info('EmailRetentionCron completed', result);
    return result;
  } finally {
    client.release();
  }
}

function start() {
  if (!isEnabled()) {
    logger.info('EmailRetentionCron disabled');
    return;
  }
  if (task) return;
  task = cron.schedule(SCHEDULE, () => {
    run().catch((err) => logger.error('EmailRetentionCron failed', { error: err.message }));
  });
  logger.info('EmailRetentionCron scheduled', { schedule: SCHEDULE });
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run, isEnabled };
