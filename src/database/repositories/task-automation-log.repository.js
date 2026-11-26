const TABLE = 'task_automation_logs';
const { withRequestIdMetadata } = require('../../infrastructure/request-context/request-context');

function mapRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    ruleId: row.rule_id != null ? String(row.rule_id) : null,
    entityType: row.entity_type,
    entityId: row.entity_id != null ? String(row.entity_id) : null,
    taskId: row.task_id != null ? String(row.task_id) : null,
    status: row.status,
    detail: row.detail ?? {},
    createdAt: row.created_at,
  };
}

async function insert(db, row) {
  const res = await db.query(
    `INSERT INTO ${TABLE} (rule_id, entity_type, entity_id, task_id, status, detail)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING *`,
    [
      row.ruleId,
      row.entityType ?? 'order_service',
      row.entityId,
      row.taskId ?? null,
      row.status,
      JSON.stringify(withRequestIdMetadata(row.detail ?? {})),
    ]
  );
  return mapRow(res.rows[0]);
}

module.exports = {
  insert,
  mapRow,
};
