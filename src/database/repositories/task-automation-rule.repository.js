const TABLE = 'task_automation_rules';

function mapRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name,
    triggerType: row.trigger_type,
    triggerReference: row.trigger_reference ?? {},
    conditionsJson: row.conditions_json ?? {},
    taskTemplate: row.task_template ?? {},
    assignToLogic: row.assign_to_logic ?? {},
    dueInDays: row.due_in_days != null ? Number(row.due_in_days) : 0,
    taskCreateStrategy: row.task_create_strategy ?? 'immediate',
    delayValue: row.delay_value != null ? Number(row.delay_value) : null,
    delayUnit: row.delay_unit ?? null,
    autoCloseOnStageChange: row.auto_close_on_stage_change === true,
    dedupeScope: row.dedupe_scope ?? 'once_per_order_service',
    taskTypeLabel: row.task_type_label ?? 'Follow-up',
    activityTypeLabel: row.activity_type_label ?? 'To-Do',
    priority: row.priority != null && String(row.priority).trim() !== '' ? String(row.priority).trim() : 'Medium',
    isActive: row.is_active === true,
    ruleGroupKey: row.rule_group_key != null ? String(row.rule_group_key).trim() || null : null,
    stageCompletionPolicy: row.stage_completion_policy != null ? String(row.stage_completion_policy).trim() : 'none',
    groupCompletionMode:
      row.group_completion_mode != null ? String(row.group_completion_mode).trim() : 'all_completed',
    completionTargetStageKey:
      row.completion_target_stage_key != null
        ? String(row.completion_target_stage_key).trim() || null
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listActiveByTriggerType(db, triggerType) {
  const res = await db.query(
    `SELECT * FROM ${TABLE}
     WHERE is_active = true AND trigger_type = $1
     ORDER BY id ASC`,
    [triggerType]
  );
  return res.rows.map(mapRow);
}

