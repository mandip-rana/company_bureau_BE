/**
 * email_threads: one row per conversation (Microsoft Graph conversationId), linked to a lead.
 */

const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'email_threads';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    conversationId: row.conversation_id,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id != null ? normalizeId(row.entity_id) : null,
    mailboxEmail: row.mailbox_email ?? null,
    subject: row.subject,
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Legacy create: one thread per conversation when mailbox_email is NULL. Uses partial unique (conversation_id) WHERE mailbox_email IS NULL. */
async function create(client, data) {
  const leadId = data.leadId ?? null;
  const res = await client.query(
    `INSERT INTO ${TABLE} (conversation_id, lead_id, entity_type, entity_id, mailbox_email, subject, last_message_at)
     VALUES ($1, $2, 'LEAD', $2, NULL, $3, $4)
     ON CONFLICT (conversation_id) WHERE (mailbox_email IS NULL) DO UPDATE SET
       lead_id = EXCLUDED.lead_id,
       subject = COALESCE(EXCLUDED.subject, ${TABLE}.subject),
       last_message_at = GREATEST(COALESCE(${TABLE}.last_message_at, EXCLUDED.last_message_at), EXCLUDED.last_message_at),
       updated_at = CURRENT_TIMESTAMP
     RETURNING id, conversation_id, lead_id, entity_type, entity_id, mailbox_email, subject, last_message_at, created_at, updated_at`,
    [
      data.conversationId,
      leadId,
      data.subject ?? null,
      data.lastMessageAt ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

/** Create thread with entity (LEAD/CLIENT/ORDER). Uniqueness: conversation_id + mailbox_email + entity_type + entity_id. */
async function createWithEntity(client, data) {
  const leadId = data.entityType === 'LEAD' && data.entityId != null ? data.entityId : null;
  const args = [
    data.conversationId,
    leadId,
    data.entityType ?? null,
    data.entityId ?? null,
    data.mailboxEmail ?? null,
    data.subject ?? null,
    data.lastMessageAt ?? null,
  ];
  try {
    const res = await client.query(
      `INSERT INTO ${TABLE} (conversation_id, lead_id, entity_type, entity_id, mailbox_email, subject, last_message_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, conversation_id, lead_id, entity_type, entity_id, mailbox_email, subject, last_message_at, created_at, updated_at`,
      args
    );
    return toRow(res.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      const existing = await findByConversationMailboxAndEntity(
        client,
        data.conversationId,
        data.mailboxEmail,
        data.entityType ?? null,
        data.entityId ?? null
      );
      if (existing) {
        if (data.lastMessageAt) {
          await client.query(
            `UPDATE ${TABLE} SET last_message_at = GREATEST(COALESCE(last_message_at, $2), $2), updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [existing.id, data.lastMessageAt]
          );
          const updated = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [existing.id]);
          return toRow(updated.rows[0]);
        }
        return existing;
      }
    }
    throw err;
  }
}

async function findByConversationId(client, conversationId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE conversation_id = $1 LIMIT 1`,
    [conversationId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** List threads for a lead, newest first (DESC by last_message_at, then id). */
async function findByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE lead_id = $1 ORDER BY last_message_at DESC NULLS LAST, id DESC`,
    [leadId]
  );
  return res.rows.map(toRow);
}

/** Find threads by entity (LEAD, CLIENT, ORDER). Newest first (DESC). Backward compat: also return threads where lead_id = id when entity_type is LEAD. */
async function findByEntity(client, entityType, entityId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE (entity_type = $1 AND entity_id = $2) OR (lead_id = $2 AND $1 = 'LEAD')
     ORDER BY last_message_at DESC NULLS LAST, id DESC`,
    [entityType, entityId]
  );
  return res.rows.map(toRow);
}

/**
 * Threads for one order: ORDER-assigned rows, CLIENT inbox for the order's CRM client
 * (same threads visible on GET /threads/client/:id for that client), and threads whose
 * messages are tagged ORDER on this order when the thread row is still CLIENT/legacy.
 */
async function findByOrderId(client, orderId) {
  const res = await client.query(
    `SELECT DISTINCT t.*
     FROM ${TABLE} t
     WHERE (
       (t.entity_type = 'ORDER' AND t.entity_id = $1)
       OR (
         t.entity_type = 'CLIENT'
         AND t.entity_id = (
           SELECT COALESCE(o.client_id, l.client_id)
           FROM orders o
           LEFT JOIN leads l ON l.id = o.lead_id
           WHERE o.id = $1
         )
       )
       OR t.id IN (
         SELECT DISTINCT ie.thread_id
         FROM incoming_emails ie
         WHERE ie.thread_id IS NOT NULL
           AND ie.entity_type = 'ORDER'
           AND ie.entity_id = $1
       )
     )
     ORDER BY t.last_message_at DESC NULLS LAST, t.id DESC`,
    [orderId]
  );
  return res.rows.map(toRow);
}

/**
 * Threads for a CRM client: direct CLIENT assignment plus ORDER assignments for orders under this client
 * (orders.client_id = clientId OR orders linked via leads.client_id).
 */
async function findByClientIdIncludingOrderThreads(client, clientId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE (
       (entity_type = 'CLIENT' AND entity_id = $1)
       OR (
         entity_type = 'ORDER'
         AND entity_id IN (
           SELECT o.id FROM orders o WHERE o.client_id = $1
           UNION
           SELECT o.id FROM orders o
           INNER JOIN leads l ON l.id = o.lead_id
           WHERE l.client_id = $1
         )
       )
     )
     ORDER BY last_message_at DESC NULLS LAST, id DESC`,
    [clientId]
  );
  return res.rows.map(toRow);
}

/** Find thread by conversation and entity (for assign flow: avoid duplicate thread). */
async function findByConversationAndEntity(client, conversationId, entityType, entityId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE conversation_id = $1 AND entity_type = $2 AND entity_id = $3
     LIMIT 1`,
    [conversationId, entityType, entityId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Find thread by conversation + mailbox + entity (Flow 1: one thread per conversation per mailbox per entity). */
async function findByConversationMailboxAndEntity(client, conversationId, mailboxEmail, entityType, entityId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE conversation_id = $1 AND mailbox_email = $2 AND entity_type = $3 AND entity_id = $4
     LIMIT 1`,
    [conversationId, mailboxEmail, entityType, entityId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Find all threads for a conversation + mailbox (for assignment badges: one conversation can be linked to lead, client, order). */
async function findByConversationAndMailbox(client, conversationId, mailboxEmail) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE conversation_id = $1 AND mailbox_email = $2
       AND entity_type IS NOT NULL AND entity_id IS NOT NULL
     ORDER BY id ASC`,
    [conversationId, mailboxEmail]
  );
  return res.rows.map(toRow);
}

/**
 * Find all threads for multiple (conversation_id, mailbox_email) pairs in one query (batch for folder list).
 * @param {object} client
 * @param {Array<{ conversationId, mailboxEmail }>} pairs
 * @returns {Promise<Array<object>>} rows from email_threads (toRow)
 */
async function findByConversationMailboxPairs(client, pairs) {
  if (!pairs || pairs.length === 0) return [];
  const conversationIds = pairs.map((p) => p.conversationId || null);
  const mailboxEmails = pairs.map((p) => p.mailboxEmail || null);
  const res = await client.query(
    `SELECT t.* FROM ${TABLE} t
     INNER JOIN unnest($1::text[], $2::text[]) AS u(conversation_id, mailbox_email)
       ON t.conversation_id = u.conversation_id AND t.mailbox_email = u.mailbox_email
     WHERE t.entity_type IS NOT NULL AND t.entity_id IS NOT NULL
     ORDER BY t.conversation_id, t.mailbox_email, t.id ASC`,
    [conversationIds, mailboxEmails]
  );
  return res.rows.map(toRow);
}

async function updateLastMessageAt(client, threadId, at) {
  await client.query(
    `UPDATE ${TABLE} SET last_message_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [threadId, at]
  );
}

module.exports = {
  create,
  createWithEntity,
  findByConversationId,
  findByConversationAndEntity,
  findByConversationMailboxAndEntity,
  findByConversationAndMailbox,
  findByConversationMailboxPairs,
  findById,
  findByLeadId,
  findByEntity,
  findByOrderId,
  findByClientIdIncludingOrderThreads,
  updateLastMessageAt,
  toRow,
};
