const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../../shared/utils/id.util.js');
/**
 * Email message service: list messages in a thread, send reply (Graph + save outbound).
 * Does not modify existing incoming-to-lead flow.
 */

const { pool } = require('../../../config/database');
const threadRepo = require('../../../database/repositories/thread.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const leadRepo = require('../../../database/repositories/lead.repository');
const clientRepo = require('../../../database/repositories/client.repository');
const orderRepo = require('../../../database/repositories/order.repository');
const outlookService = require('../../../integrations/outlook/outlook.service');
const {
  enrichThreadWithLastMessage,
  enrichLastMessagesForPreview,
  resolvePrimaryToEmail,
} = require('./email-thread.service');
const logger = require('../../../infrastructure/logger/logger');
const emailBodySnapshot = require('../../email/services/email-body-snapshot.service');
const emailBodyResolver = require('../../email/services/email-body-resolver.service');
const threadAttachmentService = require('./thread-attachment.service');
const outlookEmailConfig = require('../../../config/outlook-email.config');

/**
 * Search emails for a lead: messages in all threads for this lead, matching search term in to, from, from name, body, subject.
 * Returns paginated list with each message enriched with toEmail (for display).
 */
async function searchEmailsByLeadId(leadId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) return null;

    const threads = await threadRepo.findByEntity(client, 'LEAD', leadId);
    const threadIds = threads.map((t) => t.id);
    if (threadIds.length === 0) {
      return { messages: [], meta: { total: 0, page: pagination.page || 1, limit: pagination.limit || 20, total_pages: 0 } };
    }

    const { rows, total } = await incomingEmailRepo.searchByThreadIds(client, threadIds, searchTerm, pagination);
    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const entityEmail = await getEntityEmailForThread(client, { entityType: 'LEAD', leadId, entityId: leadId });
    let rowsWithTo = await enrichLastMessagesForPreview(client, rows);
    if (outlookEmailConfig.isMetadataOnlyStorage()) {
      rowsWithTo = await emailBodyResolver.enrichMessages(rowsWithTo, null);
    }

    const messages = rowsWithTo.map((m) =>
      mapSearchMessageRow(m, { leadInboxEmail, entityEmail })
    );

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
    const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

    return {
      messages,
      meta: { total, page, limit, total_pages: totalPages },
    };
  } finally {
    client.release();
  }
}

function mapSearchMessageRow(m, { leadInboxEmail, entityEmail }) {
  return {
    ...m,
    body: m.body || emailBodySnapshot.getDisplayTextFromRow(m) || m.subject || '',
    toEmail: resolvePrimaryToEmail(m, {
      leadInboxEmail,
      entityEmail,
      mailboxEmail: m.mailboxEmail,
    }),
    canLoadFullBody: Boolean(m.messageGraphId || m.outlookMessageId),
  };
}

/**
 * Search emails across all threads for a client: CLIENT-assigned threads plus ORDER threads for orders under this client.
 * Same fields / pagination shape as searchEmailsByLeadId.
 */
async function searchEmailsByClientId(clientId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const clientRow = await clientRepo.findById(client, clientId);
    if (!clientRow) return null;

    const threads = await threadRepo.findByClientIdIncludingOrderThreads(client, clientId);
    const threadIds = threads.map((t) => t.id);
    if (threadIds.length === 0) {
      return {
        messages: [],
        meta: { total: 0, page: pagination.page || 1, limit: pagination.limit || 20, total_pages: 0 },
      };
    }

    const { rows, total } = await incomingEmailRepo.searchByThreadIds(client, threadIds, searchTerm, pagination);
    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const entityEmail = clientRow.email || null;
    let rowsWithTo = await enrichLastMessagesForPreview(client, rows);
    if (outlookEmailConfig.isMetadataOnlyStorage()) {
      rowsWithTo = await emailBodyResolver.enrichMessages(rowsWithTo, null);
    }

    const messages = rowsWithTo.map((m) =>
      mapSearchMessageRow(m, { leadInboxEmail, entityEmail })
    );

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
    const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

    return {
      messages,
      meta: { total, page, limit, total_pages: totalPages },
    };
  } finally {
    client.release();
  }
}

/**
 * Search emails in threads for a single order (entity ORDER only). Same response shape as searchEmailsByClientId.
 */
