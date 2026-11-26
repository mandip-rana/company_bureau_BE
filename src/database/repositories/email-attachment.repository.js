/**
 * email_attachments: metadata only, no binary. Live fetch from Graph on download.
 */

const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'email_attachments';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    emailId: normalizeId(row.email_id),
    messageGraphId: row.message_graph_id,
    attachmentGraphId: row.attachment_graph_id,
    fileName: row.file_name,
    contentType: row.content_type,
    size: row.size,
    isInline: row.is_inline === true,
    createdAt: row.created_at,
  };
}

async function insert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (email_id, message_graph_id, attachment_graph_id, file_name, content_type, size, is_inline)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, email_id, message_graph_id, attachment_graph_id, file_name, content_type, size, is_inline, created_at`,
    [
      data.emailId,
      data.messageGraphId,
      data.attachmentGraphId,
      data.fileName ?? null,
      data.contentType ?? null,
      data.size ?? null,
      data.isInline ?? false,
    ]
  );
  return toRow(res.rows[0]);
}

async function insertMany(client, emailId, messageGraphId, attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
  const rows = [];
  for (const a of attachments) {
    const r = await insert(client, {
      emailId,
      messageGraphId,
      attachmentGraphId: a.id,
      fileName: a.name,
      contentType: a.contentType,
      size: a.size,
      isInline: a.isInline === true,
    });
    rows.push(r);
  }
  return rows;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByEmailId(client, emailId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE email_id = $1 ORDER BY id ASC`,
    [emailId]
  );
  return res.rows.map(toRow);
}

/** Attachments for multiple emails (e.g. all messages in a thread). Order: email_id, id. */
async function findByEmailIds(client, emailIds) {
  if (!Array.isArray(emailIds) || emailIds.length === 0) return [];
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE email_id = ANY($1::uuid[]) ORDER BY email_id ASC, id ASC`,
    [emailIds]
  );
  return res.rows.map(toRow);
}

/** Lookup by CRM attachment id or Graph attachment id within a set of emails. */
async function findByIdOrGraphIdInEmails(client, emailIds, attachmentId) {
  if (!attachmentId || !Array.isArray(emailIds) || emailIds.length === 0) return null;
  const byId = await findById(client, attachmentId);
  if (byId && emailIds.some((eid) => normalizeId(eid) === normalizeId(byId.emailId))) {
    return byId;
  }
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE email_id = ANY($1::uuid[]) AND attachment_graph_id = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [emailIds, String(attachmentId)]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Insert Graph attachment metadata rows that are not already stored for this email. */
async function upsertManyFromGraph(client, emailId, messageGraphId, attachments) {
  if (!emailId) return [];
  const existing = await findByEmailId(client, emailId);
  const byGraphId = new Map(
    existing.filter((a) => a.attachmentGraphId).map((a) => [a.attachmentGraphId, a])
  );
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return existing;
  }
  for (const a of attachments) {
    if (!a?.id || byGraphId.has(a.id)) continue;
    const row = await insert(client, {
      emailId,
      messageGraphId: messageGraphId || null,
      attachmentGraphId: a.id,
      fileName: a.name ?? a.fileName ?? null,
      contentType: a.contentType ?? null,
      size: a.size ?? null,
      isInline: a.isInline === true,
    });
    byGraphId.set(a.id, row);
  }
  return [...byGraphId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

module.exports = {
  insert,
  insertMany,
  upsertManyFromGraph,
  findById,
  findByEmailId,
  findByEmailIds,
  findByIdOrGraphIdInEmails,
  toRow,
};
