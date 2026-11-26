const TABLE = 'auth_audit_logs';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    requestId: row.request_id ?? null,
    portal: row.portal,
    userId: row.user_id ?? null,
    paClientId: row.pa_client_id ?? null,
    action: row.action,
    success: row.success === true,
    failureReason: row.failure_reason ?? null,
    ipHash: row.ip_hash ?? null,
    userAgent: row.user_agent ?? null,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

async function insert(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (request_id, portal, user_id, pa_client_id, action, success, failure_reason, ip_hash, user_agent, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     RETURNING *`,
    [
      data.requestId ?? null,
      data.portal || 'crm',
      data.userId ?? null,
      data.paClientId ?? null,
      data.action,
      data.success !== false,
      data.failureReason ?? null,
      data.ipHash ?? null,
      data.userAgent ?? null,
      JSON.stringify(data.metadata ?? {}),
    ]
  );
  return toRow(res.rows[0]);
}

async function list(client, filters = {}) {
  const where = [];
  const params = [];
  let i = 1;

  if (filters.portal) {
    where.push(`portal = $${i}`);
    params.push(filters.portal);
    i += 1;
  }
  if (filters.action) {
    where.push(`action = $${i}`);
    params.push(filters.action);
    i += 1;
  }
  if (filters.success === true || filters.success === false) {
    where.push(`success = $${i}`);
    params.push(filters.success);
    i += 1;
  }
  if (filters.userId) {
    where.push(`user_id = $${i}`);
    params.push(filters.userId);
    i += 1;
  }
  if (filters.paClientId) {
    where.push(`pa_client_id = $${i}`);
    params.push(filters.paClientId);
    i += 1;
  }
  if (filters.requestId) {
    where.push(`request_id = $${i}`);
    params.push(filters.requestId);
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
