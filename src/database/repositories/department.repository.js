const { parseOptionalId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'departments';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function list() {
  const res = await query(
    `SELECT id, name, description, created_at, updated_at FROM ${TABLE} ORDER BY name ASC`
  );
  return res.rows.map(toRow);
}

async function findById(id) {
  const deptId = parseOptionalId(id);
  if (!deptId) return null;
  const res = await query(
    `SELECT id, name, description, created_at, updated_at FROM ${TABLE} WHERE id = $1`,
    [deptId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByName(name) {
  const res = await query(
    `SELECT id, name, description, created_at, updated_at FROM ${TABLE} WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
    [name]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Batch fetch departments by ids. */
async function findByIds(clientOrPool, ids) {
  const client = clientOrPool;
  if (!ids || ids.length === 0) return [];
  const res = await client.query(
    `SELECT id, name, description, created_at, updated_at FROM ${TABLE} WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  return res.rows.map(toRow);
}

async function create(clientOrPool, data) {
  const client = clientOrPool;
  const res = await client.query(
    `INSERT INTO ${TABLE} (name, description)
     VALUES ($1, $2)
     RETURNING id, name, description, created_at, updated_at`,
    [data.name?.trim() ?? '', data.description?.trim() || null]
  );
  return toRow(res.rows[0]);
}

async function update(clientOrPool, id, data) {
  const deptId = parseOptionalId(id);
  if (!deptId) return null;
  const client = clientOrPool;
  const res = await client.query(
    `UPDATE ${TABLE}
     SET name = COALESCE($2, name), description = COALESCE($3, description), updated_at = now()
     WHERE id = $1
     RETURNING id, name, description, created_at, updated_at`,
    [deptId, data.name?.trim() ?? null, data.description !== undefined ? data.description?.trim() || null : undefined]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deleteById(clientOrPool, id) {
  const deptId = parseOptionalId(id);
  if (!deptId) return false;
  const client = clientOrPool;
  const res = await client.query(`DELETE FROM ${TABLE} WHERE id = $1 RETURNING id`, [deptId]);
  return res.rowCount > 0;
}

module.exports = {
  toRow,
  list,
  findById,
  findByIds,
  findByName,
  create,
  update,
  deleteById,
};
