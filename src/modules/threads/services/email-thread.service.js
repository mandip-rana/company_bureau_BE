const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../../shared/utils/id.util.js');
/**
 * Email thread service: list threads for a lead, client, or entity.
 * List response includes last-message preview: sentAt, from, to, body.
 * "to" = recipients from the last message (`to_emails`); legacy rows fall back to inbox / entity email.
 */

const { pool } = require('../../../config/database');
const threadRepo = require('../../../database/repositories/thread.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const leadRepo = require('../../../database/repositories/lead.repository');
const clientRepo = require('../../../database/repositories/client.repository');
const orderRepo = require('../../../database/repositories/order.repository');
const stageActionRepo = require('../../../database/repositories/stage-action.repository');
const outlookService = require('../../../integrations/outlook/outlook.service');
const emailBodyResolver = require('../../email/services/email-body-resolver.service');
const outlookEmailConfig = require('../../../config/outlook-email.config');

function normalizeToEmailsList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (!entry) return null;
      if (typeof entry === 'string') return entry.trim() || null;
      if (typeof entry === 'object') {
        const addr = entry.address ?? entry.email ?? null;
        return addr != null ? String(addr).trim() : null;
      }
      return null;
    })
    .filter(Boolean);
}

/** Resolve display recipients from a stored message (prefers `to_emails` on the row). */
function resolveMessageToRecipients(message, options = {}) {
  const { leadInboxEmail = null, entityEmail = null, mailboxEmail = null } = options;
  if (!message) return [];

  const stored = normalizeToEmailsList(message.toEmails);
  if (stored.length > 0) return stored;

  const direction = String(message.direction || '').toUpperCase();
  if (direction === 'INBOUND') {
    if (leadInboxEmail) return [leadInboxEmail];
    const mb = mailboxEmail || message.mailboxEmail;
    return mb ? [String(mb).trim()] : [];
  }
  if (direction === 'OUTBOUND' && entityEmail) {
    return [String(entityEmail).trim()];
  }
  return [];
}

function resolvePrimaryToEmail(message, options = {}) {
  const list = resolveMessageToRecipients(message, options);
  return list.length > 0 ? list[0] : null;
}

/** GDPR metadata-only: hydrate last-message preview text from Graph (not stored in DB). */
async function enrichLastMessagesBodyForThreadList(lastMessages, userId = null) {
  if (!Array.isArray(lastMessages) || lastMessages.length === 0) return lastMessages;
  if (!outlookEmailConfig.isMetadataOnlyStorage()) return lastMessages;
  return emailBodyResolver.enrichMessages(lastMessages, userId);
}

/** Backfill missing outbound to_emails from stage_actions.meta.to (legacy CRM sends). */
async function enrichLastMessagesForPreview(client, lastMessages) {
  if (!Array.isArray(lastMessages) || lastMessages.length === 0) return lastMessages;

  const threadIds = lastMessages
    .filter(
      (m) =>
        String(m.direction || '').toUpperCase() === 'OUTBOUND' &&
        (!m.toEmails || m.toEmails.length === 0) &&
        m.threadId != null
    )
    .map((m) => idKey(m.threadId))
    .filter(Boolean);

  if (threadIds.length === 0) return lastMessages;

  const stageToByThreadId = await stageActionRepo.findLatestSendToByThreadIds(client, threadIds);
  if (stageToByThreadId.size === 0) return lastMessages;

  return lastMessages.map((m) => {
    if (m.toEmails && m.toEmails.length > 0) return m;
    if (String(m.direction || '').toUpperCase() !== 'OUTBOUND') return m;
    const to = stageToByThreadId.get(idKey(m.threadId));
    return to ? { ...m, toEmails: [to] } : m;
  });
}

