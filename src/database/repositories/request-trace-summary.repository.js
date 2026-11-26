const TABLE = 'request_trace_summaries';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestId: row.request_id,
    method: row.method,
    route: row.route,
    path: row.path,
    statusCode: row.status_code,
    durationMs: row.duration_ms,
    actorType: row.actor_type,
    actorId: row.actor_id ?? null,
    ipHash: row.ip_hash ?? null,
    userAgent: row.user_agent ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: row.created_at,
  };
}

async function insert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (request_id, method, route, path, status_code, duration_ms, actor_type, actor_id, ip_hash, user_agent, error_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [
      data.requestId,
      data.method,
      data.route,
      data.path,
      data.statusCode,
      data.durationMs ?? null,
      data.actorType || 'anonymous',
      data.actorId ?? null,
      data.ipHash ?? null,
      data.userAgent ?? null,
      data.errorMessage ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function findByRequestId(client, requestId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE request_id = $1 ORDER BY created_at DESC`,
    [requestId]
  );
  return res.rows.map(toRow);
}

async function list(client, filters = {}) {
  const where = [];
  const params = [];
  let i = 1;

  if (filters.requestId) {
    where.push(`request_id = $${i}`);
    params.push(filters.requestId);
    i += 1;
  }
  if (filters.statusMin != null) {
    where.push(`status_code >= $${i}`);
    params.push(filters.statusMin);
    i += 1;
  }
  if (filters.statusMax != null) {
    where.push(`status_code <= $${i}`);
    params.push(filters.statusMax);
    i += 1;
  }
  if (filters.method) {
    where.push(`UPPER(method) = UPPER($${i})`);
    params.push(filters.method);
    i += 1;
  }
  if (filters.route) {
    where.push(`route ILIKE $${i}`);
    params.push(`%${filters.route}%`);
    i += 1;
  }
  if (filters.actorType) {
    where.push(`actor_type = $${i}`);
    params.push(filters.actorType);
    i += 1;
  }
  if (filters.actorId) {
    where.push(`actor_id = $${i}`);
    params.push(filters.actorId);
    i += 1;
  }
  if (filters.from) {
    where.push(`created_at >= $${i}`);
    params.push(filters.from);
    i += 1;
  }
  if (filters.to) {
    where.push(`created_at <= $${i}`);
    params.push(filters.to);
    i += 1;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100);
  const page = Math.max(Number(filters.page) || 1, 1);
  const offset = (page - 1) * limit;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} ${whereSql}`,
    params
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await client.query(
    `SELECT * FROM ${TABLE} ${whereSql}
     ORDER BY created_at DESC
     LIMIT $${i} OFFSET $${i + 1}`,
    [...params, limit, offset]
  );

  return { items: res.rows.map(toRow), total, page, limit };
}

module.exports = {
  insert,
  findByRequestId,
  list,
  toRow,
};
