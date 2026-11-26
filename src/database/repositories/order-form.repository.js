const TABLE = 'order_form';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    link: row.link,
    order_key: row.order_key ?? null,
    order_value: row.order_value ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (name, link)
     VALUES ($1, $2)
     RETURNING id, name, link, order_key, order_value, created_at, updated_at`,
    [data.name, data.link]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(
    `SELECT id, name, link, order_key, order_value, created_at, updated_at FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByIds(client, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const res = await client.query(
    `SELECT id, name, link, order_key, order_value, created_at, updated_at
     FROM ${TABLE}
     WHERE id = ANY($1::uuid[])
     ORDER BY array_position($1::uuid[], id)`,
    [ids]
  );
  return res.rows.map(toRow);
}

async function listAll(client) {
  const res = await client.query(
    `SELECT id, name, link, order_key, order_value, created_at, updated_at
     FROM ${TABLE}
     ORDER BY name ASC`
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  create,
  findById,
  findByIds,
  listAll,
};
