const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const assignmentRuleRepo = require('../../database/repositories/assignment-rule.repository');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const { resolveFormationTypeFromServiceKey } = require('../order-form-requests/formation-type.constants');
const { formatSnakeCaseLabel } = require('../../shared/utils/format-snake-case-label');

function normKey(v) {
  return v != null ? String(v).trim().toLowerCase() : '';
}

function normServiceKey(raw) {
  return raw != null ? String(raw).trim().toLowerCase() : '';
}

/** DB / engine values: `direct_user` | `round_robin` (also accepts API display labels on write). */
function normalizeAssignmentType(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (lower === 'direct_user' || lower === 'direct user') return 'direct_user';
  if (lower === 'round_robin' || lower === 'round robin') return 'round_robin';
  const underscored = lower.replace(/\s+/g, '_');
  if (underscored === 'direct_user' || underscored === 'round_robin') return underscored;
  return '';
}

/** API display label: `Direct User` | `Round Robin`. */
function formatAssignmentNameForApi(raw) {
  const key = normalizeAssignmentType(raw);
  if (key === 'direct_user') return 'Direct User';
  if (key === 'round_robin') return 'Round Robin';
  return formatSnakeCaseLabel(raw);
}

function ruleToApiResponse(rule) {
  if (!rule) return null;
  const assignmentType = normalizeAssignmentType(rule.assignmentType) || rule.assignmentType;
  return {
    ...rule,
    assignmentType,
    assignmentName: formatAssignmentNameForApi(rule.assignmentType),
  };
}

/** Only active, well-formed rules participate in order-form assignment. */
function isRuleEligibleForAssignment(rule) {
  if (!rule || rule.isActive !== true) return false;
  const at = normalizeAssignmentType(rule.assignmentType);
  if (at === 'direct_user') {
    return isValidId(rule.assignUserId);
  }
  if (at === 'round_robin') {
    return isValidId(rule.departmentId);
  }
  return false;
}

async function enrichServiceNameFromTemplates(db, data) {
  if (!data?.serviceKey) return data;
  const existing = data.serviceName != null ? String(data.serviceName).trim() : '';
  if (existing) return data;
  const tpl = await serviceStageTemplateRepo.findActiveByServiceKey(db, data.serviceKey);
  if (tpl?.name) data.serviceName = tpl.name;
  return data;
}

function compareCondition(fieldValue, operator, expected) {
  const op = normKey(operator || 'equals');
  if (op === 'is_null') return fieldValue == null || String(fieldValue).trim() === '';
  if (op === 'equals') return normKey(fieldValue) === normKey(expected);
  if (op === 'not_equals') return normKey(fieldValue) !== normKey(expected);
  if (op === 'contains') {
    return String(fieldValue || '').toLowerCase().includes(String(expected || '').toLowerCase());
  }
  if (op === 'greater_than') return Number(fieldValue) > Number(expected);
  if (op === 'less_than') return Number(fieldValue) < Number(expected);
  if (op === 'in') {
    const arr = Array.isArray(expected) ? expected : [expected];
    return arr.some((x) => normKey(x) === normKey(fieldValue));
  }
  return false;
}

function getPathValue(obj, path) {
  if (!obj || typeof obj !== 'object') return undefined;
  const parts = String(path || '').split('.').filter(Boolean);
  if (!parts.length) return undefined;
  let cur = obj;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) {
      return undefined;
    }
    cur = cur[p];
  }
  return cur;
}

function matchesConditionDsl(node, ctx) {
  if (!node || typeof node !== 'object') return true;
  if (Array.isArray(node.and)) return node.and.every((n) => matchesConditionDsl(n, ctx));
  if (Array.isArray(node.or)) return node.or.some((n) => matchesConditionDsl(n, ctx));
  const field = node.field != null ? String(node.field).trim() : '';
  if (!field) return true;
  const fieldValue = getPathValue(ctx, field);
  return compareCondition(fieldValue, node.operator, node.value);
}

function matchesConditions(conditionsJson, ctx) {
  const c = conditionsJson && typeof conditionsJson === 'object' ? conditionsJson : {};
  if (!Array.isArray(c.and) && !Array.isArray(c.or) && c.field == null) {
    for (const [k, v] of Object.entries(c)) {
      if (v === null || v === undefined) continue;
      const cv = getPathValue(ctx, k);
      if (cv === undefined || cv === null) return false;
      if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(String(v).trim()))) {
        if (!sameId(cv, v)) return false;
      } else if (normKey(cv) !== normKey(v)) return false;
    }
    return true;
  }
  return matchesConditionDsl(c, ctx);
}

function ruleEffectiveServiceKey(rule) {
  return rule?.serviceKey ? normServiceKey(rule.serviceKey) : '';
}

function ruleMatchesServiceKey(rule, targetServiceKey, formationType = null) {
  const want = normServiceKey(targetServiceKey);
  if (!want) return false;
  const rk = ruleEffectiveServiceKey(rule);
  if (!rk) {
    if (!formationType) return true;
    return normKey(rule.formationType) === normKey(formationType);
  }
  return rk === want;
}