async function searchEmailsByOrderId(orderId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) return null;

    const threads = await threadRepo.findByOrderId(client, orderId);
    const threadIds = threads.map((t) => t.id);
    if (threadIds.length === 0) {
      return {
        messages: [],
        meta: { total: 0, page: pagination.page || 1, limit: pagination.limit || 20, total_pages: 0 },
      };
    }

    const { rows, total } = await incomingEmailRepo.searchByThreadIds(client, threadIds, searchTerm, pagination);
    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const entityEmail = await getEntityEmailForThread(client, { entityType: 'ORDER', entityId: orderId });
    let rowsWithTo = await enrichLastMessagesForPreview(client, rows);
    if (outlookEmailConfig.isMetadataOnlyStorage()) {
      rowsWithTo = await emailBodyResolver.enrichMessages(rowsWithTo, null);
    }

    const messages = rowsWithTo.map((m) =>
      mapSearchMessageRow(m, { leadInboxEmail, entityEmail })
    );

    const page = Math.max(1, parseInt(pagination.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
    const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;

    return {
      messages,
      meta: { total, page, limit, total_pages: totalPages },
    };
  } finally {
    client.release();
  }
}

async function getEntityEmailForThread(client, thread) {
  const entityType = thread.entityType || (thread.leadId ? 'LEAD' : null);
  const entityId = thread.entityId || thread.leadId;
  if (!entityType || !entityId) return null;

  if (entityType === 'LEAD') {
    const rows = await leadRepo.findEmailByLeadIds(client, [entityId]);
    return rows.length && rows[0].email ? rows[0].email : null;
  }
  if (entityType === 'CLIENT') {
    const c = await clientRepo.findById(client, entityId);
    return c ? c.email : null;
  }
  if (entityType === 'ORDER') {
    const order = await orderRepo.findById(client, entityId);
    if (!order || order.clientId == null) return null;
    const c = await clientRepo.findById(client, order.clientId);
    return c ? c.email : null;
  }
  return null;
}

function messageReceivedMs(message) {
  const t = message?.receivedAt ? new Date(message.receivedAt).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

function normalizeThreadSubject(subject) {
  return String(subject || '')
    .replace(/^RE:\s*/i, '')
    .trim()
    .toLowerCase();
}

function messageBodySignature(message) {
  return String(message?.displayPlain || message?.body || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 160);
}

function hasGraphMessageId(message) {
  return Boolean(message?.messageGraphId || message?.outlookMessageId);
}

function threadMessagePreferenceScore(message) {
  let score = 0;
  const graphId = message.messageGraphId || message.outlookMessageId || '';
  if (graphId.includes('EMA')) score += 4;
  else if (graphId.includes('EJA')) score += 3;
  else if (graphId) score += 2;
  if (message.entityType && message.entityId) score += 1;
  if (message.isProcessed === true) score += 1;
  return score;
}

function shouldDropDuplicatePair(a, b) {
  const dirA = String(a.direction || '').toUpperCase();
  const dirB = String(b.direction || '').toUpperCase();
  if (dirA !== dirB) return null;
  if (
    String(a.fromEmail || '').toLowerCase() !== String(b.fromEmail || '').toLowerCase()
  ) {
    return null;
  }

  const timeDiff = Math.abs(messageReceivedMs(a) - messageReceivedMs(b));
  const graphA = hasGraphMessageId(a);
  const graphB = hasGraphMessageId(b);
  const sigA = messageBodySignature(a);
  const sigB = messageBodySignature(b);
  const sameBody =
    sigA.length > 0 &&
    sigB.length > 0 &&
    (sigA === sigB || sigA.startsWith(sigB.slice(0, 60)) || sigB.startsWith(sigA.slice(0, 60)));

  if (dirA === 'OUTBOUND') {
    const subjectNear =
      normalizeThreadSubject(a.subject) === normalizeThreadSubject(b.subject) ||
      timeDiff <= 180000;
    if (!subjectNear && !sameBody) return null;

    if (graphA !== graphB) {
      return graphA ? b.id : a.id;
    }
    if (graphA && graphB && sameBody && timeDiff <= 180000) {
      return threadMessagePreferenceScore(a) >= threadMessagePreferenceScore(b) ? b.id : a.id;
    }
    if (!graphA && !graphB && sameBody && timeDiff <= 300000) {
      return messageReceivedMs(a) >= messageReceivedMs(b) ? b.id : a.id;
    }
    return null;
  }

  if (dirA === 'INBOUND' && graphA && graphB && timeDiff <= 180000 && sameBody) {
    return threadMessagePreferenceScore(a) >= threadMessagePreferenceScore(b) ? b.id : a.id;
  }

  return null;
}

/** Collapse inbox/sent + CRM stub duplicates after Graph hydration (matches legacy thread list). */
function dedupeEnrichedThreadMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 2) return messages;

  const dropIds = new Set();

  for (let i = 0; i < messages.length; i++) {
    for (let j = i + 1; j < messages.length; j++) {
      const dropId = shouldDropDuplicatePair(messages[i], messages[j]);
      if (dropId) dropIds.add(dropId);
    }
  }

  const survivors = messages.filter((m) => !dropIds.has(m.id));

  const byBody = new Map();
  for (const m of survivors) {
    if (hasGraphMessageId(m) || String(m.direction || '').toUpperCase() !== 'OUTBOUND') continue;
    const sig = messageBodySignature(m);
    if (!sig) continue;
    const prev = byBody.get(sig);
    if (!prev || messageReceivedMs(m) > messageReceivedMs(prev)) {
      byBody.set(sig, m);
    }
  }
  const keepNullGraphOutboundIds = new Set([...byBody.values()].map((m) => m.id));

  return survivors.filter((m) => {
    if (hasGraphMessageId(m)) return true;
    if (String(m.direction || '').toUpperCase() !== 'OUTBOUND') return true;
    const sig = messageBodySignature(m);
    if (!sig) return true;
    return keepNullGraphOutboundIds.has(m.id);
  });
}

