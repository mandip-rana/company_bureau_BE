const { query } = require('../index');
const { requireId, normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'client_contacts';

const BASE_SELECT = `
  cc.id,
  cc.client_id,
  cc.first_name,
  cc.last_name,
  cc.email,
  cc.phone,
  cc.phone_country_code,
  cc.job_title,
  cc.notes,
  cc.is_primary,
  cc.created_by_user_id,
  cc.created_by_pa_client_id,
  cc.updated_by_user_id,
  cc.updated_by_pa_client_id,
  cc.created_at,
  cc.updated_at,
  cu.first_name AS creator_user_first_name,
  cu.last_name AS creator_user_last_name,
  pu.firm_name AS creator_pa_firm_name
`;

const BASE_FROM = `
  FROM ${TABLE} cc
  LEFT JOIN users cu ON cu.id = cc.created_by_user_id
  LEFT JOIN pa_clients pu ON pu.id = cc.created_by_pa_client_id
`;

function mapRow(row) {
  if (!row) return null;
  const creatorUserName = [row.creator_user_first_name, row.creator_user_last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  const createdByLabel =
    creatorUserName ||
    (row.creator_pa_firm_name ? String(row.creator_pa_firm_name).trim() : null) ||
    null;
  const createdSource = row.created_by_pa_client_id ? 'pa_portal' : row.created_by_user_id ? 'crm' : null;
  const first = String(row.first_name || '').trim();
  const last = String(row.last_name || '').trim();
  return {
    id: normalizeId(row.id),
    clientId: normalizeId(row.client_id),
    firstName: first,
    lastName: last || null,
    fullName: [first, last].filter(Boolean).join(' ').trim() || first,
    email: row.email ?? null,
    phone: row.phone ?? null,
    phoneCountryCode: row.phone_country_code ?? null,
    jobTitle: row.job_title ?? null,
    notes: row.notes ?? null,
    isPrimary: row.is_primary === true,
    createdByUserId:
      row.created_by_user_id != null ? normalizeId(row.created_by_user_id) : null,
    createdByPaClientId:
      row.created_by_pa_client_id != null ? normalizeId(row.created_by_pa_client_id) : null,
    updatedByUserId:
      row.updated_by_user_id != null ? normalizeId(row.updated_by_user_id) : null,
    updatedByPaClientId:
      row.updated_by_pa_client_id != null ? normalizeId(row.updated_by_pa_client_id) : null,
    createdByLabel,
    createdSource,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(data) {
  const res = await query(
    `INSERT INTO ${TABLE} (
       client_id, first_name, last_name, email, phone, phone_country_code,
       job_title, notes, is_primary,
       created_by_user_id, created_by_pa_client_id,
       updated_by_user_id, updated_by_pa_client_id
     )
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid, $11::uuid, $12::uuid, $13::uuid)
     RETURNING id`,
    [
      requireId(data.clientId, 'client_id'),
      data.firstName,
      data.lastName ?? null,
      data.email ?? null,
      data.phone ?? null,
      data.phoneCountryCode ?? '+353',
      data.jobTitle ?? null,
      data.notes ?? null,
      data.isPrimary === true,
      data.createdByUserId ?? null,
      data.createdByPaClientId ?? null,
      data.updatedByUserId ?? data.createdByUserId ?? null,
      data.updatedByPaClientId ?? data.createdByPaClientId ?? null,
    ]
  );
  const id = res.rows[0]?.id;
  if (!id) return null;
  return findByIdForClient(data.clientId, id);
}

async function findByIdForClient(clientId, contactId) {
  const cid = requireId(clientId, 'client_id');
  const id = requireId(contactId, 'contact_id');
  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM} WHERE cc.client_id = $1::uuid AND cc.id = $2::uuid`,
    [cid, id]
  );
  return mapRow(res.rows[0]);
}

async function listByClientId(clientId, pagination = {}) {
  const cid = requireId(clientId, 'client_id');
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} WHERE client_id = $1::uuid`,
    [cid]
  );
  const total = countRes.rows[0]?.total ?? 0;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE cc.client_id = $1::uuid
     ORDER BY cc.is_primary DESC, cc.created_at DESC, cc.id DESC
     LIMIT $2 OFFSET $3`,
    [cid, limit, offset]
  );

  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

async function searchByClientId(clientId, searchTerm, pagination = {}) {
  const cid = requireId(clientId, 'client_id');
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const raw = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const tokens = raw.split(/\s+/).filter(Boolean);

  const params = [cid];
  let idx = 2;
  const tokenSql = [];
  for (const tok of tokens) {
    const pattern = `%${tok.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;
    tokenSql.push(`(
      cc.first_name ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(cc.last_name, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(cc.email, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(cc.phone, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(cc.job_title, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(cc.notes, '') ILIKE $${idx} ESCAPE '\\'
    )`);
    params.push(pattern);
    idx++;
  }

  const where = ['cc.client_id = $1::uuid', ...tokenSql].join(' AND ');

  const countRes = await query(`SELECT COUNT(*)::int AS total FROM ${TABLE} cc WHERE ${where}`, params);
  const total = countRes.rows[0]?.total ?? 0;

  const dataParams = [...params, limit, offset];
  const limParam = dataParams.length - 1;
  const offParam = dataParams.length;

  const res = await query(
    `SELECT ${BASE_SELECT} ${BASE_FROM}
     WHERE ${where}
     ORDER BY cc.is_primary DESC, cc.created_at DESC, cc.id DESC
     LIMIT $${limParam} OFFSET $${offParam}`,
    dataParams
  );

  return {
    rows: res.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  };
}

async function updateForClient(clientId, contactId, data) {
  const cid = requireId(clientId, 'client_id');
  const id = requireId(contactId, 'contact_id');

  const fields = [];
  const params = [cid, id];
  let i = 3;

  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };

  if (data.firstName !== undefined) push('first_name', data.firstName);
  if (data.lastName !== undefined) push('last_name', data.lastName);
  if (data.email !== undefined) push('email', data.email);
  if (data.phone !== undefined) push('phone', data.phone);
  if (data.phoneCountryCode !== undefined) push('phone_country_code', data.phoneCountryCode);
  if (data.jobTitle !== undefined) push('job_title', data.jobTitle);
  if (data.notes !== undefined) push('notes', data.notes);
  if (data.isPrimary !== undefined) push('is_primary', data.isPrimary === true);
  if (data.updatedByUserId !== undefined) push('updated_by_user_id', data.updatedByUserId);
  if (data.updatedByPaClientId !== undefined) push('updated_by_pa_client_id', data.updatedByPaClientId);

  if (!fields.length) return findByIdForClient(cid, id);

  fields.push('updated_at = NOW()');

  const res = await query(
    `UPDATE ${TABLE}
     SET ${fields.join(', ')}
     WHERE client_id = $1::uuid AND id = $2::uuid
     RETURNING id`,
    params
  );
  if (!res.rows[0]?.id) return null;
  return findByIdForClient(cid, id);
}

async function deleteForClient(clientId, contactId) {
  const cid = requireId(clientId, 'client_id');
  const id = requireId(contactId, 'contact_id');
  const res = await query(
    `DELETE FROM ${TABLE} WHERE client_id = $1::uuid AND id = $2::uuid RETURNING id`,
    [cid, id]
  );
  return res.rows[0]?.id != null;
}

async function clearPrimaryForClient(clientId, exceptContactId = null) {
  const cid = requireId(clientId, 'client_id');
  if (exceptContactId) {
    await query(
      `UPDATE ${TABLE} SET is_primary = false, updated_at = NOW()
       WHERE client_id = $1::uuid AND is_primary = true AND id <> $2::uuid`,
      [cid, requireId(exceptContactId, 'contact_id')]
    );
  } else {
    await query(
      `UPDATE ${TABLE} SET is_primary = false, updated_at = NOW()
       WHERE client_id = $1::uuid AND is_primary = true`,
      [cid]
    );
  }
}

module.exports = {
  create,
  findByIdForClient,
  listByClientId,
  searchByClientId,
  updateForClient,
  deleteForClient,
  clearPrimaryForClient,
  mapRow,
};
