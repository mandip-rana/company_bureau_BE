const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');
const emailBodySnapshot = require('../../modules/email/services/email-body-snapshot.service');
const outlookEmailConfig = require('../../config/outlook-email.config');

const TABLE = 'incoming_emails';

/** GDPR: do not persist body, preview, snapshot, or parsed lead blob. */
function persistBodyFields(data) {
  if (!outlookEmailConfig.isMetadataOnlyStorage()) return data;
  return {
    ...data,
    body: null,
    bodyPreview: null,
    bodySnapshot: null,
    parsedLeadSnapshot: null,
  };
}

function parseJsonCol(val) {
  if (val == null) return null;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch (_) {
    return null;
  }
}

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    outlookMessageId: row.outlook_message_id,
    messageGraphId: row.message_graph_id != null ? row.message_graph_id : null,
    subject: row.subject,
    fromEmail: row.from_email,
    fromName: row.from_name,
    body: row.body,
    bodyPreview: row.body_preview,
    bodySnapshot: row.body_snapshot ?? null,
    parsedLeadSnapshot: parseJsonCol(row.parsed_lead_snapshot),
    toEmails: parseJsonCol(row.to_emails) || [],
    hasAttachments: row.has_attachments === true,
    receivedAt: row.received_at,
    isProcessed: row.is_processed,
    processedAt: row.processed_at,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    threadId: row.thread_id != null ? normalizeId(row.thread_id) : null,
    conversationId: row.conversation_id ?? null,
    direction: row.direction ?? 'INBOUND',
    mailboxEmail: row.mailbox_email ?? null,
    mailboxType: row.mailbox_type ?? null,
    isSystemGenerated: row.is_system_generated === true,
    entityType: row.entity_type ?? null,
    entityId: row.entity_id != null ? normalizeId(row.entity_id) : null,
  };
}

function insertParamsLegacy(data) {
  const row = persistBodyFields(data);
  return [
    row.outlookMessageId,
    row.subject ?? null,
    row.body ?? null,
    row.bodyPreview ?? null,
    row.bodySnapshot ?? null,
    row.parsedLeadSnapshot != null ? JSON.stringify(row.parsedLeadSnapshot) : null,
    JSON.stringify(Array.isArray(row.toEmails) ? row.toEmails : []),
    row.hasAttachments === true,
    row.fromEmail ?? null,
    row.fromName ?? null,
    row.receivedAt ?? null,
    row.errorMessage ?? null,
    row.conversationId ?? null,
    row.direction ?? 'INBOUND',
  ];
}

const INSERT_COLS_LEGACY = `outlook_message_id, subject, body, body_preview, body_snapshot, parsed_lead_snapshot, to_emails, has_attachments, from_email, from_name, received_at, is_processed, error_message, conversation_id, direction, is_system_generated`;

async function findExistingLegacyByOutlookId(client, outlookMessageId) {
  if (!outlookMessageId) return null;
  const res = await client.query(
    `SELECT id FROM ${TABLE} WHERE outlook_message_id = $1 AND mailbox_email IS NULL LIMIT 1`,
    [outlookMessageId]
  );
  return res.rows[0] || null;
}

async function findExistingByMessageGraphAndMailbox(client, messageGraphId, mailboxEmail) {
  const graphId = messageGraphId != null ? String(messageGraphId).trim() : '';
  const email = mailboxEmail != null ? String(mailboxEmail).trim() : '';
  if (!graphId || !email) return null;
  const res = await client.query(
    `SELECT id FROM ${TABLE}
     WHERE message_graph_id = $1 AND mailbox_email = $2
     LIMIT 1`,
    [graphId, email]
  );
  return res.rows[0] || null;
}

/**
 * Insert raw email (legacy: no mailbox). Dedupe by outlook_message_id for rows with mailbox_email IS NULL.
 */
