const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'stage_actions';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id == null ? null : normalizeId(row.id),
    stageId: row.stage_id == null ? null : normalizeId(row.stage_id),
    actionType: row.action_type,
    emailBodyId: row.email_body_id == null ? null : normalizeId(row.email_body_id),
    meta: row.meta && typeof row.meta === 'object' && !Buffer.isBuffer(row.meta) ? row.meta : {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(data, dbClient = null) {
  const run = dbClient && typeof dbClient.query === 'function' ? dbClient.query.bind(dbClient) : query;
  const metaJson =
    data.meta && typeof data.meta === 'object' ? JSON.stringify(data.meta) : '{}';
  const res = await run(
    `INSERT INTO ${TABLE} (stage_id, action_type, email_body_id, meta)
     VALUES ($1, $2, $3, $4::jsonb)
     RETURNING *`,
    [
      data.stageId,
      String(data.actionType || '').trim(),
      data.emailBodyId == null ? null : normalizeId(data.emailBodyId),
      metaJson,
    ]
  );
  return mapRow(res.rows[0]);
}

async function findById(id) {
  const res = await query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return mapRow(res.rows[0]);
}

async function listByStageId(stageId) {
  const res = await query(
    `SELECT * FROM ${TABLE} WHERE stage_id = $1 ORDER BY id ASC`,
    [stageId]
  );
  return res.rows.map(mapRow);
}

async function updateMeta(id, meta) {
  const metaJson = meta && typeof meta === 'object' ? JSON.stringify(meta) : '{}';
  const res = await query(
    `UPDATE ${TABLE} SET meta = $2::jsonb, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, metaJson]
  );
  return mapRow(res.rows[0]);
}

/**
 * Stage emails store the real recipient in meta.to; map thread id → to address (latest action wins).
 */
/**
 * CRM stage emails store the sent HTML in meta.message_body (GDPR-safe fallback when Graph id is stale).
 */
async function findLatestEmailBodyByIncomingEmailId(client, incomingEmailId) {
  if (!incomingEmailId) return null;
  const run = client && typeof client.query === 'function' ? client.query.bind(client) : query;
  const res = await run(
    `SELECT meta
     FROM ${TABLE}
     WHERE (meta->'email_thread'->>'incomingEmailId')::uuid = $1
     ORDER BY id DESC
     LIMIT 1`,
    [incomingEmailId]
  );
  const row = res.rows[0];
  if (!row?.meta) return null;
  const meta =
    row.meta && typeof row.meta === 'object' && !Buffer.isBuffer(row.meta)
      ? row.meta
      : typeof row.meta === 'string'
        ? JSON.parse(row.meta)
        : null;
  if (!meta) return null;
  const messageBody = meta.message_body ?? meta.messageBody ?? null;
  if (!messageBody || !String(messageBody).trim()) return null;
  return {
    messageBody: String(messageBody),
    subject: meta.subject ?? null,
  };
}

async function findLatestSendToByThreadIds(client, threadIds) {
  if (!Array.isArray(threadIds) || threadIds.length === 0) return new Map();
  const run = client && typeof client.query === 'function' ? client.query.bind(client) : query;
  const res = await run(
    `SELECT DISTINCT ON ((meta->'email_thread'->>'threadId')::uuid)
       (meta->'email_thread'->>'threadId')::uuid AS thread_id,
       lower(trim(meta->>'to')) AS to_email
     FROM ${TABLE}
     WHERE (meta->'email_thread'->>'threadId')::uuid = ANY($1::uuid[])
       AND meta->>'to' IS NOT NULL
       AND trim(meta->>'to') <> ''
     ORDER BY (meta->'email_thread'->>'threadId')::uuid, id DESC`,
    [threadIds]
  );
  const map = new Map();
  for (const row of res.rows) {
    if (row.thread_id != null && row.to_email) {
      map.set(normalizeId(row.thread_id), row.to_email);
    }
  }
  return map;
}

module.exports = {
  create,
  findById,
  listByStageId,
  updateMeta,
  findLatestSendToByThreadIds,
  findLatestEmailBodyByIncomingEmailId,
  mapRow,
};
