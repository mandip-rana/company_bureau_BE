const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'clients';

/** Distinct orders per CRM client: direct orders.client_id plus orders linked through leads.client_id. */
const ORDERS_PER_CLIENT_SUBQUERY = `
  SELECT d.client_id, COUNT(DISTINCT d.order_id)::int AS total_orders
  FROM (
    SELECT o.id AS order_id, o.client_id AS client_id
    FROM orders o
    WHERE o.client_id IS NOT NULL
    UNION
    SELECT o.id, l.client_id
    FROM orders o
    INNER JOIN leads l ON l.id = o.lead_id
    WHERE l.client_id IS NOT NULL
  ) d
  WHERE d.client_id IS NOT NULL
  GROUP BY d.client_id
`;

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientCode: row.client_code,
    enquiryId: row.enquiry_id,
    companyName: row.company_name,
    registeredCompanyNameLocked: row.registered_company_name_locked === true,
    companyType: row.company_type ?? null,
    industry: row.industry ?? null,
    clientType: row.client_type ?? null,
    clientSource: row.client_source ?? null,
    sourceWebsite: row.source_website ?? null,
    companyNo: row.company_no != null ? String(row.company_no).trim() || null : null,
    dateOfIncorporation: row.date_of_incorporation ?? null,
    primaryContactName: row.primary_contact_name,
    contactName: row.contact_name ?? row.primary_contact_name ?? null,
    email: row.email,
    phone: row.phone,
    address: {
      addressLine1: row.address_line_1 ?? null,
      addressLine2: row.address_line_2 ?? null,
      city: row.city ?? null,
      postalCode: row.postal_code ?? null,
      state: row.state ?? null,
      country: row.country ?? null,
    },
    marketingPreferences: {
      consent: row.marketing_consent ?? null,
      optOut: row.marketing_opt_out ?? null,
    },
    isActive: row.is_active === true,
    isRelianceLetter: row.is_reliance_letter === true,
    clientAmlIdentityLocked: row.client_aml_identity_locked === true,
    convertedAt: row.converted_at,
    totalOrders: row.total_orders != null ? Number(row.total_orders) : 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

async function findByEmail(client, email) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE email = $1 LIMIT 1`, [email]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** First client row whose email matches case-insensitively (trimmed). */
async function findByEmailNormalized(client, email) {
  const e = email != null ? String(email).trim() : '';
  if (!e) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE email IS NOT NULL AND TRIM(email) <> '' AND LOWER(TRIM(email)) = LOWER($1)
     ORDER BY id ASC
     LIMIT 1`,
    [e]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByEnquiryId(client, enquiryId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE enquiry_id = $1 LIMIT 1`, [enquiryId]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (client_code, enquiry_id, company_name, company_type, client_type, client_source, primary_contact_name, contact_name, email, phone,
       address_line_1, address_line_2, city, postal_code, state, country, marketing_consent, marketing_opt_out, is_active,
       is_reliance_letter, client_aml_identity_locked)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
             $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
     RETURNING *`,
    [
      data.clientCode,
      data.enquiryId ?? null,
      data.companyName ?? null,
      data.companyType ?? null,
      data.clientType ?? null,
      data.clientSource ?? null,
      data.primaryContactName ?? null,
      data.contactName ?? data.primaryContactName ?? null,
      data.email ?? null,
      data.phone ?? null,
      data.addressLine1 ?? null,
      data.addressLine2 ?? null,
      data.city ?? null,
      data.postalCode ?? null,
      data.state ?? null,
      data.country ?? null,
      data.marketingConsent ?? null,
      data.marketingOptOut ?? null,
      data.isActive ?? true,
      data.isRelianceLetter === true,
      data.clientAmlIdentityLocked === false ? false : true,
    ]
  );
  return toRow(res.rows[0]);
}

/**
 * Set client_type + is_reliance_letter and lock — only when not already locked (first conversion wins).
 */
