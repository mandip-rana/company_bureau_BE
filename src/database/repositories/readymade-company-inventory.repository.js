const TABLE = 'readymade_company_inventory';

const NOT_DELETED = `COALESCE(r.is_deleted, false) = false`;

const JOIN_DIRECTOR = `
  LEFT JOIN shelf_directors sd ON sd.id = r.director_id
`;

const SELECT_LIST = `
  SELECT
    r.*,
    sd.first_name AS director_first_name,
    sd.last_name AS director_last_name
  FROM ${TABLE} r
  ${JOIN_DIRECTOR}
`;

function mapRow(row) {
  if (!row) return null;
  const directorName =
    row.director_first_name != null || row.director_last_name != null
      ? [row.director_first_name, row.director_last_name].filter(Boolean).join(' ').trim() || null
      : null;
  return {
    id: String(row.id),
    companyStatus: row.company_status,
    companyName: row.company_name,
    incorporationDate: row.incorporation_date,
    companyNumber: row.company_number,
    companyType: row.company_type,
    notes: row.notes,
    directorId: row.director_id != null ? String(row.director_id) : null,
    director: directorName,
    shareholder: row.shareholder,
    rbo: row.rbo,
    dateSold: row.date_sold,
    isDeleted: row.is_deleted === true,
    reservedAt: row.reserved_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
      (company_status, company_name, incorporation_date, company_number, company_type, notes,
       director_id, shareholder, rbo, date_sold, is_deleted)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11, false))
     RETURNING *`,
    [
      data.companyStatus,
      data.companyName,
      data.incorporationDate ?? null,
      data.companyNumber ?? null,
      data.companyType ?? null,
      data.notes ?? null,
      data.directorId ?? null,
      data.shareholder ?? null,
      data.rbo ?? null,
      data.dateSold ?? null,
      data.isDeleted === true,
    ]
  );
  return findById(db, res.rows[0].id);
}

async function update(db, id, data) {
  const sets = [];
  const vals = [];
  let i = 1;
  const push = (col, val) => {
    sets.push(`${col} = $${i++}`);
    vals.push(val);
  };
  if (data.companyStatus !== undefined) push('company_status', data.companyStatus);
  if (data.companyName !== undefined) push('company_name', data.companyName);
  if (data.incorporationDate !== undefined) push('incorporation_date', data.incorporationDate);
  if (data.companyNumber !== undefined) push('company_number', data.companyNumber);
  if (data.companyType !== undefined) push('company_type', data.companyType);
  if (data.notes !== undefined) push('notes', data.notes);
  if (data.directorId !== undefined) push('director_id', data.directorId);
  if (data.shareholder !== undefined) push('shareholder', data.shareholder);
  if (data.rbo !== undefined) push('rbo', data.rbo);
  if (data.dateSold !== undefined) push('date_sold', data.dateSold);
  if (!sets.length) return findById(db, id);
  sets.push('updated_at = NOW()');
  vals.push(id);
  await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} AND COALESCE(is_deleted, false) = false`,
    vals
  );
  return findById(db, id);
}

