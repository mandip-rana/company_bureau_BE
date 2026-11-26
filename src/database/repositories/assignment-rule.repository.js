const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'assignment_rules';

const SCHEMA_HINT =
  'Apply database migration 133_assignment_rules_service_key.sql, 151_assignment_rules_service_key_repair.sql, or 163_assignment_rules_uuid_alignment.sql';

let assignmentRulesServiceKeyColumnCache = false;

async function assignmentRulesHasServiceKeyColumn(db) {
  if (assignmentRulesServiceKeyColumnCache) return true;
  const res = await db.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name = 'service_key'
     LIMIT 1`,
    [TABLE]
  );
  const hasCol = res.rows.length > 0;
  if (hasCol) assignmentRulesServiceKeyColumnCache = true;
  return hasCol;
}

function schemaOutdatedError() {
  const err = new Error(`assignment_rules.service_key column is missing. ${SCHEMA_HINT}`);
  err.statusCode = 503;
  err.code = 'assignment_rules_schema_outdated';
  return err;
}

function mapRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    assignmentRuleName: row.assignment_rule_name,
    formationType: row.formation_type != null ? String(row.formation_type) : null,
    serviceKey:
      row.service_key != null && String(row.service_key).trim() !== ''
        ? String(row.service_key).trim()
        : null,
    serviceName: row.service_name != null ? String(row.service_name).trim() || null : null,
    assignmentType: row.assignment_type,
    departmentId: row.department_id != null ? normalizeId(row.department_id) : null,
    assignUserId: row.assign_user_id != null ? normalizeId(row.assign_user_id) : null,
    conditionsJson: row.conditions_json ?? {},
    priority: row.priority != null ? Number(row.priority) : 100,
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(db, data) {
  if (!(await assignmentRulesHasServiceKeyColumn(db))) {
    throw schemaOutdatedError();
  }
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (assignment_rule_name, formation_type, service_key, service_name, assignment_type, department_id, assign_user_id, conditions_json, priority, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
     RETURNING *`,
    [
      data.assignmentRuleName,
      data.formationType || 'company',
      data.serviceKey ?? null,
      data.serviceName ?? null,
      data.assignmentType,
      data.departmentId != null ? normalizeId(data.departmentId) : null,
      data.assignUserId != null ? normalizeId(data.assignUserId) : null,
      JSON.stringify(data.conditionsJson ?? {}),
      data.priority != null ? Number(data.priority) : 100,
      data.isActive === undefined ? true : data.isActive === true,
    ]
  );
  return mapRow(res.rows[0]);
}

