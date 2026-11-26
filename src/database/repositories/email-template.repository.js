const { query } = require('../index');

const TABLE = 'email_templates';

function mapTemplateRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    templateCode: row.template_code,
    name: row.name,
    subject: row.subject ?? null,
    design: row.design_json,
    layoutJson: row.layout_json ?? null,
    html: row.html,
    variables: row.variables ?? [],
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTemplateListRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    templateCode: row.template_code,
    name: row.name,
    subject: row.subject ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findById(clientOrPool, { id }) {
  const res = await clientOrPool.query(
    `SELECT id, template_code, name, subject, design_json, layout_json, html, variables,
            is_active, created_at, updated_at
     FROM ${TABLE}
     WHERE id = $1 AND is_deleted = false`,
    [id]
  );
  return mapTemplateRow(res.rows[0]);
}

async function generateTemplateCode(client) {
  // Best-effort "last row" style generation, but still safe with UNIQUE(template_code) + retry in service.
  const res = await client.query(
    `SELECT template_code
     FROM ${TABLE}
     WHERE template_code ~ '^TM[0-9]+$'
     ORDER BY id DESC
     LIMIT 1`,
    []
  );
  const last = res.rows[0]?.template_code ?? null;
  const m = typeof last === 'string' ? last.match(/^TM([0-9]+)$/) : null;
  const nextNum = m ? parseInt(m[1], 10) + 1 : 1;
  const seq = String(nextNum).padStart(5, '0');
  return `TM${seq}`;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (template_code, name, subject, design_json, layout_json, html, variables,
       created_by_user_id, updated_by_user_id, is_active, is_deleted)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false)
     RETURNING id, template_code, name, subject, design_json, layout_json, html, variables,
               is_active, created_at, updated_at`,
    [
      data.templateCode,
      data.name,
      data.subject ?? null,
      JSON.stringify(data.design),
      data.layoutJson != null ? JSON.stringify(data.layoutJson) : null,
      data.html,
      JSON.stringify(data.variables ?? []),
      data.createdByUserId,
      data.updatedByUserId ?? null,
      data.isActive === false ? false : true,
    ]
  );
  return mapTemplateRow(res.rows[0]);
}

async function list(clientOrPool, { page, limit, search, sortBy, sortOrder }) {
  const iPage = Math.max(1, Number(page) || 1);
  const iLimit = Math.min(Math.max(1, Number(limit) || 20), 100);
  const offset = (iPage - 1) * iLimit;

  const validSort = ['created_at', 'updated_at', 'name'].includes(sortBy) ? sortBy : 'created_at';
  const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';

  const where = ['is_deleted = false'];
  const params = [];
  let idx = 1;

  if (search && String(search).trim()) {
    where.push(`(name ILIKE $${idx} OR subject ILIKE $${idx})`);
    params.push(`%${String(search).trim()}%`);
    idx++;
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} ${whereSql}`,
    params
  );

  const res = await clientOrPool.query(
    `SELECT id, template_code, name, subject, is_active, created_at, updated_at
     FROM ${TABLE}
     ${whereSql}
     ORDER BY ${validSort} ${order}
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, iLimit, offset]
  );

  return {
    rows: res.rows.map(mapTemplateListRow).filter(Boolean),
    total: countRes.rows[0]?.total ?? 0,
  };
}

async function update(client, { id, updatedByUserId, patch }) {
  const keys = [];
  const params = [];
  let idx = 1;

  if (patch.name !== undefined) {
    keys.push(`name = $${idx}`);
    params.push(patch.name);
    idx++;
  }
  if (patch.subject !== undefined) {
    keys.push(`subject = $${idx}`);
    params.push(patch.subject);
    idx++;
  }
  if (patch.design !== undefined) {
    keys.push(`design_json = $${idx}`);
    params.push(JSON.stringify(patch.design));
    idx++;
  }
  if (patch.layoutJson !== undefined) {
    keys.push(`layout_json = $${idx}`);
    params.push(patch.layoutJson != null ? JSON.stringify(patch.layoutJson) : null);
    idx++;
  }
  if (patch.html !== undefined) {
    keys.push(`html = $${idx}`);
    params.push(patch.html);
    idx++;
  }
  if (patch.variables !== undefined) {
    keys.push(`variables = $${idx}`);
    params.push(JSON.stringify(patch.variables));
    idx++;
  }
  if (patch.isActive !== undefined) {
    keys.push(`is_active = $${idx}`);
    params.push(patch.isActive === true);
    idx++;
  }

  if (keys.length === 0) return findById(client, { id });

  // update updated_by_user_id, then WHERE id.
  params.push(updatedByUserId ?? null); // updated_by_user_id
  idx++;
  params.push(id); // WHERE id
  idx++;

  const updatedByPlaceholder = idx - 2;
  const idPlaceholder = idx - 1;

  // updated_at gets refreshed by trigger; we set it explicitly here too.
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${keys.join(', ')},
         updated_by_user_id = $${updatedByPlaceholder},
         updated_at = NOW()
     WHERE id = $${idPlaceholder}
       AND is_deleted = false
     RETURNING id, template_code, name, subject, design_json, layout_json, html, variables,
               is_active, created_at, updated_at`,
    params
  );

  return mapTemplateRow(res.rows[0]);
}

async function softDelete(client, { id, deletedByUserId }) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_deleted = true,
         deleted_at = NOW(),
         deleted_by_user_id = $2,
         is_active = false,
         updated_at = NOW()
     WHERE id = $1 AND is_deleted = false
     RETURNING id`,
    [id, deletedByUserId ?? null]
  );
  return res.rowCount > 0;
}

module.exports = {
  findById,
  list,
  create,
  update,
  softDelete,
  generateTemplateCode,
};

