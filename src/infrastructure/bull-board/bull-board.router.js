/**
 * Bull Board UI for BullMQ — job inspection, retries, failed queue (CRM ops).
 * Enable: BULL_BOARD_ENABLED=true
 * No auth on this path: anyone who can reach the server can use the dashboard when enabled.
 * Do not enable on public internet without a reverse-proxy ACL, VPN, or similar.
 */
const { createBullBoard } = require('@bull-board/api');
const { BullMQAdapter } = require('@bull-board/api/bullMQAdapter');
const { ExpressAdapter } = require('@bull-board/express');
const { getAmlQueue } = require('../../queues/aml.queue');
const { getCampaignProcessQueue, getEmailSendQueue } = require('../../queues/email-campaign.queues');
const { getOrderFormUnlinkedQueue } = require('../../queues/order-form-unlinked.queue');
const { getTaskAutomationQueue } = require('../../queues/task-automation.queue');
const logger = require('../logger/logger');

const MOUNT_PATH = '/admin/queues';

function isBullBoardEnabled() {
  return String(process.env.BULL_BOARD_ENABLED || '').toLowerCase() === 'true';
}

function buildBullBoardRouter() {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(`/api/v1${MOUNT_PATH}`);

  createBullBoard({
    queues: [
      new BullMQAdapter(getAmlQueue()),
      new BullMQAdapter(getCampaignProcessQueue()),
      new BullMQAdapter(getEmailSendQueue()),
      new BullMQAdapter(getOrderFormUnlinkedQueue()),
      new BullMQAdapter(getTaskAutomationQueue()),
    ],
    serverAdapter,
    options: {
      uiConfig: {
        boardTitle: 'Company Bureau CRM — BullMQ',
      },
    },
  });

  return serverAdapter.getRouter();
}

let cachedRouter;

function getBullBoardRouter() {
  if (!isBullBoardEnabled()) return null;
  if (!cachedRouter) {
    try {
      cachedRouter = buildBullBoardRouter();
      logger.info('Bull Board mounted', { path: `/api/v1${MOUNT_PATH}` });
    } catch (e) {
      logger.error('Bull Board failed to initialize', { message: e.message });
      throw e;
    }
  }
  return cachedRouter;
}

module.exports = {
  isBullBoardEnabled,
  getBullBoardRouter,
  BULL_BOARD_MOUNT_PATH: MOUNT_PATH,
};
