const { query } = require('../index');

const TABLE = 'sections';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    createdAt: row.created_at,
  };
}

async function list() {
  const res = await query(
    `SELECT id, key, name, created_at FROM ${TABLE} ORDER BY name ASC`
  );
  return res.rows.map(toRow);
}

async function findById(id) {
  const res = await query(
    `SELECT id, key, name, created_at FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByKey(key) {
  const res = await query(
    `SELECT id, key, name, created_at FROM ${TABLE} WHERE key = $1 LIMIT 1`,
    [key]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  list,
  findById,
  findByKey,
};