async function insertRaw(client, data) {
  if (await findExistingLegacyByOutlookId(client, data.outlookMessageId)) {
    return null;
  }
  const q = `INSERT INTO ${TABLE} (${INSERT_COLS_LEGACY})
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, false, $12, $13, $14, false)
             RETURNING *`;
  const res = await client.query(q, insertParamsLegacy(data));
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Insert raw email with mailbox (multi-mailbox). Dedupe by (message_graph_id, mailbox_email).
 */
async function insertRawWithMailbox(client, data) {
  const messageGraphId = data.messageGraphId ?? data.outlookMessageId;
  if (await findExistingByMessageGraphAndMailbox(client, messageGraphId, data.mailboxEmail)) {
    return null;
  }
  const q = `INSERT INTO ${TABLE} (outlook_message_id, message_graph_id, subject, body, body_preview, body_snapshot, parsed_lead_snapshot, to_emails, has_attachments, from_email, from_name, received_at, is_processed, error_message, conversation_id, direction, mailbox_email, mailbox_type, is_system_generated)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, false, $13, $14, $15, $16, $17, $18)
             RETURNING *`;
  const row = persistBodyFields(data);
  const res = await client.query(q, [
    row.outlookMessageId,
    messageGraphId,
    row.subject ?? null,
    row.body ?? null,
    row.bodyPreview ?? null,
    row.bodySnapshot ?? null,
    row.parsedLeadSnapshot != null ? JSON.stringify(row.parsedLeadSnapshot) : null,
    JSON.stringify(Array.isArray(row.toEmails) ? row.toEmails : []),
    row.hasAttachments === true,
    row.fromEmail ?? null,
    row.fromName ?? null,
    row.receivedAt ?? null,
    row.errorMessage ?? null,
    row.conversationId ?? null,
    row.direction ?? 'INBOUND',
    row.mailboxEmail ?? null,
    row.mailboxType ?? null,
    row.isSystemGenerated ?? false,
  ]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markProcessed(client, id) {
  await client.query(
    `UPDATE ${TABLE} SET is_processed = true, processed_at = CURRENT_TIMESTAMP, error_message = NULL WHERE id = $1`,
    [id]
  );
}

async function markFailed(client, id, errorMessage) {
  await client.query(`UPDATE ${TABLE} SET error_message = $2 WHERE id = $1`, [id, errorMessage]);
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByMessageGraphId(client, messageGraphId) {
  if (!messageGraphId || typeof messageGraphId !== 'string' || !messageGraphId.trim()) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE message_graph_id = $1 OR outlook_message_id = $1 ORDER BY id DESC LIMIT 1`,
    [messageGraphId.trim()]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findUnprocessed(client, limit = 100) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE is_processed = false ORDER BY received_at ASC NULLS LAST, id ASC LIMIT $1`,
    [limit]
  );
  return res.rows.map((r) => toRow(r));
}

async function findUnprocessedSystem(client, limit = 100) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE is_system_generated = true AND is_processed = false
     ORDER BY received_at ASC NULLS LAST, id ASC
     LIMIT $1`,
    [limit]
  );
  return res.rows.map((r) => toRow(r));
}

async function findUnprocessedLegacy(client, limit = 100) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE mailbox_email IS NULL AND is_processed = false
       AND (is_system_generated IS NULL OR is_system_generated = false)
     ORDER BY received_at ASC NULLS LAST, id ASC
     LIMIT $1`,
    [limit]
  );
  return res.rows.map((r) => toRow(r));
}

async function updateEntityForConversationAndMailbox(client, conversationId, mailboxEmail, entityType, entityId) {
  await client.query(
    `UPDATE ${TABLE} SET entity_type = $3, entity_id = $4 WHERE conversation_id = $1 AND mailbox_email = $2`,
    [conversationId, mailboxEmail, entityType, entityId]
  );
}

async function findByConversationAndMailbox(client, conversationId, mailboxEmail) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE conversation_id = $1 AND mailbox_email = $2 ORDER BY received_at ASC`,
    [conversationId, mailboxEmail]
  );
  return res.rows.map((r) => toRow(r));
}

async function insertRawOrSetError(client, data, errorMessage) {
  const err = errorMessage ?? data.errorMessage ?? null;
  const existing = await findExistingLegacyByOutlookId(client, data.outlookMessageId);
  if (existing) {
    await client.query(`UPDATE ${TABLE} SET error_message = $2 WHERE id = $1`, [existing.id, err]);
    return;
  }
  await insertRaw(client, { ...data, errorMessage: err });
}

async function updateThreadId(client, id, threadId) {
  await client.query(`UPDATE ${TABLE} SET thread_id = $2 WHERE id = $1`, [id, threadId]);
}

async function updateThreadAndEntityForConversationAndMailbox(
  client,
  conversationId,
  mailboxEmail,
  threadId,
  entityType,
  entityId
) {
  await client.query(
    `UPDATE ${TABLE} SET thread_id = $3, entity_type = $4, entity_id = $5 WHERE conversation_id = $1 AND mailbox_email = $2`,
    [conversationId, mailboxEmail, threadId, entityType, entityId]
  );
}

async function findByThreadId(client, threadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE thread_id = $1 ORDER BY received_at DESC NULLS LAST, id DESC`,
    [threadId]
  );
  return res.rows.map((r) => toRow(r));
}

async function searchByThreadIds(client, threadIds, searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  if (!Array.isArray(threadIds) || threadIds.length === 0) {
    return { rows: [], total: 0 };
  }

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const pattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;

  const baseWhere = `thread_id = ANY($1::uuid[])`;
  const searchFields = outlookEmailConfig.isMetadataOnlyStorage()
    ? `(from_email ILIKE $2 OR from_name ILIKE $2 OR subject ILIKE $2 OR mailbox_email ILIKE $2)`
    : `(from_email ILIKE $2 OR from_name ILIKE $2 OR body_preview ILIKE $2 OR body_snapshot ILIKE $2 OR subject ILIKE $2 OR mailbox_email ILIKE $2)`;
  const searchCondition = pattern ? searchFields : 'true';
  const where = pattern ? `${baseWhere} AND ${searchCondition}` : baseWhere;
  const params = pattern ? [threadIds, pattern, limit, offset] : [threadIds, limit, offset];
  const limitParamNum = params.length - 1;
  const offsetParamNum = params.length;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE ${where}`,
    params.slice(0, -2)
  );
  const total = countRes.rows[0] ? countRes.rows[0].total : 0;

  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE ${where} ORDER BY received_at DESC NULLS LAST, id DESC LIMIT $${limitParamNum} OFFSET $${offsetParamNum}`,
    params
  );
  return { rows: res.rows.map((r) => toRow(r)), total };
}

