const TABLE = 'integration_request_logs';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestId: row.request_id ?? null,
    integration: row.integration,
    operation: row.operation,
    method: row.method ?? null,
    endpoint: row.endpoint,
    statusCode: row.status_code,
    success: row.success === true,
    durationMs: row.duration_ms,
    retryCount: row.retry_count,
    errorMessage: row.error_message ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

async function insert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (request_id, integration, operation, method, endpoint, status_code, success, duration_ms, retry_count, error_message, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
     RETURNING *`,
    [
      data.requestId ?? null,
      data.integration,
      data.operation,
      data.method ?? null,
      data.endpoint,
      data.statusCode ?? null,
      data.success !== false,
      data.durationMs ?? null,
      data.retryCount ?? 0,
      data.errorMessage ?? null,
      JSON.stringify(data.metadata ?? {}),
    ]
  );
  return toRow(res.rows[0]);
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
  if (filters.integration) {
    where.push(`integration = $${i}`);
    params.push(filters.integration);
    i += 1;
  }
  if (filters.success === true || filters.success === false) {
    where.push(`success = $${i}`);
    params.push(filters.success);
    i += 1;
  }
  if (filters.operation) {
    where.push(`operation ILIKE $${i}`);
    params.push(`%${filters.operation}%`);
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
  list,
  toRow,
};
