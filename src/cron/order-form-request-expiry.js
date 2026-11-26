const cron = require('node-cron');
const logger = require('../infrastructure/logger/logger');
const orderFormRequestService = require('../modules/order-form-requests/order-form-request.service');

const SCHEDULE = '0 * * * *'; // hourly
let task = null;

function isEnabled() {
  return String(process.env.ENABLE_CRON || '').toLowerCase() === 'true';
}

async function run() {
  try {
    const result = await orderFormRequestService.expireDueOrderFormRequests();
    if ((result?.expiredCount || 0) > 0) {
      logger.info('OrderFormRequestExpiryCron expired tokens', result);
    }
    return result;
  } catch (err) {
    logger.error('OrderFormRequestExpiryCron failed', {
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
  logger.info('Order form request expiry cron started (hourly)');
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run };
