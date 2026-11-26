/**
 * Map Microsoft Graph message objects → incoming_emails insert shape (hybrid snapshot model).
 */

const emailBodySnapshot = require('./email-body-snapshot.service');
const emailParserService = require('../../leads/services/email-parser.service');
const outlookEmailConfig = require('../../../config/outlook-email.config');

function getBodyContent(msg) {
  const b = msg.body;
  if (!b) return msg.bodyPreview || '';
  return typeof b === 'string' ? b : b.content || '';
}

function extractToEmails(msg) {
  const list = [];
  const push = (addr) => {
    if (addr && typeof addr === 'string' && addr.trim()) list.push(addr.trim().toLowerCase());
  };
  if (Array.isArray(msg.toRecipients)) {
    for (const r of msg.toRecipients) {
      push(r?.emailAddress?.address);
    }
  }
  return [...new Set(list)];
}

/**
 * @param {object} msg - Graph message
 * @param {{ parseLead?: boolean, direction?: string }} [options]
 */
function mapGraphMessageToIncomingRow(msg, options = {}) {
  const from = msg.from?.emailAddress || {};
  const receivedAt = msg.receivedDateTime ? new Date(msg.receivedDateTime) : null;
  const metadataOnly = options.metadataOnly ?? outlookEmailConfig.isMetadataOnlyStorage();
  const fullBody = metadataOnly ? '' : getBodyContent(msg);
  const { bodyPreview, bodySnapshot } = metadataOnly
    ? { bodyPreview: null, bodySnapshot: null }
    : emailBodySnapshot.buildEmailBodyFields(fullBody, { graphPreview: msg.bodyPreview });

  let parsedLeadSnapshot = null;
  if (options.parseLead && fullBody && !metadataOnly) {
    try {
      parsedLeadSnapshot = emailParserService.parseEmailBody(fullBody);
    } catch (_) {
      parsedLeadSnapshot = null;
    }
  }

  return {
    outlookMessageId: msg.id,
    messageGraphId: msg.id,
    subject: msg.subject ?? null,
    body: null,
    bodyPreview,
    bodySnapshot,
    parsedLeadSnapshot,
    fromEmail: from.address ?? null,
    fromName: from.name ?? null,
    receivedAt,
    conversationId: msg.conversationId ?? null,
    direction: options.direction || 'INBOUND',
    toEmails: extractToEmails(msg),
    hasAttachments: msg.hasAttachments === true,
  };
}

module.exports = {
  getBodyContent,
  mapGraphMessageToIncomingRow,
};
