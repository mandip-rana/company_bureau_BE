const TABLE = 'background_job_logs';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestId: row.request_id ?? null,
    queueName: row.queue_name,
    jobName: row.job_name ?? null,
    jobId: row.job_id ?? null,
    status: row.status,
    attempt: row.attempt,
    durationMs: row.duration_ms,
    errorMessage: row.error_message ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

async function insert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (request_id, queue_name, job_name, job_id, status, attempt, duration_ms, error_message, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING *`,
    [
      data.requestId ?? null,
      data.queueName,
      data.jobName ?? null,
      data.jobId ?? null,
      data.status,
      data.attempt ?? 1,
      data.durationMs ?? null,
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
  if (filters.queueName) {
    where.push(`queue_name = $${i}`);
    params.push(filters.queueName);
    i += 1;
  }
  if (filters.status) {
    where.push(`status = $${i}`);
    params.push(filters.status);
    i += 1;
  }
  if (filters.jobId) {
    where.push(`job_id = $${i}`);
    params.push(filters.jobId);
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
