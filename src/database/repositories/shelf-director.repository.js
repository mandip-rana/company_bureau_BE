const TABLE = 'shelf_directors';

/** Inventory shelf rows + order line assignments both consume director slots (same cap as max_directorships). */
const SLOTS_SUBQUERY = `
  SELECT x.director_id, SUM(x.cnt)::int AS c
  FROM (
    SELECT r.director_id, COUNT(*)::int AS cnt
    FROM readymade_company_inventory r
    WHERE r.director_id IS NOT NULL
      AND r.company_status <> 'SOLD'
      AND COALESCE(r.is_deleted, false) = false
    GROUP BY r.director_id
    UNION ALL
    SELECT os.assigned_shelf_director_id AS director_id, COUNT(*)::int AS cnt
    FROM order_services os
    WHERE os.assigned_shelf_director_id IS NOT NULL
    GROUP BY os.assigned_shelf_director_id
  ) x
  GROUP BY x.director_id
`;

function mapRow(row) {
  if (!row) return null;
  const slotsUsed = row.slots_used != null ? Number(row.slots_used) : null;
  const max = Number(row.max_directorships);
  const hasSlotInfo = row.slots_used !== undefined;
  return {
    id: String(row.id),
    firstName: row.first_name,
    lastName: row.last_name,
    maxDirectorships: max,
    isActive: row.is_active === true,
    slotsUsed: hasSlotInfo ? slotsUsed : null,
    availableSlots:
      hasSlotInfo && Number.isFinite(max) ? Math.max(0, max - (slotsUsed || 0)) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function baseSelect(withSlots) {
  if (!withSlots) {
    return `SELECT d.* FROM ${TABLE} d`;
  }
  return `
    SELECT d.*, COALESCE(u.c, 0)::int AS slots_used
    FROM ${TABLE} d
    LEFT JOIN (${SLOTS_SUBQUERY}) u ON u.director_id = d.id
  `;
}

async function countSlotsUsed(db, directorId, excludeCompanyId = null, excludeOrderServiceId = null) {
  const invParams = [directorId];
  let invSql = `
    SELECT COUNT(*)::int AS c
    FROM readymade_company_inventory
    WHERE director_id = $1
      AND company_status <> 'SOLD'
      AND COALESCE(is_deleted, false) = false
  `;
  if (excludeCompanyId != null) {
    invSql += ' AND id <> $2';
    invParams.push(excludeCompanyId);
  }
  const invRes = await db.query(invSql, invParams);

  const ordParams = [directorId];
  let ordSql = `
    SELECT COUNT(*)::int AS c
    FROM order_services
    WHERE assigned_shelf_director_id = $1
  `;
  if (excludeOrderServiceId != null) {
    ordSql += ` AND id <> $${ordParams.length + 1}`;
    ordParams.push(excludeOrderServiceId);
  }
  const ordRes = await db.query(ordSql, ordParams);

  const invC = invRes.rows[0] ? Number(invRes.rows[0].c) : 0;
  const ordC = ordRes.rows[0] ? Number(ordRes.rows[0].c) : 0;
  return invC + ordC;
}

/** Serialize concurrent assignments to the same director (pair with capacity trigger). */
async function lockRowForUpdate(db, directorId) {
  const res = await db.query(
    `SELECT id, max_directorships, is_active, first_name, last_name
     FROM ${TABLE}
     WHERE id = $1
     FOR UPDATE`,
    [directorId]
  );
  return res.rows[0] || null;
}

async function lockDirectorsForUpdateOrdered(db, directorIdA, directorIdB) {
  const raw = [directorIdA, directorIdB].filter((x) => x != null && String(x).trim() !== '');
  const unique = [...new Set(raw.map((x) => String(x)))];
  unique.sort((a, b) => {
    const na = BigInt(a);
    const nb = BigInt(b);
    if (na < nb) return -1;
    if (na > nb) return 1;
    return 0;
  });
  for (const id of unique) {
    await lockRowForUpdate(db, id);
  }
}

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE} (first_name, last_name, max_directorships, is_active)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [
      data.firstName,
      data.lastName,
      data.maxDirectorships ?? 25,
      data.isActive !== false,
    ]
  );
  return findById(db, res.rows[0].id, true);
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;
  if (patch.firstName !== undefined) {
    sets.push(`first_name = $${i++}`);
    vals.push(patch.firstName);
  }
  if (patch.lastName !== undefined) {
    sets.push(`last_name = $${i++}`);
    vals.push(patch.lastName);
  }
  if (patch.maxDirectorships !== undefined) {
    sets.push(`max_directorships = $${i++}`);
    vals.push(patch.maxDirectorships);
  }
  if (patch.isActive !== undefined) {
    sets.push(`is_active = $${i++}`);
    vals.push(patch.isActive === true);
  }
  if (!sets.length) {
    return findById(db, id, true);
  }
  sets.push(`updated_at = NOW()`);
  vals.push(id);
  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING id`,
    vals
  );
  return res.rows[0] ? findById(db, res.rows[0].id, true) : null;
}

async function findById(db, id, withSlots = true) {
  const res = await db.query(`${baseSelect(withSlots)} WHERE d.id = $1`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function listPaginated(db, { page, limit, activeOnly }) {
  const offset = (page - 1) * limit;
  const conds = [];
  const params = [];
  if (activeOnly) {
    params.push(true);
    conds.push(`d.is_active = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  params.push(limit, offset);
  const limIdx = params.length - 1;
  const offIdx = params.length;
  const dataSql = `${baseSelect(true)} ${where} ORDER BY d.last_name ASC, d.first_name ASC, d.id ASC LIMIT $${limIdx} OFFSET $${offIdx}`;
  const countSql = `SELECT COUNT(*)::int AS c FROM ${TABLE} d ${where}`;
  const [dataRes, countRes] = await Promise.all([
    db.query(dataSql, params),
    db.query(countSql, params.slice(0, params.length - 2)),
  ]);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  return {
    items: dataRes.rows.map((r) => mapRow(r)),
    total,
    page,
    limit,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
  };
}

async function search(db, q, { page, limit, activeOnly }) {
  const term = `%${String(q).trim().toLowerCase()}%`;
  const offset = (page - 1) * limit;
  const conds = [`(LOWER(d.first_name) LIKE $1 OR LOWER(d.last_name) LIKE $1 OR LOWER(CONCAT(d.first_name, ' ', d.last_name)) LIKE $1)`];
  const params = [term];
  if (activeOnly) {
    params.push(true);
    conds.push(`d.is_active = $${params.length}`);
  }
  const where = `WHERE ${conds.join(' AND ')}`;
  params.push(limit, offset);
  const limIdx = params.length - 1;
  const offIdx = params.length;
  const dataSql = `${baseSelect(true)} ${where} ORDER BY d.last_name ASC, d.first_name ASC LIMIT $${limIdx} OFFSET $${offIdx}`;
  const countSql = `SELECT COUNT(*)::int AS c FROM ${TABLE} d ${where}`;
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
  listPaginated,
  search,
  countSlotsUsed,
  lockRowForUpdate,
  lockDirectorsForUpdateOrdered,
};