async function findById(db, id) {
  const res = await db.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function deleteById(db, id) {
  const res = await db.query(`DELETE FROM ${TABLE} WHERE id = $1 RETURNING *`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;
  const push = (k, v) => {
    sets.push(`${k} = $${i++}`);
    vals.push(v);
  };

  if (patch.formationType !== undefined) push('formation_type', patch.formationType);
  if (patch.serviceKey !== undefined) {
    if (!(await assignmentRulesHasServiceKeyColumn(db))) {
      throw schemaOutdatedError();
    }
    push('service_key', patch.serviceKey != null && String(patch.serviceKey).trim() !== '' ? String(patch.serviceKey).trim() : null);
  }
  if (patch.serviceName !== undefined) {
    if (!(await assignmentRulesHasServiceKeyColumn(db))) {
      throw schemaOutdatedError();
    }
    push('service_name', patch.serviceName != null && String(patch.serviceName).trim() !== '' ? String(patch.serviceName).trim() : null);
  }
  if (patch.assignmentRuleName !== undefined) push('assignment_rule_name', patch.assignmentRuleName);
  if (patch.assignmentType !== undefined) push('assignment_type', patch.assignmentType);
  if (patch.departmentId !== undefined) {
    push('department_id', patch.departmentId != null ? normalizeId(patch.departmentId) : null);
  }
  if (patch.assignUserId !== undefined) {
    push('assign_user_id', patch.assignUserId != null ? normalizeId(patch.assignUserId) : null);
  }
  if (patch.conditionsJson !== undefined) push('conditions_json', JSON.stringify(patch.conditionsJson ?? {}));
  if (patch.priority !== undefined) push('priority', Number(patch.priority));
  if (patch.isActive !== undefined) push('is_active', patch.isActive === true);

  if (!sets.length) return findById(db, id);
  sets.push('updated_at = NOW()');
  vals.push(id);
  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
    vals
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function list(db, { page = 1, limit = 50 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;
  const countRes = await db.query(`SELECT COUNT(*)::int AS c FROM ${TABLE}`);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  const dataRes = await db.query(
    `SELECT * FROM ${TABLE} ORDER BY priority ASC, id ASC LIMIT $1 OFFSET $2`,
    [safeLimit, offset]
  );
  return {
    items: dataRes.rows.map(mapRow),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: safeLimit > 0 ? Math.ceil(total / safeLimit) : 0,
  };
}

async function listActiveByFormationType(db, formationType) {
  const res = await db.query(
    `SELECT * FROM ${TABLE}
     WHERE is_active = true
       AND formation_type = $1
     ORDER BY priority ASC, id ASC`,
    [formationType]
  );
  return res.rows.map(mapRow);
}

/**
 * Active rules for order-form submit (by service_key + legacy formation_type rules).
 */
async function listActiveForOrderFormSubmit(db, serviceKeys = [], formationType = 'company') {
  const keys = [
    ...new Set((serviceKeys || []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)),
  ];
  if (!keys.length) return [];

  const ft = String(formationType || 'company').trim() || 'company';

  if (!(await assignmentRulesHasServiceKeyColumn(db))) {
    return listActiveByFormationType(db, ft);
  }

  const res = await db.query(
    `SELECT * FROM ${TABLE}
     WHERE is_active = true
       AND (
         (service_key IS NOT NULL AND LOWER(TRIM(service_key)) = ANY($1::text[]))
         OR (service_key IS NULL AND formation_type = $2)
       )
     ORDER BY priority ASC, id ASC`,
    [keys, ft]
  );
  return res.rows.map(mapRow);
}

async function findDirectUserById(client, userId) {
  const res = await client.query(
    `SELECT u.id, u.department_id, d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = $1 AND u.is_active = true
     LIMIT 1`,
    [userId]
  );
  return res.rows[0] || null;
}

async function resolveRoundRobinUserForDepartment(client, ruleId, departmentId) {
  const lockKey = advisoryLockKeyFromId(`assignment_rule_rr:${ruleId}`);
  await client.query(`SELECT pg_advisory_xact_lock($1)`, [lockKey]);

  let stateRes = await client.query(
    `SELECT ctid::text AS row_ctid, rule_id, last_assigned_user_id
     FROM assignment_rule_round_robin_state
     WHERE rule_id = $1
     ORDER BY updated_at DESC NULLS LAST
     LIMIT 1
     FOR UPDATE`,
    [ruleId]
  );
  if (!stateRes.rows[0]) {
    try {
      await client.query(
        `INSERT INTO assignment_rule_round_robin_state (rule_id, last_assigned_user_id)
         VALUES ($1, NULL)`,
        [ruleId]
      );
    } catch (e) {
      // If another transaction inserted concurrently, continue and re-select.
      if (e?.code !== '23505') throw e;
    }
    stateRes = await client.query(
      `SELECT ctid::text AS row_ctid, rule_id, last_assigned_user_id
       FROM assignment_rule_round_robin_state
       WHERE rule_id = $1
       ORDER BY updated_at DESC NULLS LAST
       LIMIT 1
       FOR UPDATE`,
      [ruleId]
    );
  }
  const state = stateRes.rows[0] || { row_ctid: null, last_assigned_user_id: null };

  const usersRes = await client.query(
    `SELECT DISTINCT u.id
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.is_active = true
       AND u.department_id = $1
       AND (
         LOWER(TRIM(COALESCE(u.role, ''))) <> 'customer'
         OR (r.name IS NOT NULL AND LOWER(TRIM(r.name)) <> 'customer')
       )
     ORDER BY u.id ASC`,
    [departmentId]
  );
  const ids = usersRes.rows.map((r) => normalizeId(r.id)).filter((id) => isValidId(id));
  if (!ids.length) return null;

  const last =
    state.last_assigned_user_id != null ? normalizeId(state.last_assigned_user_id) : null;
  let chosen = ids[0];
  if (last != null && isValidId(last)) {
    const lastIdx = ids.findIndex((id) => sameId(id, last));
    chosen = lastIdx >= 0 ? ids[(lastIdx + 1) % ids.length] : ids[0];
  }

  if (state.row_ctid) {
    await client.query(
      `UPDATE assignment_rule_round_robin_state
       SET last_assigned_user_id = $2, updated_at = NOW()
       WHERE ctid::text = $1`,
      [state.row_ctid, chosen]
    );
  } else {
    await client.query(
      `INSERT INTO assignment_rule_round_robin_state (rule_id, last_assigned_user_id, updated_at)
       VALUES ($1, $2, NOW())`,
      [ruleId, chosen]
    );
  }

  const userMeta = await client.query(
    `SELECT u.id, u.department_id, d.name AS department_name
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = $1
     LIMIT 1`,
    [chosen]
  );
  return userMeta.rows[0] || null;
}

module.exports = {
  mapRow,
  create,
  findById,
  deleteById,
  update,
  list,
  listActiveByFormationType,
  listActiveForOrderFormSubmit,
  findDirectUserById,
  resolveRoundRobinUserForDepartment,
};