async function findLastMessageByThreadIds(client, threadIds) {
  if (!Array.isArray(threadIds) || threadIds.length === 0) return [];
  const res = await client.query(
    `SELECT DISTINCT ON (thread_id) *
     FROM ${TABLE}
     WHERE thread_id = ANY($1::uuid[])
     ORDER BY thread_id, received_at DESC NULLS LAST, id DESC`,
    [threadIds]
  );
  return res.rows.map((r) => ({ threadId: r.thread_id, ...toRow(r) }));
}

async function insertOutbound(client, data) {
  const graphId = data.messageGraphId ?? data.outlookMessageId ?? null;
  const row = persistBodyFields(data);
  let bodyPreview = row.bodyPreview ?? null;
  let bodySnapshot = row.bodySnapshot ?? null;
  if (!outlookEmailConfig.isMetadataOnlyStorage() && bodySnapshot == null && bodyPreview == null && data.body) {
    const built = emailBodySnapshot.buildEmailBodyFields(data.body);
    bodyPreview = built.bodyPreview;
    bodySnapshot = built.bodySnapshot;
  }

  const res = await client.query(
    `INSERT INTO ${TABLE} (outlook_message_id, message_graph_id, subject, body, body_preview, body_snapshot, parsed_lead_snapshot, to_emails, has_attachments, from_email, from_name, received_at, is_processed, thread_id, conversation_id, direction, is_system_generated, mailbox_email, mailbox_type, entity_type, entity_id)
     VALUES ($1, $2, $3, NULL, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, true, $12, $13, 'OUTBOUND', true, $14, $15, $16, $17)
     RETURNING *`,
    [
      graphId,
      graphId,
      row.subject ?? null,
      bodyPreview,
      bodySnapshot,
      row.parsedLeadSnapshot != null ? JSON.stringify(row.parsedLeadSnapshot) : null,
      JSON.stringify(Array.isArray(data.toEmails) ? data.toEmails : []),
      data.hasAttachments === true,
      data.fromEmail ?? null,
      data.fromName ?? null,
      data.receivedAt ?? null,
      data.threadId ?? null,
      data.conversationId ?? null,
      data.mailboxEmail ?? null,
      data.mailboxType ?? null,
      data.entityType ?? null,
      data.entityId ?? null,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Retention: clear snapshots older than preview-only threshold; clear preview on oldest. */
async function applyRetentionPass(client, { snapshotMonths = 6, purgeSnapshotMonths = 12 } = {}) {
  const snapRes = await client.query(
    `UPDATE ${TABLE}
     SET body_snapshot = NULL
     WHERE received_at < NOW() - ($1::text || ' months')::interval
       AND body_snapshot IS NOT NULL`,
    [String(purgeSnapshotMonths)]
  );
  const prevRes = await client.query(
    `UPDATE ${TABLE}
     SET body_preview = LEFT(body_preview, 200)
     WHERE received_at < NOW() - ($1::text || ' months')::interval
       AND body_preview IS NOT NULL
       AND LENGTH(body_preview) > 200`,
    [String(snapshotMonths)]
  );
  return {
    snapshotsPurged: snapRes.rowCount || 0,
    previewsTrimmed: prevRes.rowCount || 0,
  };
}

async function updateMessageGraphId(client, emailId, messageGraphId) {
  if (!emailId || !messageGraphId) return null;
  const res = await client.query(
    `UPDATE ${TABLE}
     SET message_graph_id = $2, outlook_message_id = $2
     WHERE id = $1
       AND (message_graph_id IS DISTINCT FROM $2 OR outlook_message_id IS DISTINCT FROM $2)
     RETURNING *`,
    [emailId, messageGraphId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  insertRaw,
  insertRawWithMailbox,
  markProcessed,
  markFailed,
  findById,
  findByMessageGraphId,
  findUnprocessed,
  findUnprocessedSystem,
  findUnprocessedLegacy,
  insertRawOrSetError,
  updateThreadId,
  updateThreadAndEntityForConversationAndMailbox,
  updateEntityForConversationAndMailbox,
  findByConversationAndMailbox,
  findByThreadId,
  findLastMessageByThreadIds,
  searchByThreadIds,
  insertOutbound,
  updateMessageGraphId,
  applyRetentionPass,
  toRow,
};
