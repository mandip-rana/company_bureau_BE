const TABLE = 'email_mail_bodies';

function mapMailBodyRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    subject: row.subject,
    body: row.body,
    serviceKey: row.service_key ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMailBodyListRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    serviceKey: row.service_key ?? null,
  };
}

async function findStandard(clientOrPool) {
  const columns = await clientOrPool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name IN ('is_standard','key')`,
    [TABLE]
  );
  const colSet = new Set(columns.rows.map((r) => r.column_name));
  const hasIsStandard = colSet.has('is_standard');
  const hasKey = colSet.has('key');

  // Prefer the most explicit identifier available.
  if (hasIsStandard) {
    const res = await clientOrPool.query(
      `SELECT id, name, subject, body, service_key, created_at, updated_at
       FROM ${TABLE}
       WHERE is_standard = true AND is_deleted = false
       LIMIT 1`
    );
    if (res.rows[0]) return mapMailBodyRow(res.rows[0]);
  }

  if (hasKey) {
    const res = await clientOrPool.query(
      `SELECT id, name, subject, body, service_key, created_at, updated_at
       FROM ${TABLE}
       WHERE key = 'standard' AND is_deleted = false
       LIMIT 1`
    );
    if (res.rows[0]) return mapMailBodyRow(res.rows[0]);
  }

  // Final fallback: use the canonical name (works when both columns are absent).
  const res = await clientOrPool.query(
    `SELECT id, name, subject, body, service_key, created_at, updated_at
     FROM ${TABLE}
     WHERE name = 'Standard Mail Body' AND is_deleted = false
     LIMIT 1`
  );
  return mapMailBodyRow(res.rows[0]);
}

async function list(clientOrPool, { page, limit, search, serviceKey }) {
  const iPage = Math.max(1, Number(page) || 1);
  const iLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
  const offset = (iPage - 1) * iLimit;

  const where = ['is_deleted = false'];
  const params = [];
  let idx = 1;

  const sk = serviceKey != null && String(serviceKey).trim() ? String(serviceKey).trim() : '';
  if (sk) {
    where.push(`service_key = $${idx}`);
    params.push(sk);
    idx++;
  }

  if (search && String(search).trim()) {
    where.push(`name ILIKE $${idx}`);
    params.push(`%${String(search).trim()}%`);
    idx++;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} ${whereSql}`,
    params
  );

  const res = await clientOrPool.query(
    `SELECT id, name, service_key
     FROM ${TABLE}
     ${whereSql}
     ORDER BY updated_at DESC, created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, iLimit, offset]
  );

  return {
    rows: res.rows.map(mapMailBodyListRow).filter(Boolean),
    total: countRes.rows[0]?.total ?? 0,
  };
}

async function findById(clientOrPool, { id }) {
  const res = await clientOrPool.query(
    `SELECT id, name, subject, body, service_key, created_at, updated_at
     FROM ${TABLE}
     WHERE id = $1 AND is_deleted = false`,
    [id]
  );
  return mapMailBodyRow(res.rows[0]);
}

async function findByName(clientOrPool, name) {
  const n = String(name || '').trim();
  if (!n) return null;
  const res = await clientOrPool.query(
    `SELECT id, name, subject, body, service_key, created_at, updated_at
     FROM ${TABLE}
     WHERE name = $1 AND is_deleted = false
     ORDER BY id ASC
     LIMIT 1`,
    [n]
  );
  return mapMailBodyRow(res.rows[0]);
}

async function updateById(client, { id, updatedByUserId, patch }) {
  const keys = [];
  const params = [];

  if (patch.name !== undefined) {
    keys.push(`name = $${params.length + 1}`);
    params.push(patch.name);
  }
  if (patch.subject !== undefined) {
    keys.push(`subject = $${params.length + 1}`);
    params.push(patch.subject);
  }
  if (patch.body !== undefined) {
    keys.push(`body = $${params.length + 1}`);
    params.push(patch.body);
  }
  if (patch.service_key !== undefined) {
    keys.push(`service_key = $${params.length + 1}`);
    params.push(patch.service_key);
  }

  if (keys.length === 0) return findById(client, { id });

  keys.push(`updated_by_user_id = $${params.length + 1}`);
  params.push(updatedByUserId ?? null);

  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${keys.join(', ')},
         updated_at = NOW()
     WHERE id = $${params.length + 1}
       AND is_deleted = false
     RETURNING id, name, subject, body, service_key, created_at, updated_at`,
    [...params, id]
  );

  return mapMailBodyRow(res.rows[0]);
}

async function createStandard(client, { createdByUserId, updatedByUserId, payload }) {
  const columns = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name IN ('is_standard','key')`,
    [TABLE]
  );
  const colSet = new Set(columns.rows.map((r) => r.column_name));
  const hasIsStandard = colSet.has('is_standard');
  const hasKey = colSet.has('key');

  const serviceKeyVal = payload.service_key !== undefined ? payload.service_key : null;

  if (hasIsStandard) {
    const res = await client.query(
      `INSERT INTO ${TABLE}
         (is_standard, name, subject, body, service_key, created_by_user_id, updated_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, name, subject, body, service_key, created_at, updated_at`,
      [
        true,
        payload.name,
        payload.subject,
        payload.body,
        serviceKeyVal,
        createdByUserId ?? null,
        updatedByUserId ?? null,
      ]
    );
    return mapMailBodyRow(res.rows[0]);
  }

  if (hasKey) {
    const res = await client.query(
      `INSERT INTO ${TABLE}
         (key, name, subject, body, service_key, created_by_user_id, updated_by_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, name, subject, body, service_key, created_at, updated_at`,
      [
        'standard',
        payload.name,
        payload.subject,
        payload.body,
        serviceKeyVal,
        createdByUserId ?? null,
        updatedByUserId ?? null,
      ]
    );
    return mapMailBodyRow(res.rows[0]);
  }

  // Final fallback: insert without key/is_standard columns.
  const res = await client.query(
    `INSERT INTO ${TABLE}
       (name, subject, body, service_key, created_by_user_id, updated_by_user_id)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id, name, subject, body, service_key, created_at, updated_at`,
    [
      payload.name,
      payload.subject,
      payload.body,
      serviceKeyVal,
      createdByUserId ?? null,
      updatedByUserId ?? null,
    ]
  );
  return mapMailBodyRow(res.rows[0]);
}

async function upsertStandard(client, { createdByUserId, updatedByUserId, payload }) {
  const existing = await findStandard(client);
  if (!existing) {
    return createStandard(client, { createdByUserId, updatedByUserId, payload });
  }

  const patch = {
    name: payload.name,
    subject: payload.subject,
    body: payload.body,
  };
  if (payload.service_key !== undefined) {
    patch.service_key = payload.service_key;
  }

  return updateById(client, {
    id: existing.id,
    updatedByUserId,
    patch,
  });
}

module.exports = {
  list,
  findById,
  findByName,
  updateById,
  findStandard,
  upsertStandard,
};

