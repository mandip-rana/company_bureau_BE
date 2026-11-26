const outlookWebhookService = require('./outlook-webhook.service');
const logger = require('../../infrastructure/logger/logger');

/**
 * POST/GET /api/v1/outlook/webhooks/graph
 * Graph validation handshake + change notifications.
 */
async function handleGraphWebhook(req, res) {
  const validationToken = req.query.validationToken;
  if (validationToken) {
    return res.status(200).type('text/plain').send(String(validationToken));
  }

  res.status(202).json({ received: true });

  const payload = req.body;
  if (!payload) return;

  void outlookWebhookService.processNotificationPayload(payload).catch((err) => {
    logger.error('Outlook webhook async processing failed', { error: err.message });
  });
}

module.exports = {
  handleGraphWebhook,
};