async function getMessagesByThreadId(threadId, options = {}) {
  const userId = options.userId ?? null;
  let loadFullFromGraph = false;
  if (options.loadFullFromGraph === true) {
    loadFullFromGraph = true;
  } else if (options.loadFullFromGraph === false) {
    loadFullFromGraph = false;
  } else if (outlookEmailConfig.isMetadataOnlyStorage()) {
    // GDPR: no body in DB — always hydrate thread messages from Graph by default.
    loadFullFromGraph = true;
  }
  const client = await pool.connect();
  try {
    const thread = await threadRepo.findById(client, threadId);
    if (!thread) return null;
    let messages = await incomingEmailRepo.findByThreadId(client, threadId);
    messages = await enrichLastMessagesForPreview(client, messages);

    const leadInboxEmail =
      (outlookService.config && outlookService.config.leadInboxEmail) || thread.mailboxEmail || null;
    const entityEmail = await getEntityEmailForThread(client, thread);

    const resolvedMessages = await emailBodyResolver.enrichMessages(messages, userId, {
      loadFullFromGraph,
    });
    const recipientOpts = {
      leadInboxEmail: leadInboxEmail || thread.mailboxEmail || null,
      entityEmail,
      mailboxEmail: thread.mailboxEmail,
    };
    let enrichedMessages = resolvedMessages.map((m) => ({
      ...m,
      toEmail: resolvePrimaryToEmail(m, recipientOpts),
    }));
    enrichedMessages = dedupeEnrichedThreadMessages(enrichedMessages);
    enrichedMessages = await threadAttachmentService.syncThreadMessageAttachments(
      threadId,
      enrichedMessages
    );

    const lastResolved = enrichedMessages.length > 0 ? enrichedMessages[0] : null;
    const enrichedThread = enrichThreadWithLastMessage(thread, lastResolved, {
      leadInboxEmail: recipientOpts.leadInboxEmail,
      leadEmail: entityEmail,
      mailboxEmail: thread.mailboxEmail,
    });

    return { thread: enrichedThread, messages: enrichedMessages };
  } finally {
    client.release();
  }
}

/**
 * Resolve reply_to_message_id to Outlook message id. Accepts either our DB id or the Outlook id (long string).
 */
async function getMessageFullBody(threadId, emailId, userId) {
  const client = await pool.connect();
  try {
    const thread = await threadRepo.findById(client, threadId);
    if (!thread) return null;
    const message = await incomingEmailRepo.findById(client, emailId);
    if (!message || !sameId(message.threadId, threadId)) return null;
    const resolved = await emailBodyResolver.resolveMessageBody(message, userId, {
      preferGraph: true,
      includeAttachments: true,
    });
    return {
      emailId: message.id,
      threadId,
      ...resolved,
    };
  } finally {
    client.release();
  }
}