/** Enrich a thread row with last-message preview (sentAt, from, to, body). */
function enrichThreadWithLastMessage(thread, lastMsg, options = {}) {
  const { leadInboxEmail = null, leadEmail = null, mailboxEmail = null } = options;
  const t = { ...thread };
  if (lastMsg) {
    t.sentAt = lastMsg.receivedAt ? new Date(lastMsg.receivedAt).toISOString() : null;
    t.from = {
      name: lastMsg.fromName ?? null,
      email: lastMsg.fromEmail ?? null,
    };
    t.to = resolveMessageToRecipients(lastMsg, {
      leadInboxEmail,
      entityEmail: leadEmail,
      mailboxEmail: mailboxEmail || thread.mailboxEmail || lastMsg.mailboxEmail,
    });
    t.body =
      (lastMsg.body && String(lastMsg.body).trim()) ||
      (lastMsg.bodyPreview && lastMsg.bodyPreview.trim()) ||
      (lastMsg.bodySnapshot && lastMsg.bodySnapshot.trim().slice(0, 500)) ||
      (lastMsg.subject && String(lastMsg.subject).trim()) ||
      null;
  } else {
    t.sentAt = thread.lastMessageAt ? new Date(thread.lastMessageAt).toISOString() : null;
    t.from = { name: null, email: null };
    t.to = [];
    t.body = null;
  }
  return t;
}

/** Resolve entity email for enrichment (inbox "to" when outbound). */
async function getEntityEmail(client, entityType, entityId) {
  if (entityType === 'LEAD') {
    const rows = await leadRepo.findEmailByLeadIds(client, [entityId]);
    return rows.length && rows[0].email ? rows[0].email : null;
  }
  if (entityType === 'CLIENT') {
    const clientRow = await clientRepo.findById(client, entityId);
    return clientRow ? clientRow.email : null;
  }
  return null;
}

/**
 * List threads by entity (LEAD, CLIENT, ORDER). Common for email thread module.
 */
async function listThreadsByEntity(entityType, entityId, options = {}) {
  const userId = options.userId ?? null;
  const client = await pool.connect();
  try {
    if (entityType === 'LEAD') {
      const lead = await leadRepo.findById(client, entityId);
      if (!lead) return null;
    } else if (entityType === 'CLIENT') {
      const clientRow = await clientRepo.findById(client, entityId);
      if (!clientRow) return null;
    }

    const threads = await threadRepo.findByEntity(client, entityType, entityId);
    if (threads.length === 0) return threads;

    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const entityEmail = await getEntityEmail(client, entityType, entityId);

    const threadIds = threads.map((t) => t.id);
    let lastMessages = await incomingEmailRepo.findLastMessageByThreadIds(client, threadIds);
    lastMessages = await enrichLastMessagesForPreview(client, lastMessages);
    lastMessages = await enrichLastMessagesBodyForThreadList(lastMessages, userId);
    const byThreadId = new Map(
      lastMessages.map((m) => [idKey(m.threadId), m]).filter(([k]) => k != null)
    );

    return threads.map((t) =>
      enrichThreadWithLastMessage(t, byThreadId.get(idKey(t.id)), {
        leadInboxEmail,
        leadEmail: entityEmail,
        mailboxEmail: t.mailboxEmail,
      })
    );
  } finally {
    client.release();
  }
}

async function listThreadsByLeadId(leadId, options = {}) {
  return listThreadsByEntity('LEAD', leadId, options);
}

/**
 * List email threads for a client: threads assigned to CLIENT or to ORDERs that belong to this client
 * (direct client_id on order or lead.client_id). Adds clientCode and orderCode on each row for UI.
 */
