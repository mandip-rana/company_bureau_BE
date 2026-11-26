const { normalizeId, normalizeIds, isValidId } = require('../../shared/utils/id.util.js');

const TABLE = 'task_checklist_items';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    taskId: row.task_id != null ? normalizeId(row.task_id) : null,
    title: row.title != null ? String(row.title) : '',
    isCompleted: row.is_completed === true,
    completedAt: row.completed_at ?? null,
    completedByUserId: row.completed_by_user_id != null ? normalizeId(row.completed_by_user_id) : null,
    sortOrder: row.sort_order != null ? Number(row.sort_order) : 0,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

async function listByTaskId(client, taskId) {
  const tid = normalizeId(taskId);
  if (!tid || !isValidId(tid)) return [];
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE task_id = $1
     ORDER BY sort_order ASC, created_at ASC`,
    [tid]
  );
  return res.rows.map(mapRow);
}

async function listByTaskIds(client, taskIds) {
  const ids = normalizeIds(taskIds || []);
  if (!ids.length) return new Map();
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE task_id = ANY($1::uuid[])
     ORDER BY task_id ASC, sort_order ASC, created_at ASC`,
    [ids]
  );
  const byTaskId = new Map();
  for (const row of res.rows) {
    const mapped = mapRow(row);
    const key = mapped.taskId;
    if (!key) continue;
    if (!byTaskId.has(key)) byTaskId.set(key, []);
    byTaskId.get(key).push(mapped);
  }
  return byTaskId;
}

async function countPendingByTaskId(client, taskId) {
  const tid = normalizeId(taskId);
  if (!tid || !isValidId(tid)) return 0;
  const res = await client.query(
    `SELECT COUNT(*)::int AS c
     FROM ${TABLE}
     WHERE task_id = $1
       AND is_completed = false`,
    [tid]
  );
  return res.rows[0]?.c ?? 0;
}

async function create(client, { taskId, title }) {
  const tid = normalizeId(taskId);
  const ttl = String(title || '').trim();
  if (!tid || !isValidId(tid) || !ttl) return null;
  const res = await client.query(
    `INSERT INTO ${TABLE} (task_id, title, sort_order)
     VALUES (
       $1,
       $2,
       COALESCE((SELECT MAX(sort_order) + 1 FROM ${TABLE} WHERE task_id = $1), 0)
     )
     RETURNING *`,
    [tid, ttl]
  );
  return mapRow(res.rows[0]);
}

async function findByIdForTask(client, taskId, itemId) {
  const tid = normalizeId(taskId);
  const iid = normalizeId(itemId);
  if (!tid || !iid || !isValidId(tid) || !isValidId(iid)) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE id = $1 AND task_id = $2
     LIMIT 1`,
    [iid, tid]
  );
  return mapRow(res.rows[0]);
}

async function updateByIdForTask(client, taskId, itemId, patch = {}) {
  const tid = normalizeId(taskId);
  const iid = normalizeId(itemId);
  if (!tid || !iid || !isValidId(tid) || !isValidId(iid)) return null;
  const sets = [];
  const vals = [iid, tid];
  let i = 3;

  if (patch.title !== undefined) {
    sets.push(`title = $${i++}`);
    vals.push(String(patch.title || '').trim());
  }
  if (patch.isCompleted !== undefined) {
    const isCompleted = patch.isCompleted === true;
    sets.push(`is_completed = $${i++}`);
    vals.push(isCompleted);
    sets.push(`completed_at = $${i++}`);
    vals.push(isCompleted ? new Date() : null);
    sets.push(`completed_by_user_id = $${i++}`);
    vals.push(isCompleted ? (patch.completedByUserId ?? null) : null);
  }
  if (!sets.length) {
    return findByIdForTask(client, tid, iid);
  }
  sets.push(`updated_at = NOW()`);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${sets.join(', ')}
     WHERE id = $1 AND task_id = $2
     RETURNING *`,
    vals
  );
  return mapRow(res.rows[0]);
}

async function deleteByIdForTask(client, taskId, itemId) {
  const tid = normalizeId(taskId);
  const iid = normalizeId(itemId);
  if (!tid || !iid || !isValidId(tid) || !isValidId(iid)) return null;
  const res = await client.query(
    `DELETE FROM ${TABLE}
     WHERE id = $1 AND task_id = $2
     RETURNING *`,
    [iid, tid]
  );
  return mapRow(res.rows[0]);
}

module.exports = {
  mapRow,
  listByTaskId,
  listByTaskIds,
  countPendingByTaskId,
  create,
  findByIdForTask,
  updateByIdForTask,
  deleteByIdForTask,
};
