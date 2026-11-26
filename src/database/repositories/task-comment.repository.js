const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'task_comment';
const MENTION_TABLE = 'task_comment_mention';

function toRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    authorUserId: row.author_user_id,
    body: row.body,
    isDeleted: row.is_deleted === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorFirstName: row.author_first_name ?? null,
    authorLastName: row.author_last_name ?? null,
    authorProfileImageUrl: row.author_profile_image_url ?? null,
  };
}

async function create(client, { taskId, authorUserId, body }) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (task_id, author_user_id, body)
     VALUES ($1, $2, $3)
     RETURNING id, task_id, author_user_id, body, is_deleted, created_at, updated_at`,
    [taskId, authorUserId, body]
  );
  return toRow(res.rows[0]);
}

async function insertMentions(client, commentId, userIds) {
  if (!userIds || !userIds.length) return;
  const unique = [...new Set(normalizeIds(userIds))];
  for (const uid of unique) {
    await client.query(
      `INSERT INTO ${MENTION_TABLE} (task_comment_id, mentioned_user_id)
       VALUES ($1, $2)
       ON CONFLICT (task_comment_id, mentioned_user_id) DO NOTHING`,
      [commentId, uid]
    );
  }
}

async function listByTaskId(client, taskId) {
  const res = await client.query(
    `SELECT c.id, c.task_id, c.author_user_id, c.body, c.is_deleted, c.created_at, c.updated_at,
            u.first_name AS author_first_name, u.last_name AS author_last_name,
            u.profile_image_url AS author_profile_image_url
     FROM ${TABLE} c
     JOIN users u ON u.id = c.author_user_id
     WHERE c.task_id = $1 AND c.is_deleted = false
     ORDER BY c.created_at ASC, c.id ASC`,
    [taskId]
  );
  return res.rows.map(toRow);
}

async function findById(client, id) {
  const res = await client.query(
    `SELECT c.id, c.task_id, c.author_user_id, c.body, c.is_deleted, c.created_at, c.updated_at,
            u.first_name AS author_first_name, u.last_name AS author_last_name,
            u.profile_image_url AS author_profile_image_url
     FROM ${TABLE} c
     JOIN users u ON u.id = c.author_user_id
     WHERE c.id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateBody(client, id, body) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET body = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND is_deleted = false
     RETURNING id, task_id, author_user_id, body, is_deleted, created_at, updated_at`,
    [id, body]
  );
  if (!res.rows[0]) return null;
  const row = res.rows[0];
  const u = await client.query(`SELECT first_name, last_name, profile_image_url FROM users WHERE id = $1`, [
    row.author_user_id,
  ]);
  const ur = u.rows[0] || {};
  return toRow({
    ...row,
    author_first_name: ur.first_name,
    author_last_name: ur.last_name,
    author_profile_image_url: ur.profile_image_url,
  });
}

async function softDelete(client, id) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_deleted = true, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND is_deleted = false
     RETURNING id`,
    [id]
  );
  return !!res.rows[0];
}

async function listMentionsByCommentIds(client, commentIds) {
  const ids = commentIds.map(Number).filter((n) => !Number.isNaN(n) && n > 0);
  if (!ids.length) return new Map();
  const res = await client.query(
    `SELECT task_comment_id, mentioned_user_id FROM ${MENTION_TABLE}
     WHERE task_comment_id = ANY($1::uuid[])`,
    [ids]
  );
  const map = new Map();
  for (const row of res.rows) {
    const cid = String(row.task_comment_id);
    if (!map.has(cid)) map.set(cid, []);
    map.get(cid).push(Number(row.mentioned_user_id));
  }
  return map;
}

module.exports = {
  create,
  insertMentions,
  listByTaskId,
  findById,
  updateBody,
  softDelete,
  listMentionsByCommentIds,
};
