const GROUPS = 'email_campaign_groups';
const ENTITIES = 'email_campaign_group_entities';

function mapGroup(row) {
  if (!row) return null;
  const first = row.created_by_first_name != null ? String(row.created_by_first_name).trim() : '';
  const last = row.created_by_last_name != null ? String(row.created_by_last_name).trim() : '';
  const fullName = [first, last].filter(Boolean).join(' ').trim();
  return {
    id: row.id,
    groupName: row.group_name,
    description: row.description,
    entityType: row.entity_type,
    createdByUserId: row.created_by_user_id,
    createdBy: fullName || row.created_by_email || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    recipientsCount: row.recipients_count != null ? Number(row.recipients_count) : undefined,
  };
}

function mapEntity(row) {
  if (!row) return null;
  return {
    id: row.id,
    groupId: row.group_id,
    entityId: row.entity_id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    meta: row.meta,
    createdAt: row.created_at,
  };
}

async function createGroup(client, { groupName, description, entityType, createdByUserId }) {
  const res = await client.query(
    `INSERT INTO ${GROUPS} (group_name, description, entity_type, created_by_user_id)
     VALUES ($1, $2, $3, $4)
     RETURNING id, group_name, description, entity_type, created_by_user_id, created_at, updated_at`,
    [groupName, description ?? null, entityType, createdByUserId]
  );
  return mapGroup(res.rows[0]);
}

async function insertGroupEntities(client, { groupId, rows }) {
  if (!rows.length) return [];
  const inserted = [];
  for (const r of rows) {
    const res = await client.query(
      `INSERT INTO ${ENTITIES}
        (group_id, entity_id, first_name, last_name, email, phone, meta)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING id, group_id, entity_id, first_name, last_name, email, phone, meta, created_at`,
      [
        groupId,
        r.entityId,
        r.firstName ?? null,
        r.lastName ?? null,
        r.email != null && typeof r.email === 'string' ? r.email.toLowerCase().trim() : r.email,
        r.phone ?? null,
        JSON.stringify(r.meta && typeof r.meta === 'object' ? r.meta : {}),
      ]
    );
    inserted.push(mapEntity(res.rows[0]));
  }
  return inserted;
}

async function listGroups(clientOrPool, { userId, limit, offset, q = null, createdFrom = null, createdTo = null }) {
  const conditions = ['g.created_by_user_id = $1'];
  const params = [userId];
  let i = 2;

  if (q != null && String(q).trim() !== '') {
    conditions.push(
      `(g.group_name ILIKE $${i} OR COALESCE(g.description, '') ILIKE $${i} OR COALESCE(g.entity_type, '') ILIKE $${i})`
    );
    params.push(`%${String(q).trim().replace(/%/g, '\\%')}%`);
    i++;
  }
  if (createdFrom != null) {
    conditions.push(`g.created_at >= $${i}`);
    params.push(createdFrom);
    i++;
  }
  if (createdTo != null) {
    conditions.push(`g.created_at <= $${i}`);
    params.push(createdTo);
    i++;
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const dataParams = [...params, limit, offset];
  const limitParam = dataParams.length - 1;
  const offsetParam = dataParams.length;

  const res = await clientOrPool.query(
    `SELECT g.id, g.group_name, g.description, g.entity_type, g.created_by_user_id, g.created_at, g.updated_at,
            u.first_name AS created_by_first_name, u.last_name AS created_by_last_name, u.email AS created_by_email,
            (SELECT COUNT(*)::int FROM ${ENTITIES} e WHERE e.group_id = g.id) AS recipients_count
     FROM ${GROUPS} g
     LEFT JOIN users u ON u.id = g.created_by_user_id
     ${where}
     ORDER BY g.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    dataParams
  );
  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${GROUPS} g ${where}`,
    params
  );
  return {
    rows: res.rows.map(mapGroup),
    total: countRes.rows[0]?.total ?? 0,
  };
}

async function findGroupById(clientOrPool, { id, userId }) {
  const res = await clientOrPool.query(
    `SELECT g.id, g.group_name, g.description, g.entity_type, g.created_by_user_id, g.created_at, g.updated_at,
            u.first_name AS created_by_first_name, u.last_name AS created_by_last_name, u.email AS created_by_email,
            (SELECT COUNT(*)::int FROM ${ENTITIES} e WHERE e.group_id = g.id) AS recipients_count
     FROM ${GROUPS} g
     LEFT JOIN users u ON u.id = g.created_by_user_id
     WHERE g.id = $1 AND g.created_by_user_id = $2`,
    [id, userId]
  );
  return mapGroup(res.rows[0]);
}

async function updateGroupForUser(clientOrPool, { id, userId, groupName, description }) {
  const res = await clientOrPool.query(
    `UPDATE ${GROUPS}
     SET group_name = $3,
         description = $4,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND created_by_user_id = $2
     RETURNING id, group_name, description, entity_type, created_by_user_id, created_at, updated_at`,
    [id, userId, groupName, description]
  );
  if (!res.rows[0]) return null;
  return findGroupById(clientOrPool, { id, userId });
}

async function listGroupEntities(clientOrPool, { groupId, limit, offset }) {
  const res = await clientOrPool.query(
    `SELECT id, group_id, entity_id, first_name, last_name, email, phone, meta, created_at
     FROM ${ENTITIES}
     WHERE group_id = $1
     ORDER BY id ASC
     LIMIT $2 OFFSET $3`,
    [groupId, limit, offset]
  );
  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${ENTITIES} WHERE group_id = $1`,
    [groupId]
  );
  return {
    rows: res.rows.map(mapEntity),
    total: countRes.rows[0]?.total ?? 0,
  };
}

module.exports = {
  createGroup,
  insertGroupEntities,
  listGroups,
  findGroupById,
  updateGroupForUser,
  listGroupEntities,
};
