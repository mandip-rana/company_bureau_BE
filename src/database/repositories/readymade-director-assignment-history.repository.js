const TABLE = 'readymade_director_assignment_history';

function mapRow(row) {
  if (!row) return null;
  let performByUserName = null;
  if (
    row.performed_by_first_name != null ||
    row.performed_by_last_name != null ||
    row.performed_by_email != null
  ) {
    const display = [row.performed_by_first_name, row.performed_by_last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    performByUserName =
      display ||
      (row.performed_by_email != null ? String(row.performed_by_email).trim() || null : null) ||
      null;
  }
  return {
    id: String(row.id),
    companyInventoryId: String(row.company_inventory_id),
    action: row.action,
    directorIdBefore: row.director_id_before != null ? String(row.director_id_before) : null,
    directorIdAfter: row.director_id_after != null ? String(row.director_id_after) : null,
    companyStatusBefore: row.company_status_before,
    companyStatusAfter: row.company_status_after,
    performedByUserId: row.performed_by_user_id != null ? Number(row.performed_by_user_id) : null,
    performByUserName,
    details: row.details && typeof row.details === 'object' ? row.details : {},
    createdAt: row.created_at,
  };
}

async function insert(db, row) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
      (company_inventory_id, action, director_id_before, director_id_after,
       company_status_before, company_status_after, performed_by_user_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING *`,
    [
      row.companyInventoryId,
      row.action,
      row.directorIdBefore ?? null,
      row.directorIdAfter ?? null,
      row.companyStatusBefore ?? null,
      row.companyStatusAfter ?? null,
      row.performedByUserId ?? null,
      JSON.stringify(row.details && typeof row.details === 'object' ? row.details : {}),
    ]
  );
  return mapRow(res.rows[0]);
}

async function listByCompanyId(db, companyInventoryId, { page, limit }) {
  const offset = (page - 1) * limit;
  const params = [companyInventoryId, limit, offset];
  const dataSql = `
    SELECT h.*,
           u.first_name AS performed_by_first_name,
           u.last_name AS performed_by_last_name,
           u.email AS performed_by_email
    FROM ${TABLE} h
    LEFT JOIN users u ON u.id = h.performed_by_user_id
    WHERE h.company_inventory_id = $1
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT $2 OFFSET $3
  `;
  const countSql = `SELECT COUNT(*)::int AS c FROM ${TABLE} WHERE company_inventory_id = $1`;
  const [dataRes, countRes] = await Promise.all([
    db.query(dataSql, params),
    db.query(countSql, [companyInventoryId]),
  ]);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  return {
    items: dataRes.rows.map(mapRow),
    total,
    page,
    limit,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
  };
}

module.exports = {
  insert,
  listByCompanyId,
  mapRow,
};