function resolveServiceKeyFromPayloadInput(serviceKeyRaw) {
  return serviceKeyRaw != null ? normServiceKey(serviceKeyRaw) : '';
}

async function applyRuleAssignment(client, rule) {
  if (!isRuleEligibleForAssignment(rule)) return null;

  const at = normalizeAssignmentType(rule.assignmentType);
  if (at === 'direct_user') {
    const targetUserId = normalizeId(rule.assignUserId);
    const row = await assignmentRuleRepo.findDirectUserById(client, targetUserId);
    if (!row || !sameId(row.id, targetUserId)) return null;
    return {
      assignmentRuleId: normalizeId(rule.id),
      assignedToUserId: targetUserId,
      departmentId: row.department_id != null ? normalizeId(row.department_id) : null,
      departmentName: row.department_name ?? null,
      assignmentType: 'direct_user',
      matchedServiceKey: ruleEffectiveServiceKey(rule) || null,
    };
  }
  if (at === 'round_robin') {
    const departmentId = normalizeId(rule.departmentId);
    const row = await assignmentRuleRepo.resolveRoundRobinUserForDepartment(
      client,
      normalizeId(rule.id),
      departmentId
    );
    if (!row || !sameId(row.department_id, departmentId)) return null;
    return {
      assignmentRuleId: normalizeId(rule.id),
      assignedToUserId: normalizeId(row.id),
      departmentId,
      departmentName: row.department_name ?? null,
      assignmentType: 'round_robin',
      matchedServiceKey: ruleEffectiveServiceKey(rule) || null,
    };
  }
  return null;
}

