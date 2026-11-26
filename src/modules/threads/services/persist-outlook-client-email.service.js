const { normalizeId, requireId } = require('../../../shared/utils/id.util.js');
/**
 * Send a new email from a delegated Outlook mailbox and persist it on the entity thread
 * (email_threads + incoming_emails) so GET /threads/lead|client/:id includes it.
 */

const threadRepo = require('../../../database/repositories/thread.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const outlookService = require('../../../integrations/outlook/outlook.service');
const outlookMailboxService = require('../../email/outlook-mailbox.service');
const emailGraphRow = require('../../email/services/email-graph-row.mapper');
const logger = require('../../../infrastructure/logger/logger');

const ALLOWED_ENTITY_TYPES = new Set(['LEAD', 'CLIENT', 'ORDER']);

function normalizeEntityType(entityType) {
  const t = String(entityType || '')
    .trim()
    .toUpperCase();
  if (!ALLOWED_ENTITY_TYPES.has(t)) {
    const err = new Error('entity_type must be LEAD, CLIENT, or ORDER');
    err.statusCode = 400;
    throw err;
  }
  return t;
}

function normalizeToAddress(toEmail) {
  if (Array.isArray(toEmail)) {
    const first = toEmail[0];
    if (typeof first === 'string') return first.trim();
    if (first && typeof first === 'object') {
      return String(first.address || first.email || '').trim();
    }
    return '';
  }
  return String(toEmail || '').trim();
}

async function resolveMailboxAccess(mailboxId, userId) {
  const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
  if (!access) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }
  return access;
}

async function sendOutlookGraphOutbound(access, { toEmail, subject, body, isHtml = true, attachments = [] }) {
  const to = normalizeToAddress(toEmail);
  if (!to) {
    const err = new Error('Recipient email is required');
    err.statusCode = 400;
    throw err;
  }

  return outlookService.createDraftSendAndFetchWithToken(access.accessToken, access.mailboxEmail, {
    to,
    subject: subject || '',
    body: body || '',
    isHtml,
    attachments: Array.isArray(attachments) ? attachments : [],
  });
}

async function persistEntityThreadFromGraphMessage(client, params) {
  const { entityType, entityId, access, graphMsg, subject, to, mailboxId } = params;
  const normalizedType = normalizeEntityType(entityType);
  const entityUuid = requireId(entityId, 'entityId');

  const messageGraphId = graphMsg.id || null;
  const conversationId = graphMsg.conversationId || null;
  if (!conversationId || !messageGraphId) {
    const err = new Error('Could not resolve email thread identifiers from Outlook after send');
    err.statusCode = 502;
    throw err;
  }

  const fromAddr = graphMsg.from?.address || access.mailboxEmail;
  const fromName = graphMsg.from?.name || null;
  const receivedRaw = graphMsg.receivedDateTime || graphMsg.sentDateTime;
  const receivedAt = receivedRaw ? new Date(receivedRaw) : new Date();
  const graphRow = emailGraphRow.mapGraphMessageToIncomingRow(graphMsg, { direction: 'OUTBOUND' });

  let thread = await threadRepo.findByConversationMailboxAndEntity(
    client,
    conversationId,
    access.mailboxEmail,
    normalizedType,
    entityUuid
  );

  if (!thread) {
    thread = await threadRepo.createWithEntity(client, {
      conversationId,
      entityType: normalizedType,
      entityId: entityUuid,
      mailboxEmail: access.mailboxEmail,
      subject: subject || '(no subject)',
      lastMessageAt: receivedAt,
    });
  } else {
    await threadRepo.updateLastMessageAt(client, thread.id, receivedAt);
  }

  const toEmails =
    graphRow.toEmails && graphRow.toEmails.length > 0
      ? graphRow.toEmails
      : to
        ? [to.toLowerCase()]
        : [];

  const message = await incomingEmailRepo.insertOutbound(client, {
    outlookMessageId: messageGraphId,
    messageGraphId,
    subject,
    bodySnapshot: graphRow.bodySnapshot,
    bodyPreview: graphRow.bodyPreview,
    fromEmail: fromAddr,
    fromName,
    receivedAt,
    toEmails,
    threadId: thread.id,
    conversationId,
    mailboxEmail: access.mailboxEmail,
    mailboxType: access.mailboxType || 'PERSONAL',
    entityType: normalizedType,
    entityId: entityUuid,
  });

  return {
    mailboxId: mailboxId != null ? normalizeId(mailboxId) : null,
    mailboxEmail: access.mailboxEmail,
    mailboxType: access.mailboxType || 'PERSONAL',
    threadId: thread.id,
    incomingEmailId: message ? message.id : null,
    conversationId,
    graphMessageId: messageGraphId,
    entityType: normalizedType,
    entityId: entityUuid,
    threadPersisted: true,
    graphSent: true,
  };
}