async function listThreadsByClientId(clientId, options = {}) {
  const userId = options.userId ?? null;
  const db = await pool.connect();
  try {
    const clientRow = await clientRepo.findById(db, clientId);
    if (!clientRow) return null;

    const threads = await threadRepo.findByClientIdIncludingOrderThreads(db, clientId);
    const clientCode = clientRow.clientCode ?? null;

    const orderIds = [
      ...new Set(
        threads
          .filter((t) => t.entityType === 'ORDER' && t.entityId != null)
          .map((t) => normalizeId(t.entityId))
          .filter((id) => isValidId(id))
      ),
    ];
    let orderCodeById = new Map();
    if (orderIds.length > 0) {
      const or = await db.query(`SELECT id, order_code FROM orders WHERE id = ANY($1::uuid[])`, [
        orderIds,
      ]);
      orderCodeById = new Map(
        or.rows.map((row) => [normalizeId(row.id), row.order_code != null ? String(row.order_code) : null])
      );
    }

    if (threads.length === 0) {
      return [];
    }

    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const entityEmail = clientRow.email || null;

    const threadIds = threads.map((t) => t.id);
    let lastMessages = await incomingEmailRepo.findLastMessageByThreadIds(db, threadIds);
    lastMessages = await enrichLastMessagesForPreview(db, lastMessages);
    lastMessages = await enrichLastMessagesBodyForThreadList(lastMessages, userId);
    const byThreadId = new Map(
      lastMessages.map((m) => [idKey(m.threadId), m]).filter(([k]) => k != null)
    );

    return threads.map((t) => {
      const enriched = enrichThreadWithLastMessage(t, byThreadId.get(idKey(t.id)), {
        leadInboxEmail,
        leadEmail: entityEmail,
        mailboxEmail: t.mailboxEmail,
      });
      const orderCode =
        t.entityType === 'ORDER' && t.entityId != null
          ? orderCodeById.get(idKey(t.entityId)) ?? null
          : null;
      return {
        ...enriched,
        clientCode,
        orderCode,
      };
    });
  } finally {
    db.release();
  }
}

/**
 * Threads for one order (ORDER assignment, client inbox for order's client, same shape as GET /threads/client/:id).
 */
async function listThreadsByOrderId(orderId, options = {}) {
  const userId = options.userId ?? null;
  const oid = normalizeId(orderId);
  if (!isValidId(oid)) return null;

  const db = await pool.connect();
  try {
    const order = await orderRepo.findById(db, oid);
    if (!order) return null;

    const threads = await threadRepo.findByOrderId(db, oid);
    const orderCode = order.orderCode != null ? String(order.orderCode) : null;

    let clientCode = null;
    let entityEmail = null;
    if (order.clientId != null) {
      const clientRow = await clientRepo.findById(db, order.clientId);
      if (clientRow) {
        clientCode = clientRow.clientCode ?? null;
        entityEmail = clientRow.email || null;
      }
    }

    if (threads.length === 0) {
      return [];
    }

    const leadInboxEmail = (outlookService.config && outlookService.config.leadInboxEmail) || null;
    const threadIds = threads.map((t) => t.id);
    let lastMessages = await incomingEmailRepo.findLastMessageByThreadIds(db, threadIds);
    lastMessages = await enrichLastMessagesForPreview(db, lastMessages);
    lastMessages = await enrichLastMessagesBodyForThreadList(lastMessages, userId);
    const byThreadId = new Map(
      lastMessages.map((m) => [idKey(m.threadId), m]).filter(([k]) => k != null)
    );

    return threads.map((t) => {
      const enriched = enrichThreadWithLastMessage(t, byThreadId.get(idKey(t.id)), {
        leadInboxEmail,
        leadEmail: entityEmail,
        mailboxEmail: t.mailboxEmail,
      });
      return {
        ...enriched,
        clientCode,
        orderCode,
      };
    });
  } finally {
    db.release();
  }
}

async function getThreadById(threadId) {
  const client = await pool.connect();
  try {
    return threadRepo.findById(client, threadId);
  } finally {
    client.release();
  }
}

module.exports = {
  enrichThreadWithLastMessage,
  resolveMessageToRecipients,
  resolvePrimaryToEmail,
  enrichLastMessagesForPreview,
  enrichLastMessagesBodyForThreadList,
  listThreadsByLeadId,
  listThreadsByClientId,
  listThreadsByOrderId,
  listThreadsByEntity,
  getThreadById,
};
