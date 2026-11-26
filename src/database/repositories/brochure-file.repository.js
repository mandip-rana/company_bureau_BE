const TABLE = 'brochure_files';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    folder: row.folder,
    fileName: row.file_name,
    fileUrl: row.file_url,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (folder, file_name, file_url)
     VALUES ($1, $2, $3)
     RETURNING id, folder, file_name, file_url, created_at`,
    [data.folder, data.fileName ?? null, data.fileUrl]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(
    `SELECT id, folder, file_name, file_url, created_at FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByIds(client, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const res = await client.query(
    `SELECT id, folder, file_name, file_url, created_at
     FROM ${TABLE}
     WHERE id = ANY($1::uuid[])
     ORDER BY array_position($1::uuid[], id)`,
    [ids]
  );
  return res.rows.map(toRow);
}

async function listByFolder(client, folder) {
  const res = await client.query(
    `SELECT id, folder, file_name, file_url, created_at
     FROM ${TABLE}
     WHERE folder = $1
     ORDER BY created_at DESC, id DESC`,
    [folder]
  );
  return res.rows.map(toRow);
}

async function listAll(client) {
  const res = await client.query(
    `SELECT id, folder, file_name, file_url, created_at
     FROM ${TABLE}
     ORDER BY created_at DESC, id DESC`
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  create,
  findById,
  findByIds,
  listByFolder,
  listAll,
};

