/**
 * order_notes: notes linked to orders (same pattern as lead_notes).
 */

const TABLE = 'order_notes';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderId: row.order_id,
    note: row.note,
    createdByUserId: row.created_by_user_id,
    isSystemGenerated: row.is_system_generated === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (order_id, note, created_by_user_id, is_system_generated)
     VALUES ($1, $2, $3, $4)
     RETURNING id, order_id, note, created_by_user_id, is_system_generated, created_at, updated_at`,
    [
      data.orderId,
      data.note,
      data.createdByUserId ?? null,
      data.isSystemGenerated ?? false,
    ]
  );
  return toRow(res.rows[0]);
}

async function listByOrderIdWithUser(client, orderId) {
  const res = await client.query(
    `SELECT
       ord.id,
       ord.note,
       ord.created_at,
       ord.is_system_generated,
       ord.created_by_user_id,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} ord
     LEFT JOIN users u ON ord.created_by_user_id = u.id
     WHERE ord.order_id = $1
     ORDER BY ord.created_at DESC`,
    [orderId]
  );
  return res.rows;
}

async function findByIdWithUser(client, noteId) {
  const res = await client.query(
    `SELECT
       ord.id,
       ord.order_id,
       ord.note,
       ord.created_at,
       ord.is_system_generated,
       ord.created_by_user_id,
       u.first_name AS user_first_name,
       u.last_name AS user_last_name
     FROM ${TABLE} ord
     LEFT JOIN users u ON ord.created_by_user_id = u.id
     WHERE ord.id = $1
     LIMIT 1`,
    [noteId]
  );
  return res.rows[0] || null;
}

module.exports = {
  create,
  listByOrderIdWithUser,
  findByIdWithUser,
  toRow,
};
