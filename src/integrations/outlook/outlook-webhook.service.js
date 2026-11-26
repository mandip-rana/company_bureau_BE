/**
 * Microsoft Graph mail change notifications (webhooks) + lightweight persist.
 */

const crypto = require('crypto');
const { pool } = require('../../config/database');
const outlookOAuthService = require('../../modules/email/outlook-oauth.service');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const outlookService = require('./outlook.service');
const outlookEmailConfig = require('../../config/outlook-email.config');
const emailInboundSync = require('../../modules/email/services/email-inbound-sync.service');
const graphSubRepo = require('../../database/repositories/graph-mail-subscription.repository');
const logger = require('../../infrastructure/logger/logger');

const WEBHOOK_PATH = '/api/v1/outlook/webhooks/graph';
const MAX_SUBSCRIPTION_MINUTES = 4230; // under Graph 4230 min max for mail

function getWebhookUrl() {
  const base = (process.env.OUTLOOK_WEBHOOK_BASE_URL || process.env.API_PUBLIC_URL || '').replace(
    /\/$/,
    ''
  );
  if (!base) return null;
  return `${base}${WEBHOOK_PATH}`;
}

function buildClientState(mailboxEmail) {
  const secret = process.env.OUTLOOK_WEBHOOK_CLIENT_STATE_SECRET || process.env.OUTLOOK_CLIENT_SECRET || 'crm';
  return crypto.createHmac('sha256', secret).update(mailboxEmail).digest('hex').slice(0, 128);
}

async function createInboxSubscription(accessToken, mailboxEmail, mailboxType) {
  const notificationUrl = getWebhookUrl();
  if (!notificationUrl) {
    throw Object.assign(new Error('OUTLOOK_WEBHOOK_BASE_URL or API_PUBLIC_URL is not set'), {
      statusCode: 503,
    });
  }
  const expires = new Date(Date.now() + MAX_SUBSCRIPTION_MINUTES * 60 * 1000).toISOString();
  const resource = `/users/${encodeURIComponent(mailboxEmail)}/mailFolders('Inbox')/messages`;
  const clientState = buildClientState(mailboxEmail);
  const body = {
    changeType: 'created',
    notificationUrl,
    resource,
    expirationDateTime: expires,
    clientState,
  };
  const sub = await outlookService.createSubscriptionWithToken(accessToken, body);
  const client = await pool.connect();
  try {
    await graphSubRepo.upsert(client, {
      mailboxEmail,
      mailboxType,
      graphSubscriptionId: sub.id,
      resourcePath: resource,
      clientState,
      expiresAt: sub.expirationDateTime || expires,
    });
  } finally {
    client.release();
  }
  return sub;
}

async function renewSubscriptionsForActiveMailboxes() {
  const notificationUrl = getWebhookUrl();
  if (!notificationUrl) {
    logger.warn('Outlook webhook renew skipped: no public webhook URL configured');
    return { renewed: 0 };
  }
  const client = await pool.connect();
  let renewed = 0;
  try {
    const mailboxes = await outlookMailboxRepo.findAllActiveWithToken(client);
    for (const mb of mailboxes) {
      const mailboxEmail = mb.mailbox_email || mb.mailboxEmail;
      const refreshToken = mb.refresh_token;
      if (!mailboxEmail || !refreshToken) continue;
      try {
        const refreshed = await outlookOAuthService.refreshAccessToken(mailboxEmail, refreshToken);
        if (!refreshed?.accessToken) continue;
        await createInboxSubscription(
          refreshed.accessToken,
          mailboxEmail,
          (mb.mailbox_type || 'PERSONAL').toUpperCase()
        );
        renewed++;
      } catch (err) {
        logger.warn('Outlook subscription renew failed', {
          mailbox: '***',
          error: err.message,
        });
      }
    }
  } finally {
    client.release();
  }
  return { renewed };
}

async function processNotificationPayload(payload) {
  const values = Array.isArray(payload?.value) ? payload.value : [];
  for (const item of values) {
    const clientState = item.clientState;
    const resource = item.resource || '';
    const messageId = item.resourceData?.id;
    if (!messageId) continue;

    const client = await pool.connect();
    try {
      let mailboxEmail = null;
      const match = resource.match(/users\/([^/]+)\//i);
      if (match) mailboxEmail = decodeURIComponent(match[1]);

      if (!mailboxEmail) continue;
      const expected = buildClientState(mailboxEmail);
      if (clientState && clientState !== expected) {
        logger.warn('Outlook webhook clientState mismatch', { mailbox: '***' });
        continue;
      }

      const mb = await outlookMailboxRepo.findByEmail(client, mailboxEmail);
      if (!mb?.refresh_token) continue;
      const refreshed = await outlookOAuthService.refreshAccessToken(
        mailboxEmail,
        mb.refresh_token
      );
      if (!refreshed?.accessToken) continue;

      const fetchMessage = outlookEmailConfig.isMetadataOnlyStorage()
        ? outlookService.getMessageMetadataWithToken
        : outlookService.getMessageWithToken;
      const msg = await fetchMessage(refreshed.accessToken, mailboxEmail, messageId);
      const graphShape = {
        id: msg.id,
        subject: msg.subject,
        from: msg.from
          ? { emailAddress: { name: msg.from.name, address: msg.from.address } }
          : null,
        toRecipients: msg.toRecipients,
        receivedDateTime: msg.receivedDateTime,
        conversationId: msg.conversationId,
        body: msg.body,
        bodyPreview: msg.bodyPreview,
        hasAttachments: msg.hasAttachments,
      };

      await client.query('BEGIN');
      await emailInboundSync.persistInboundGraphMessage(client, graphShape, {
        mailboxEmail,
        mailboxType: (mb.mailbox_type || 'PERSONAL').toUpperCase(),
        isSystemGenerated: false,
        parseLead: false,
        accessToken: refreshed.accessToken,
      });
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      logger.error('Outlook webhook message processing failed', { error: err.message });
    } finally {
      client.release();
    }
  }
}

module.exports = {
  getWebhookUrl,
  createInboxSubscription,
  renewSubscriptionsForActiveMailboxes,
  processNotificationPayload,
  WEBHOOK_PATH,
};