async function findById(db, id) {
  const res = await db.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE} (
       name, trigger_type, trigger_reference, conditions_json, task_template,
       assign_to_logic, due_in_days, dedupe_scope, task_type_label, activity_type_label, priority, is_active,
       task_create_strategy, delay_value, delay_unit, auto_close_on_stage_change,
       rule_group_key, stage_completion_policy, group_completion_mode, completion_target_stage_key
     ) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
     RETURNING *`,
    [
      data.name,
      data.triggerType,
      JSON.stringify(data.triggerReference ?? {}),
      JSON.stringify(data.conditionsJson ?? {}),
      JSON.stringify(data.taskTemplate ?? { title: '', description: '' }),
      JSON.stringify(data.assignToLogic ?? { type: 'none' }),
      data.dueInDays != null ? Number(data.dueInDays) : 0,
      data.dedupeScope ?? 'once_per_order_service',
      data.taskTypeLabel ?? 'Follow-up',
      data.activityTypeLabel ?? 'To-Do',
      data.priority != null && String(data.priority).trim() !== '' ? String(data.priority).trim() : 'Medium',
      data.isActive !== false,
      data.taskCreateStrategy ?? 'immediate',
      data.delayValue != null ? Number(data.delayValue) : null,
      data.delayUnit ?? null,
      data.autoCloseOnStageChange === true,
      data.ruleGroupKey != null && String(data.ruleGroupKey).trim() !== ''
        ? String(data.ruleGroupKey).trim().slice(0, 120)
        : null,
      data.stageCompletionPolicy != null && String(data.stageCompletionPolicy).trim() !== ''
        ? String(data.stageCompletionPolicy).trim()
        : 'none',
      data.groupCompletionMode != null && String(data.groupCompletionMode).trim() !== ''
        ? String(data.groupCompletionMode).trim()
        : 'all_completed',
      data.completionTargetStageKey != null && String(data.completionTargetStageKey).trim() !== ''
        ? String(data.completionTargetStageKey).trim().slice(0, 120)
        : null,
    ]
  );
  return mapRow(res.rows[0]);
}

async function update(db, id, patch) {
  const sets = [];
  const vals = [];
  let i = 1;
  const push = (col, val) => {
    sets.push(`${col} = $${i++}`);
    vals.push(val);
  };

  if (patch.name !== undefined) push('name', patch.name);
  if (patch.triggerType !== undefined) push('trigger_type', patch.triggerType);
  if (patch.triggerReference !== undefined) push('trigger_reference', JSON.stringify(patch.triggerReference));
  if (patch.conditionsJson !== undefined) push('conditions_json', JSON.stringify(patch.conditionsJson));
  if (patch.taskTemplate !== undefined) push('task_template', JSON.stringify(patch.taskTemplate));
  if (patch.assignToLogic !== undefined) push('assign_to_logic', JSON.stringify(patch.assignToLogic));
  if (patch.dueInDays !== undefined) push('due_in_days', Number(patch.dueInDays));
  if (patch.dedupeScope !== undefined) push('dedupe_scope', patch.dedupeScope);
  if (patch.taskTypeLabel !== undefined) push('task_type_label', patch.taskTypeLabel);
  if (patch.activityTypeLabel !== undefined) push('activity_type_label', patch.activityTypeLabel);
  if (patch.priority !== undefined) {
    push(
      'priority',
      patch.priority != null && String(patch.priority).trim() !== '' ? String(patch.priority).trim() : 'Medium'
    );
  }
  if (patch.isActive !== undefined) push('is_active', patch.isActive === true);
  if (patch.taskCreateStrategy !== undefined) push('task_create_strategy', patch.taskCreateStrategy);
  if (patch.delayValue !== undefined) push('delay_value', patch.delayValue != null ? Number(patch.delayValue) : null);
  if (patch.delayUnit !== undefined) push('delay_unit', patch.delayUnit ?? null);
  if (patch.autoCloseOnStageChange !== undefined) {
    push('auto_close_on_stage_change', patch.autoCloseOnStageChange === true);
  }
  if (patch.ruleGroupKey !== undefined) {
    const v = patch.ruleGroupKey;
    push(
      'rule_group_key',
      v != null && String(v).trim() !== '' ? String(v).trim().slice(0, 120) : null
    );
  }
  if (patch.stageCompletionPolicy !== undefined) {
    push('stage_completion_policy', patch.stageCompletionPolicy != null ? String(patch.stageCompletionPolicy) : 'none');
  }
  if (patch.groupCompletionMode !== undefined) {
    push(
      'group_completion_mode',
      patch.groupCompletionMode != null ? String(patch.groupCompletionMode).trim() : 'all_completed'
    );
  }
  if (patch.completionTargetStageKey !== undefined) {
    const v = patch.completionTargetStageKey;
    push(
      'completion_target_stage_key',
      v != null && String(v).trim() !== '' ? String(v).trim().slice(0, 120) : null
    );
  }

  if (!sets.length) return findById(db, id);

  sets.push(`updated_at = NOW()`);
  vals.push(id);
  const res = await db.query(
    `UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id = $${i} RETURNING *`,
    vals
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function deleteById(db, id) {
  const res = await db.query(`DELETE FROM ${TABLE} WHERE id = $1 RETURNING id`, [id]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

function buildListWhere(query = {}) {
  const clauses = [];
  const vals = [];
  let i = 1;

  const search = query.search ?? query.q;
  if (search != null && String(search).trim()) {
    const term = `%${String(search).trim().toLowerCase()}%`;
    clauses.push(
      `(LOWER(r.name) LIKE $${i}
        OR LOWER(COALESCE(r.trigger_type, '')) LIKE $${i}
        OR LOWER(COALESCE(r.task_type_label, '')) LIKE $${i}
        OR LOWER(COALESCE(r.activity_type_label, '')) LIKE $${i}
        OR LOWER(COALESCE(r.priority, '')) LIKE $${i}
        OR LOWER(COALESCE(r.rule_group_key, '')) LIKE $${i}
        OR LOWER(COALESCE(r.dedupe_scope, '')) LIKE $${i}
        OR LOWER(COALESCE(r.task_create_strategy, '')) LIKE $${i}
        OR LOWER(COALESCE(r.task_template->>'title', '')) LIKE $${i}
        OR LOWER(COALESCE(r.task_template->>'titleTemplate', '')) LIKE $${i}
        OR LOWER(COALESCE(r.task_template->>'description', '')) LIKE $${i}
        OR LOWER(COALESCE(r.trigger_reference->>'serviceKey', '')) LIKE $${i}
        OR LOWER(COALESCE(r.trigger_reference->>'stageKey', '')) LIKE $${i}
        OR LOWER(r.trigger_reference::text) LIKE $${i})`
    );
    vals.push(term);
    i += 1;
  }

  return {
    whereSql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    vals,
    nextIndex: i,
  };
}

async function listAllPaginated(db, { page = 1, limit = 50, search } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safePage = Math.max(Number(page) || 1, 1);
  const offset = (safePage - 1) * safeLimit;
  const { whereSql, vals, nextIndex } = buildListWhere({ search });
  const countRes = await db.query(`SELECT COUNT(*)::int AS c FROM ${TABLE} r ${whereSql}`, vals);
  const total = countRes.rows[0] ? Number(countRes.rows[0].c) : 0;
  const dataRes = await db.query(
    `SELECT r.* FROM ${TABLE} r ${whereSql} ORDER BY r.id DESC LIMIT $${nextIndex} OFFSET $${nextIndex + 1}`,
    [...vals, safeLimit, offset]
  );
  return {
    items: dataRes.rows.map(mapRow),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: safeLimit > 0 ? Math.ceil(total / safeLimit) : 0,
  };
}

/**
 * Merged settings for all active rules sharing a rule_group_key (for group completion gate).
 */
async function findGroupCompletionConfigByRuleGroupKey(db, ruleGroupKey) {
  const grp = String(ruleGroupKey || '').trim();
  if (!grp) {
    return {
      stageCompletionPolicy: 'none',
      completionTargetStageKey: null,
      groupCompletionMode: 'all_completed',
    };
  }
  let res;
  try {
    res = await db.query(
      `SELECT stage_completion_policy, completion_target_stage_key, group_completion_mode
       FROM ${TABLE}
       WHERE is_active = true AND rule_group_key = $1`,
      [grp]
    );
  } catch (err) {
    if (err.code !== '42703') throw err;
    res = await db.query(
      `SELECT stage_completion_policy, group_completion_mode
       FROM ${TABLE}
       WHERE is_active = true AND rule_group_key = $1`,
      [grp]
    );
  }
  let stageCompletionPolicy = 'none';
  let completionTargetStageKey = null;
  let groupCompletionMode = 'all_completed';
  for (const row of res.rows) {
    const p = String(row.stage_completion_policy || 'none')
      .trim()
      .toLowerCase();
    if (p === 'activate_target_stage_when_group_tasks_done') {
      stageCompletionPolicy = 'activate_target_stage_when_group_tasks_done';
      if (row.completion_target_stage_key && !completionTargetStageKey) {
        completionTargetStageKey = String(row.completion_target_stage_key).trim();
      }
      groupCompletionMode = String(row.group_completion_mode || groupCompletionMode).trim();
    } else if (
      p === 'advance_stage_when_group_tasks_done' &&
      stageCompletionPolicy !== 'activate_target_stage_when_group_tasks_done'
    ) {
      stageCompletionPolicy = 'advance_stage_when_group_tasks_done';
      groupCompletionMode = String(row.group_completion_mode || groupCompletionMode).trim();
    }
    if (
      !completionTargetStageKey &&
      row.completion_target_stage_key &&
      String(row.completion_target_stage_key).trim() !== ''
    ) {
      completionTargetStageKey = String(row.completion_target_stage_key).trim();
    }
  }
  return { stageCompletionPolicy, completionTargetStageKey, groupCompletionMode };
}

module.exports = {
  mapRow,
  listActiveByTriggerType,
  findById,
  create,
  update,
  deleteById,
  listAllPaginated,
  findGroupCompletionConfigByRuleGroupKey,
};