async function findById(db, id) {
  const res = await db.query(`${SELECT_LIST} WHERE r.id = $1 AND ${NOT_DELETED}`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function findByIdRaw(db, id) {
  const res = await db.query(`SELECT * FROM ${TABLE} WHERE id = $1 AND COALESCE(is_deleted, false) = false`, [id]);
  return res.rows[0] || null;
}

/** Lock inventory row for update (concurrent PUT on same company). */
async function lockInventoryRowForUpdate(db, id) {
  const res = await db.query(
    `SELECT * FROM ${TABLE} WHERE id = $1 AND COALESCE(is_deleted, false) = false FOR UPDATE`,
    [id]
  );
  return res.rows[0] || null;
}

async function softDeleteById(db, id) {
  const res = await db.query(
    `UPDATE ${TABLE}
     SET is_deleted = true, updated_at = NOW()
     WHERE id = $1 AND COALESCE(is_deleted, false) = false
     RETURNING id`,
    [id]
  );
  return res.rowCount > 0;
}

/**
 * RESERVED longer than 24h → AVAILABLE; clears reserved_at. Caller should write audit history.
 * @returns {Promise<Array<{ id: string, director_id: string | null }>>}
 */
async function expireReservedPastDue(db) {
  const res = await db.query(
    `UPDATE ${TABLE}
     SET company_status = 'AVAILABLE',
         reserved_at = NULL,
         updated_at = NOW()
     WHERE company_status = 'RESERVED'
       AND COALESCE(is_deleted, false) = false
       AND reserved_at IS NOT NULL
       AND reserved_at < NOW() - INTERVAL '24 hours'
     RETURNING id, director_id`,
    []
  );
  return (res.rows || []).map((r) => ({
    id: String(r.id),
    director_id: r.director_id != null ? String(r.director_id) : null,
  }));
}

async function existsIncludingDeleted(db, id) {
  const res = await db.query(`SELECT 1 FROM ${TABLE} WHERE id = $1 LIMIT 1`, [id]);
  return res.rows.length > 0;
}

async function listPaginated(db, { page, limit, status, directorId, includeDeleted }) {
  const offset = (page - 1) * limit;
  const conds = [];
  const params = [];
  if (!includeDeleted) {
    conds.push(NOT_DELETED);
  }
  if (status) {
    params.push(status);
    conds.push(`r.company_status = $${params.length}`);
  }
  if (directorId) {
    params.push(directorId);
    conds.push(`r.director_id = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  params.push(limit, offset);
  const limIdx = params.length - 1;
  const offIdx = params.length;
  const dataSql = `${SELECT_LIST} ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT $${limIdx} OFFSET $${offIdx}`;
  const countSql = `SELECT COUNT(*)::int AS c FROM ${TABLE} r ${where}`;
  const countParams = params.slice(0, params.length - 2);
  const [dataRes, countRes] = await Promise.all([db.query(dataSql, params), db.query(countSql, countParams)]);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  return {
    items: dataRes.rows.map((r) => mapRow(r)),
    total,
    page,
    limit,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
  };
}

async function search(db, q, { page, limit, status, directorId, includeDeleted }) {
  const term = `%${String(q).trim().toLowerCase()}%`;
  const offset = (page - 1) * limit;
  const conds = [
    `(LOWER(r.company_name) LIKE $1 OR LOWER(COALESCE(r.company_number, '')) LIKE $1 OR LOWER(COALESCE(r.notes, '')) LIKE $1)`,
  ];
  const params = [term];
  if (!includeDeleted) {
    conds.push(NOT_DELETED);
  }
  if (status) {
    params.push(status);
    conds.push(`r.company_status = $${params.length}`);
  }
  if (directorId) {
    params.push(directorId);
    conds.push(`r.director_id = $${params.length}`);
  }
  const where = `WHERE ${conds.join(' AND ')}`;
  params.push(limit, offset);
  const limIdx = params.length - 1;
  const offIdx = params.length;
  const dataSql = `${SELECT_LIST} ${where} ORDER BY r.company_name ASC LIMIT $${limIdx} OFFSET $${offIdx}`;
  const countSql = `SELECT COUNT(*)::int AS c FROM ${TABLE} r ${where}`;
  const countParams = params.slice(0, params.length - 2);
  const [dataRes, countRes] = await Promise.all([db.query(dataSql, params), db.query(countSql, countParams)]);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  return {
    items: dataRes.rows.map((r) => mapRow(r)),
    total,
    page,
    limit,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
  };
}

module.exports = {
  mapRow,
  create,
  update,
  findById,
  findByIdRaw,
  lockInventoryRowForUpdate,
  softDeleteById,
  expireReservedPastDue,
  existsIncludingDeleted,
  listPaginated,
  search,
};