/**
 * @param {object} client - pg client (same transaction as optional surrounding work, or standalone).
 */
async function sendOutlookMailAndPersistEntityThread(client, params) {
  const {
    entityType,
    entityId,
    mailboxId,
    userId,
    toEmail,
    subject,
    body,
    isHtml = true,
    attachments = [],
  } = params;

  if (!mailboxId || !userId) {
    const err = new Error('mailboxId and userId are required');
    err.statusCode = 400;
    throw err;
  }

  const access = await resolveMailboxAccess(mailboxId, userId);
  const graphMsg = await sendOutlookGraphOutbound(access, {
    toEmail,
    subject,
    body,
    isHtml,
    attachments,
  });
  const to = normalizeToAddress(toEmail);

  return persistEntityThreadFromGraphMessage(client, {
    entityType,
    entityId,
    access,
    graphMsg,
    subject,
    to,
    mailboxId,
  });
}

async function sendOutlookMailAndPersistClientThread(client, params) {
  return sendOutlookMailAndPersistEntityThread(client, {
    ...params,
    entityType: 'CLIENT',
    entityId: params.clientId,
  });
}

async function sendOutlookMailAndPersistLeadThread(client, params) {
  return sendOutlookMailAndPersistEntityThread(client, {
    ...params,
    entityType: 'LEAD',
    entityId: params.leadId,
  });
}

/**
 * Lead sends must succeed even when Graph thread lookup or CRM persistence fails.
 */
async function sendOutlookMailAndPersistLeadThreadBestEffort(client, params) {
  const {
    leadId,
    mailboxId,
    userId,
    toEmail,
    subject,
    body,
    isHtml = true,
    attachments = [],
  } = params;

  if (!mailboxId || !userId) {
    const err = new Error('mailboxId and userId are required');
    err.statusCode = 400;
    throw err;
  }

  const access = await resolveMailboxAccess(mailboxId, userId);
  const to = normalizeToAddress(toEmail);
  if (!to) {
    const err = new Error('Recipient email is required');
    err.statusCode = 400;
    throw err;
  }

  let graphMsg;
  try {
    graphMsg = await sendOutlookGraphOutbound(access, {
      toEmail,
      subject,
      body,
      isHtml,
      attachments,
    });
  } catch (graphErr) {
    try {
      await outlookService.sendMailWithToken(access.accessToken, access.mailboxEmail, {
        to,
        subject: subject || '',
        body: body || '',
      });
      logger.warn('Lead email sent via legacy path; CRM thread was not saved', {
        leadId,
        error: graphErr.message,
      });
      return { graphSent: true, threadPersisted: false, fallbackSend: true };
    } catch (_) {
      throw graphErr;
    }
  }

  try {
    return await persistEntityThreadFromGraphMessage(client, {
      entityType: 'LEAD',
      entityId: leadId,
      access,
      graphMsg,
      subject,
      to,
      mailboxId,
    });
  } catch (persistErr) {
    logger.warn('Lead email sent; CRM thread was not saved', {
      leadId,
      error: persistErr.message,
    });
    return { graphSent: true, threadPersisted: false };
  }
}

module.exports = {
  sendOutlookMailAndPersistEntityThread,
  sendOutlookMailAndPersistClientThread,
  sendOutlookMailAndPersistLeadThread,
  sendOutlookMailAndPersistLeadThreadBestEffort,
};