function validatePayload(body, { partial = false, existing = null } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const assignmentRuleName =
    b.assignment_rule_name ?? b.assignmentRuleName ?? b.rule_name ?? b.ruleName;
  const serviceKeyRaw = b.service_key ?? b.serviceKey;
  const serviceNameRaw = b.service_name ?? b.serviceName;
  const assignmentType = b.assignment_type ?? b.assignmentType;
  const departmentId = b.assign_team_id ?? b.department_id ?? b.departmentId ?? null;
  const assignUserId = b.assign_user_id ?? b.user_id ?? b.assignUserId ?? null;
  const conditionsJson = b.conditions_json ?? b.conditionsJson ?? {};
  const priorityRaw = b.priority;
  const isActiveRaw = b.is_active ?? b.isActive;

  const out = {};
  const errs = [];

  if (!partial || assignmentRuleName !== undefined) {
    const rn = assignmentRuleName != null ? String(assignmentRuleName).trim() : '';
    if (!rn) errs.push('assignment_rule_name is required');
    else out.assignmentRuleName = rn;
  }

  if (!partial || serviceKeyRaw !== undefined) {
    const sk = resolveServiceKeyFromPayloadInput(serviceKeyRaw);
    if (!partial && !sk) {
      errs.push('service_key is required (e.g. named_secretary_only or company_formation)');
    } else if (sk) {
      out.serviceKey = sk;
      out.formationType = resolveFormationTypeFromServiceKey(sk) || 'company';
    }
  }

  if (!partial || serviceNameRaw !== undefined) {
    const nameTrimmed =
      serviceNameRaw != null && String(serviceNameRaw).trim() !== ''
        ? String(serviceNameRaw).trim()
        : '';
    if (nameTrimmed) out.serviceName = nameTrimmed;
    else if (serviceNameRaw !== undefined && !out.serviceKey) {
      out.serviceName = null;
    }
  }

  if (!partial || assignmentType !== undefined) {
    const at = normalizeAssignmentType(assignmentType);
    if (!at) {
      errs.push('assignment_type must be direct_user or round_robin');
    } else {
      out.assignmentType = at;
    }
  }
  if (!partial || departmentId !== undefined) {
    out.departmentId =
      departmentId == null || departmentId === '' ? null : normalizeId(departmentId);
    if (out.departmentId != null && !isValidId(out.departmentId)) {
      errs.push('department_id must be a valid UUID');
    }
  }
  if (!partial || assignUserId !== undefined) {
    out.assignUserId =
      assignUserId == null || assignUserId === '' ? null : normalizeId(assignUserId);
    if (out.assignUserId != null && !isValidId(out.assignUserId)) {
      errs.push('assign_user_id must be a valid UUID');
    }
  }
  if (!partial || conditionsJson !== undefined) {
    out.conditionsJson =
      conditionsJson != null && typeof conditionsJson === 'object' && !Array.isArray(conditionsJson)
        ? conditionsJson
        : {};
  }
  if (!partial || priorityRaw !== undefined) {
    const p = priorityRaw == null || priorityRaw === '' ? 100 : Number(priorityRaw);
    if (!Number.isFinite(p)) errs.push('priority must be numeric');
    else out.priority = p;
  }
  if (!partial || isActiveRaw !== undefined) {
    out.isActive = isActiveRaw === true || isActiveRaw === 'true' || isActiveRaw === 1;
  }

  const effectiveType =
    out.assignmentType ?? (partial && existing ? normalizeAssignmentType(existing.assignmentType) : '');
  const effectiveAssignUserId =
    out.assignUserId ?? (partial && existing ? existing.assignUserId : null);
  const effectiveDepartmentId =
    out.departmentId ?? (partial && existing ? existing.departmentId : null);

  if (effectiveType === 'direct_user' && !effectiveAssignUserId) {
    errs.push('assign_user_id is required for direct_user');
  }
  if (effectiveType === 'round_robin' && !effectiveDepartmentId) {
    errs.push('assign_team_id/department_id is required for round_robin');
  }
  if (errs.length) {
    const err = new Error(errs.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  return out;
}

async function listRules(query = {}) {
  const page = parseInt(query.page, 10) || 1;
  const limit = parseInt(query.limit, 10) || 50;
  const result = await assignmentRuleRepo.list(pool, { page, limit });
  return {
    ...result,
    items: (result.items || []).map(ruleToApiResponse),
  };
}

async function listServiceCatalog() {
  return serviceStageTemplateRepo.listActiveServiceKeyNamePairs(pool);
}

async function getRuleById(id) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const row = await assignmentRuleRepo.findById(pool, rid);
  if (!row) {
    const err = new Error('Assignment rule not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return ruleToApiResponse(row);
}

async function createRule(body = {}) {
  const data = validatePayload(body, { partial: false });
  await enrichServiceNameFromTemplates(pool, data);
  return ruleToApiResponse(await assignmentRuleRepo.create(pool, data));
}

async function updateRule(id, body = {}) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await assignmentRuleRepo.findById(pool, rid);
  if (!existing) {
    const err = new Error('Assignment rule not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const patch = validatePayload(body, { partial: true, existing });
  if (patch.serviceKey) {
    patch.formationType = resolveFormationTypeFromServiceKey(patch.serviceKey) || 'company';
  }
  if (patch.serviceKey && patch.serviceName === undefined) {
    await enrichServiceNameFromTemplates(pool, patch);
  }
  return ruleToApiResponse(await assignmentRuleRepo.update(pool, rid, patch));
}

async function deleteRule(id) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await assignmentRuleRepo.findById(pool, rid);
  if (!existing) {
    const err = new Error('Assignment rule not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const deleted = await assignmentRuleRepo.deleteById(pool, rid);
  return {
    id: rid,
    deleted: deleted != null,
  };
}

async function resolveForServiceKey(
  client,
  rules,
  targetServiceKey,
  metaJson,
  serviceKeys,
  formationType = null
) {
  const want = normServiceKey(targetServiceKey);
  if (!want) return null;

  for (const rule of rules) {
    if (!isRuleEligibleForAssignment(rule)) continue;
    if (!ruleMatchesServiceKey(rule, want, formationType)) continue;
    const condCtx = {
      serviceKey: want,
      serviceKeys,
      metaJson: metaJson && typeof metaJson === 'object' ? metaJson : {},
    };
    if (!matchesConditions(rule.conditionsJson, condCtx)) continue;
    const hit = await applyRuleAssignment(client, rule);
    if (hit) return hit;
  }
  return null;
}

/**
 * Match active rules by `service_key` (global one rule per product line).
 * @param {{ metaJson?: object, submissionServices?: array, targetServiceKey?: string|null }} payload
 */
async function resolveAssignmentForOrderFormSubmitInTransaction(client, payload = {}) {
  const submissionServices = Array.isArray(payload.submissionServices) ? payload.submissionServices : [];
  const serviceKeys = submissionServices.map((s) => s?.serviceKey).filter(Boolean);
  const metaJson = payload.metaJson && typeof payload.metaJson === 'object' ? payload.metaJson : {};
  const targetServiceKey =
    payload.targetServiceKey != null ? String(payload.targetServiceKey).trim() : null;

  const formationType =
    payload.formationType != null ? String(payload.formationType).trim() || 'company' : 'company';

  const keys = [
    ...new Set(
      [...serviceKeys, ...(targetServiceKey ? [targetServiceKey] : [])]
        .map((k) => normServiceKey(k))
        .filter(Boolean)
    ),
  ];
  if (!keys.length) return null;

  const rules = await assignmentRuleRepo.listActiveForOrderFormSubmit(client, keys, formationType);
  if (!rules.length) return null;

  if (targetServiceKey) {
    return resolveForServiceKey(
      client,
      rules,
      targetServiceKey,
      metaJson,
      serviceKeys,
      formationType
    );
  }

  for (const svc of submissionServices) {
    if (!svc?.serviceKey) continue;
    const hit = await resolveForServiceKey(
      client,
      rules,
      svc.serviceKey,
      metaJson,
      serviceKeys,
      formationType
    );
    if (hit) return hit;
  }

  return null;
}

module.exports = {
  listRules,
  listServiceCatalog,
  getRuleById,
  createRule,
  updateRule,
  deleteRule,
  resolveAssignmentForOrderFormSubmitInTransaction,
  formatAssignmentNameForApi,
  formatAssignmentTypeForApi: formatAssignmentNameForApi,
  normalizeAssignmentType,
};
