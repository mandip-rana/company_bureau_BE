const cron = require('node-cron');
const logger = require('../infrastructure/logger/logger');
const readymadeCompanyService = require('../modules/readymade-companies/readymade-company.service');

/** Every 15 minutes UTC — RESERVED rows auto-revert to AVAILABLE after 24h (see migration 115). */
const SCHEDULE = '*/15 * * * *';
let task = null;

function isEnabled() {
  return String(process.env.ENABLE_CRON || '').toLowerCase() === 'true';
}

async function run() {
  try {
    const result = await readymadeCompanyService.expireStaleReservedReadymadeInventory();
    if ((result?.expiredCount || 0) > 0) {
      logger.info('ReadymadeReservedExpiryCron reverted RESERVED inventory to AVAILABLE', result);
    }
    return result;
  } catch (err) {
    logger.error('ReadymadeReservedExpiryCron failed', {
      message: err.message,
      stack: err.stack,
    });
    return { expiredCount: 0, error: err.message };
  }
}

function start() {
  if (!isEnabled()) return;
  if (task) return;
  task = cron.schedule(SCHEDULE, run, { timezone: 'UTC' });
  logger.info('Readymade RESERVED → AVAILABLE expiry cron started (every 15 min UTC)');
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run };