async function applyClientAmlIdentityIfUnlocked(client, id, { clientType, isRelianceLetter }) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET client_type = $2,
         is_reliance_letter = $3,
         client_aml_identity_locked = true,
         updated_at = NOW()
     WHERE id = $1 AND client_aml_identity_locked IS NOT TRUE
     RETURNING *`,
    [id, clientType ?? null, isRelianceLetter === true]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Update AML-facing classification regardless of client_aml_identity_locked (order-form revision when `pa_aml` applies).
 */
async function updateClientAmlIdentity(client, id, { clientType, isRelianceLetter }) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET client_type = $2,
         is_reliance_letter = $3,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, clientType ?? null, isRelianceLetter === true]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function setRegisteredCompanyNameAndLock(client, id, companyName) {
  const cn =
    companyName == null || companyName === ''
      ? null
      : String(companyName).trim().slice(0, 255) || null;
  if (!cn) {
    const err = new Error('company_name is required');
    err.statusCode = 400;
    throw err;
  }
  const res = await client.query(
    `UPDATE ${TABLE}
     SET company_name = $2,
         registered_company_name_locked = true,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, cn]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(
    `SELECT c.*, COALESCE(oc.total_orders, 0)::int AS total_orders
     FROM ${TABLE} c
     LEFT JOIN (${ORDERS_PER_CLIENT_SUBQUERY}) oc ON oc.client_id = c.id
     WHERE c.id = $1`,
    [id]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Batch fetch by ids (for assignment badges). */
async function findByIds(client, ids) {
  if (!ids || ids.length === 0) return [];
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = ANY($1::uuid[])`, [ids]);
  return res.rows.map((r) => toRow(r));
}

async function list(client, pagination = {}) {
  const { page = 1, limit = 20 } = pagination;
  const offset = (page - 1) * limit;
  const countRes = await client.query(`SELECT COUNT(*)::int AS total FROM ${TABLE}`);
  const res = await client.query(
    `SELECT c.*, COALESCE(oc.total_orders, 0)::int AS total_orders
     FROM ${TABLE} c
     LEFT JOIN (${ORDERS_PER_CLIENT_SUBQUERY}) oc ON oc.client_id = c.id
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return { rows: res.rows.map(toRow), total: countRes.rows[0].total };
}

async function search(client, searchTerm = '', filters = {}, pagination = {}) {
  const { page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC' } = pagination;
  const offset = (page - 1) * limit;
  const order = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const sortMap = {
    created_at: 'c.created_at',
    company_name: 'c.company_name',
    client_type: 'c.client_type',
    client_source: 'c.client_source',
    last_activity: 'last_act.last_activity_at',
  };
  const validSort = sortMap[sortBy] || sortMap.created_at;
  const sortByLastActivity = sortBy === 'last_activity';

  const params = [];
  const conditions = [];
  let i = 1;

  if (searchTerm && String(searchTerm).trim()) {
    conditions.push(
      `(c.client_code ILIKE $${i} OR c.company_name ILIKE $${i} OR c.contact_name ILIKE $${i} OR c.email ILIKE $${i} OR c.phone ILIKE $${i})`
    );
    params.push(`%${String(searchTerm).trim()}%`);
    i += 1;
  }
  if (filters.source != null && String(filters.source).trim() !== '') {
    conditions.push(`c.client_source = $${i}`);
    params.push(String(filters.source).trim());
    i += 1;
  }
  if (filters.clientType != null && String(filters.clientType).trim() !== '') {
    conditions.push(`c.client_type = $${i}`);
    params.push(String(filters.clientType).trim());
    i += 1;
  }
  if (filters.isActive !== undefined && filters.isActive !== null) {
    conditions.push(`c.is_active = $${i}`);
    params.push(filters.isActive === true);
    i += 1;
  }
  if (filters.dateFrom instanceof Date && !Number.isNaN(filters.dateFrom.getTime())) {
    conditions.push(`c.created_at >= $${i}`);
    params.push(filters.dateFrom);
    i += 1;
  }
  if (filters.dateTo instanceof Date && !Number.isNaN(filters.dateTo.getTime())) {
    conditions.push(`c.created_at <= $${i}`);
    params.push(filters.dateTo);
    i += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const lastActivityJoin = sortByLastActivity
    ? ` LEFT JOIN (SELECT entity_id AS client_id, MAX(created_at) AS last_activity_at FROM activities WHERE entity_type = 'client' GROUP BY entity_id) last_act ON last_act.client_id = c.id`
    : '';
  const orderByClause = sortByLastActivity
    ? `ORDER BY last_act.last_activity_at ${order} NULLS LAST, c.id ${order}`
    : `ORDER BY ${validSort} ${order}`;

  const countRes = await client.query(`SELECT COUNT(*)::int AS total FROM ${TABLE} c ${where}`, params);
  params.push(limit, offset);
  const res = await client.query(
    `SELECT c.*, COALESCE(oc.total_orders, 0)::int AS total_orders
     FROM ${TABLE} c
     LEFT JOIN (${ORDERS_PER_CLIENT_SUBQUERY}) oc ON oc.client_id = c.id
     ${lastActivityJoin}
     ${where}
     ${orderByClause}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows: res.rows.map(toRow), total: countRes.rows[0].total };
}

/**
 * Minimal client search for pickers (company + contact only). Multi-token ILIKE fuzzy match.
 */
async function searchCompact(client, searchTerm = '', pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const params = [];
  const conditions = [];
  let i = 1;

  const raw = searchTerm != null ? String(searchTerm).trim() : '';
  if (raw) {
    const tokens = raw.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      conditions.push(`(
        c.client_code ILIKE $${i}
        OR c.company_name ILIKE $${i}
        OR COALESCE(c.contact_name, c.primary_contact_name, '') ILIKE $${i}
        OR COALESCE(c.email, '') ILIKE $${i}
        OR c.id::text ILIKE $${i}
      )`);
      params.push(`%${tok}%`);
      i += 1;
    }
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRes = await client.query(`SELECT COUNT(*)::int AS total FROM ${TABLE} c ${where}`, params);
  const dataParams = [...params, limit, offset];
  const res = await client.query(
    `SELECT c.id, c.client_code, c.company_name, c.contact_name, c.primary_contact_name, c.email
     FROM ${TABLE} c
     ${where}
     ORDER BY c.company_name ASC NULLS LAST, c.client_code ASC NULLS LAST, c.id ASC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams
  );

  return { rows: res.rows, total: countRes.rows[0]?.total ?? 0 };
}

async function getKpiCounts(client, startDate, endDate) {
  const res = await client.query(
    `SELECT
       COUNT(*)::int AS total_clients,
       COUNT(*) FILTER (WHERE client_type = 'One-off Client')::int AS one_off_clients,
       COUNT(*) FILTER (WHERE client_type = 'Ongoing Client')::int AS ongoing_clients,
       COUNT(*) FILTER (WHERE client_type = 'PA Client')::int AS pa_clients
     FROM ${TABLE}
     WHERE created_at >= $1 AND created_at <= $2`,
    [startDate, endDate]
  );
  const r = res.rows[0];
  return {
    totalClients: r ? r.total_clients : 0,
    oneOffClients: r ? r.one_off_clients : 0,
    ongoingClients: r ? r.ongoing_clients : 0,
    paClients: r ? r.pa_clients : 0,
  };
}

async function update(client, id, data) {
  const lockRes = await client.query(
    `SELECT client_aml_identity_locked FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  const identityLocked = lockRes.rows[0]?.client_aml_identity_locked === true;

  const fields = [];
  const params = [];
  let i = 1;
  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };

  if (data.companyName !== undefined) {
    const lockRes2 = await client.query(
      `SELECT registered_company_name_locked FROM ${TABLE} WHERE id = $1`,
      [id]
    );
    if (lockRes2.rows[0]?.registered_company_name_locked === true) {
      const err = new Error(
        'Company name is locked; update it only via PATCH /clients/:id/registered-company-name'
      );
      err.statusCode = 409;
      throw err;
    }
    push('company_name', data.companyName);
  }
  if (data.companyType !== undefined) push('company_type', data.companyType);
  if (data.industry !== undefined) {
    const v =
      data.industry == null || String(data.industry).trim() === ''
        ? null
        : String(data.industry).trim().slice(0, 255);
    push('industry', v);
  }
  if (data.clientType !== undefined && !identityLocked) push('client_type', data.clientType);
  if (data.clientSource !== undefined) push('client_source', data.clientSource);
  if (data.sourceWebsite !== undefined) {
    const v =
      data.sourceWebsite == null || String(data.sourceWebsite).trim() === ''
        ? null
        : String(data.sourceWebsite).trim().slice(0, 255);
    push('source_website', v);
  }
  if (data.companyNo !== undefined) {
    const v =
      data.companyNo == null || String(data.companyNo).trim() === ''
        ? null
        : String(data.companyNo).trim().slice(0, 64);
    push('company_no', v);
  }
  if (data.dateOfIncorporation !== undefined) push('date_of_incorporation', data.dateOfIncorporation);
  if (data.contactName !== undefined) push('contact_name', data.contactName);
  if (data.primaryContactName !== undefined) push('primary_contact_name', data.primaryContactName);
  if (data.email !== undefined) push('email', data.email);
  if (data.phone !== undefined) push('phone', data.phone);
  if (data.addressLine1 !== undefined) push('address_line_1', data.addressLine1);
  if (data.addressLine2 !== undefined) push('address_line_2', data.addressLine2);
  if (data.city !== undefined) push('city', data.city);
  if (data.postalCode !== undefined) push('postal_code', data.postalCode);
  if (data.state !== undefined) push('state', data.state);
  if (data.country !== undefined) push('country', data.country);
  if (data.marketingConsent !== undefined) push('marketing_consent', data.marketingConsent);
  if (data.marketingOptOut !== undefined) push('marketing_opt_out', data.marketingOptOut);
  if (data.isRelianceLetter !== undefined && !identityLocked) push('is_reliance_letter', data.isRelianceLetter === true);
  if (data.isActive !== undefined) push('is_active', data.isActive === true);

  if (fields.length === 0) return findById(client, id);
  params.push(id);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${fields.join(', ')}, updated_at = NOW()
     WHERE id = $${params.length}
     RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}
module.exports = {
  findByEmail,
  findByEmailNormalized,
  findByEnquiryId,
  create,
  applyClientAmlIdentityIfUnlocked,
  updateClientAmlIdentity,
  findById,
  findByIds,
  list,
  search,
  searchCompact,
  getKpiCounts,
  update,
  setRegisteredCompanyNameAndLock,
  toRow,
};
