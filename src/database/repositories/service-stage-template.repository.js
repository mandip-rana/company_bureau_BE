const TABLE = 'service_stage_templates';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    serviceKey: row.service_key,
    name: row.name,
    isActive: row.is_active === true,
    requiresAml: row.requires_aml === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Recompute requires_aml from AML-related workflow stage keys (see migration 143). */
async function syncRequiresAmlFlagsFromSteps(client) {
  await client.query('SELECT sync_service_stage_template_requires_aml()');
}

/**
 * Active service_key values that participate in AML workflow (Compliance Fee triggers).
 * Excludes compliance_fee itself.
 */
async function listActiveServiceKeysRequiringAml(client) {
  await syncRequiresAmlFlagsFromSteps(client);
  const res = await client.query(
    `SELECT DISTINCT ON (service_key) service_key
     FROM ${TABLE}
     WHERE is_active = true
       AND requires_aml = true
       AND service_key IS NOT NULL
       AND service_key <> 'compliance_fee'
     ORDER BY service_key, id DESC`
  );
  return res.rows.map((r) => String(r.service_key).trim()).filter(Boolean);
}

async function findActiveByServiceKey(client, serviceKey) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE service_key = $1 AND is_active = true
     ORDER BY id DESC
     LIMIT 1`,
    [serviceKey]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Active template display names keyed by service_key (for order-form → order_services labels).
 * One row per key when unique partial index on (service_key) WHERE is_active holds.
 */
async function listActiveServiceKeyLabels(client) {
  const res = await client.query(
    `SELECT DISTINCT ON (service_key) service_key, name
     FROM ${TABLE}
     WHERE is_active = true
     ORDER BY service_key, id DESC`
  );
  const map = new Map();
  for (const r of res.rows) {
    if (r.service_key) map.set(String(r.service_key), r.name != null ? String(r.name) : '');
  }
  return map;
}

/** Active services for assignment-rule / admin dropdowns (key + display name only). */
async function listActiveServiceKeyNamePairs(client) {
  const res = await client.query(
    `SELECT DISTINCT ON (service_key) service_key, name
     FROM ${TABLE}
     WHERE is_active = true
     ORDER BY service_key, id DESC`
  );
  return res.rows
    .filter((r) => r.service_key)
    .map((r) => ({
      service_key: String(r.service_key),
      service_name: r.name != null ? String(r.name) : '',
    }))
    .sort((a, b) => a.service_name.localeCompare(b.service_name, undefined, { sensitivity: 'base' }));
}

/** Active service templates as subservice list for FE dropdowns. */
async function listActiveTemplates(client) {
  const res = await client.query(
    `SELECT DISTINCT ON (service_key) id, service_key, name
     FROM ${TABLE}
     WHERE is_active = true
     ORDER BY service_key, id DESC`
  );
  return res.rows.map((r) => ({
    id: r.id,
    serviceKey: r.service_key,
    name: r.name != null ? String(r.name) : null,
  }));
}

async function listSteps(client, templateId) {
  const res = await client.query(
    `SELECT *
     FROM service_stage_template_steps
     WHERE template_id = $1
     ORDER BY sequence_no ASC, id ASC`,
    [templateId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    templateId: r.template_id,
    stageKey: r.stage_key,
    stageName: r.stage_name,
    sequenceNo: r.sequence_no,
    isTerminal: r.is_terminal === true,
    isRejectStage: r.is_reject_stage === true,
    allowParallel: r.allow_parallel === true,
    requiresNote: r.requires_note === true,
    requiresDocument: r.requires_document === true,
    expectedDurationHours: r.expected_duration_hours ?? null,
    isShown: r.is_shown === undefined ? true : r.is_shown === true,
    updatedAt: r.updated_at ?? null,
  }));
}

async function isTransitionAllowed(client, templateId, fromStageKey, toStageKey, action) {
  const res = await client.query(
    `SELECT is_allowed
     FROM workflow_stage_transitions
     WHERE template_id = $1
       AND from_stage_key = $2
       AND to_stage_key = $3
       AND action = $4
     LIMIT 1`,
    [templateId, fromStageKey, toStageKey, action]
  );
  if (!res.rows[0]) return false;
  return res.rows[0].is_allowed === true;
}

async function listAllowedTransitions(client, templateId, fromStageKey, action) {
  const res = await client.query(
    `SELECT to_stage_key
     FROM workflow_stage_transitions
     WHERE template_id = $1
       AND from_stage_key = $2
       AND action = $3
       AND is_allowed = true
     ORDER BY id ASC`,
    [templateId, fromStageKey, action]
  );
  return res.rows.map((r) => r.to_stage_key);
}

/** Ordered side-menu / quick actions for a template (see service_action_menus migration). */
async function listActionMenus(client, templateId) {
  const res = await client.query(
    `SELECT id, service_template_id, action_key, action_name, sequence_no, stage_key,
            is_active, is_shown, created_at, updated_at
     FROM service_action_menus
     WHERE service_template_id = $1 AND is_active = true
     ORDER BY sequence_no ASC, id ASC`,
    [templateId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    serviceTemplateId: r.service_template_id,
    actionKey: r.action_key,
    actionName: r.action_name,
    sequenceNo: r.sequence_no,
    stageKey: r.stage_key ?? null,
    isActive: r.is_active === true,
    isShown: r.is_shown === undefined ? true : r.is_shown === true,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

module.exports = {
  toRow,
  findActiveByServiceKey,
  syncRequiresAmlFlagsFromSteps,
  listActiveServiceKeysRequiringAml,
  listActiveTemplates,
  listActiveServiceKeyNamePairs,
  listActiveServiceKeyLabels,
  listSteps,
  listActionMenus,
  isTransitionAllowed,
  listAllowedTransitions,
};
