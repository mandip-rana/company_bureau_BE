const { normalizeId, isValidId, parseOptionalId } = require('../../shared/utils/id.util.js');

const TABLE = 'public.portfolio_activities';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    portfolioId: row.portfolio_id,
    activityType: row.activity_type,
    note: row.note ?? null,
    metadata: row.metadata ?? {},
    createdByUserId: row.created_by_user_id ?? null,
    createdAt: row.created_at,
  };
}

function escapeIlikePattern(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function toListRow(row) {
  const base = toRow(row);
  if (!base) return null;
  const createdByName =
    [row.created_by_first_name, row.created_by_last_name].filter(Boolean).join(' ').trim() || null;
  return {
    ...base,
    createdByName,
  };
}

function buildListWhere(filters = {}) {
  const cond = ['1=1'];
  const params = [];
  let i = 0;
  const next = (v) => {
    i += 1;
    params.push(v);
    return `$${i}`;
  };

  if (filters.portfolioId) {
    cond.push(`pa.portfolio_id = ${next(filters.portfolioId)}::uuid`);
  }
  if (filters.createdFrom) {
    cond.push(`pa.created_at >= ${next(filters.createdFrom)}::timestamptz`);
  }
  if (filters.createdTo) {
    cond.push(`pa.created_at <= ${next(filters.createdTo)}::timestamptz`);
  }
  if (filters.activityTypes?.length) {
    cond.push(
      `LOWER(TRIM(pa.activity_type::text)) = ANY(${next(
        filters.activityTypes.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.search) {
    const tokens = String(filters.search).trim().split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      const esc = escapeIlikePattern(tok);
      const pLike = next(`%${esc}%`);
      cond.push(
        `(
          COALESCE(pa.note::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(pa.activity_type::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) ILIKE ${pLike} ESCAPE '\\'
          OR CAST(pa.id AS TEXT) = ${next(tok)}
        )`
      );
    }
  }

  return { whereSql: `WHERE ${cond.join(' AND ')}`, params };
}

const FROM_JOIN = `
  FROM ${TABLE} pa
  LEFT JOIN users u ON u.id = pa.created_by_user_id
`;

async function listPaginated(client, filters = {}, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;
  const sortOrder = pagination.sortOrder === 'ASC' ? 'ASC' : 'DESC';

  const { whereSql, params } = buildListWhere(filters);
  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total ${FROM_JOIN} ${whereSql}`,
    params
  );
  const total = countRes.rows[0]?.total ?? 0;

  const dataParams = [...params, limit, offset];
  const limIdx = dataParams.length - 1;
  const offIdx = dataParams.length;
  const res = await client.query(
    `SELECT pa.*,
            u.first_name AS created_by_first_name,
            u.last_name AS created_by_last_name
     ${FROM_JOIN}
     ${whereSql}
     ORDER BY pa.created_at ${sortOrder}, pa.id DESC
     LIMIT $${limIdx} OFFSET $${offIdx}`,
    dataParams
  );

  return {
    rows: res.rows.map(toListRow).filter(Boolean),
    total,
    page,
    limit,
  };
}

async function create(client, data) {
  const portfolioId = normalizeId(data.portfolioId);
  if (!isValidId(portfolioId)) return null;
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (portfolio_id, activity_type, note, metadata, created_by_user_id)
     VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)
     RETURNING *`,
    [
      portfolioId,
      String(data.activityType || '').trim() || 'note',
      data.note != null ? String(data.note) : null,
      JSON.stringify(data.metadata && typeof data.metadata === 'object' ? data.metadata : {}),
      parseOptionalId(data.createdByUserId),
    ]
  );
  return toRow(res.rows[0]);
}

module.exports = {
  toRow,
  toListRow,
  listPaginated,
  create,
};