async function resolveReplyToOutlookId(client, threadId, replyToMessageId) {
  if (!replyToMessageId) return null;
  const trimmed = String(replyToMessageId).trim();
  if (!trimmed) return null;
  // Outlook message ids are long base64-like strings (e.g. AAMkAGI2...).
  const looksLikeOutlookId = trimmed.length > 50 && /^[A-Za-z0-9_-]+$/.test(trimmed);
  if (looksLikeOutlookId) return trimmed;
  if (!isValidId(trimmed)) return null;
  const msg = await incomingEmailRepo.findById(client, requireId(trimmed, 'email_id'));
  if (!msg) return null;
  if (msg.threadId != null && !sameId(msg.threadId, threadId)) return null;
  return msg.outlookMessageId || null;
}

/**
 * Reply in thread: call Graph reply, then save outbound row to incoming_emails.
 * replyToMessageId: either our DB message id (e.g. 4565) or Outlook message id (long string).
 * options: { fromEmail, fromName, accessToken? }. When accessToken is set, reply is sent from that mailbox (Graph).
 */
async function replyInThread(threadId, replyBody, replyToMessageId, options = {}) {
  const fromEmail = options.fromEmail ?? null;
  const fromName = options.fromName ?? null;
  const accessToken = options.accessToken;
  const cc = Array.isArray(options.cc) ? options.cc : [];
  const bcc = Array.isArray(options.bcc) ? options.bcc : [];
  const attachments = Array.isArray(options.attachments) ? options.attachments : [];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const thread = await threadRepo.findById(client, threadId);
    if (!thread) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Thread not found' };
    }

    let outlookMessageId = replyToMessageId
      ? await resolveReplyToOutlookId(client, threadId, replyToMessageId)
      : null;
    if (!outlookMessageId) {
      const messages = await incomingEmailRepo.findByThreadId(client, threadId);
      const lastInbound = messages.find((m) => m.direction === 'INBOUND' && m.outlookMessageId);
      outlookMessageId = lastInbound ? lastInbound.outlookMessageId : null;
    }
    if (!outlookMessageId) {
      await client.query('ROLLBACK');
      return { success: false, error: 'No message to reply to in this thread' };
    }

    const sentAt = new Date();
    let sentGraphMsg = null;
    if (accessToken && fromEmail) {
      await outlookService.replyToMessageWithTokenRich(accessToken, fromEmail, outlookMessageId, {
        comment: replyBody || '',
        cc,
        bcc,
        attachments,
      });
      if (thread.conversationId) {
        try {
          sentGraphMsg = await outlookService.findMessageInConversationWithToken(
            accessToken,
            fromEmail,
            thread.conversationId,
            { receivedAt: sentAt, receivedAtOnly: true, fullBody: true }
          );
        } catch (_) {
          /* non-fatal */
        }
      }
    } else {
      // CC/BCC/attachments are not supported for system mailbox replies; they are ignored here
      await outlookService.replyToMessage(outlookMessageId, replyBody || '');
    }

    const leadInboxEmail = outlookService.config.leadInboxEmail || fromEmail || 'noreply@companybureau.ie';
    const snap = emailBodySnapshot.buildEmailBodyFields(replyBody || '');
    const sentGraphId = sentGraphMsg?.id || null;
    const threadEntityType = thread.entityType || (thread.leadId ? 'LEAD' : null);
    const threadEntityId = thread.entityId || thread.leadId || null;
    const outbound = await incomingEmailRepo.insertOutbound(client, {
      outlookMessageId: sentGraphId,
      messageGraphId: sentGraphId,
      subject: sentGraphMsg?.subject || thread.subject,
      bodySnapshot: snap.bodySnapshot,
      bodyPreview: snap.bodyPreview,
      fromEmail: fromEmail || leadInboxEmail,
      fromName: fromName || 'Company Bureau',
      receivedAt: sentAt,
      threadId: thread.id,
      conversationId: thread.conversationId,
      mailboxEmail: thread.mailboxEmail ?? null,
      mailboxType: thread.mailboxType ?? null,
      entityType: threadEntityType,
      entityId: threadEntityId,
    });
    const at = outbound.receivedAt || new Date();
    await threadRepo.updateLastMessageAt(client, thread.id, at);
    await client.query('COMMIT');
    return { success: true, message: outbound };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('Reply in thread failed', { threadId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getMessagesByThreadId,
  getMessageFullBody,
  searchEmailsByLeadId,
  searchEmailsByClientId,
  searchEmailsByOrderId,
  replyInThread,
};
