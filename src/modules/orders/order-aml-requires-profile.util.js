const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');

const FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS = new Set([
  'branch_formation',
  'readymade_formation',
  'express_formation',
  'uk_formation',
]);

async function resolveActiveStageTemplateForServiceKey(client, serviceKey) {
  const key = String(serviceKey || '').trim();
  if (!key) return null;
  let template = await serviceStageTemplateRepo.findActiveByServiceKey(client, key);
  if (!template && !FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS.has(key)) {
    template = await serviceStageTemplateRepo.findActiveByServiceKey(client, 'company_formation');
  }
  return template;
}

/**
 * True when at least one line uses an active template with service_stage_templates.requires_aml.
 * @param {import('pg').PoolClient} client
 * @param {{ serviceKey?: string|null }[]} submissionServices
 */
async function submissionServicesRequireAmlProfile(client, submissionServices) {
  if (!Array.isArray(submissionServices) || submissionServices.length === 0) {
    return false;
  }
  await serviceStageTemplateRepo.syncRequiresAmlFlagsFromSteps(client);
  for (const svc of submissionServices) {
    const template = await resolveActiveStageTemplateForServiceKey(client, svc?.serviceKey);
    if (template?.requiresAml === true) return true;
  }
  return false;
}

/**
 * @param {import('pg').PoolClient} client
 * @param {string} orderId
 */
async function orderActiveServicesRequireAmlProfile(client, orderId) {
  const orderServiceRepo = require('../../database/repositories/order-service.repository');
  const lines = await orderServiceRepo.listByOrderId(client, orderId);
  const active = (lines || []).filter(
    (line) => line && line.isActive !== false && String(line.status || '').toLowerCase() !== 'cancelled'
  );
  return submissionServicesRequireAmlProfile(
    client,
    active.map((line) => ({ serviceKey: line.serviceKey }))
  );
}

async function loadActiveTemplateRequiresAmlMap(client) {
  await serviceStageTemplateRepo.syncRequiresAmlFlagsFromSteps(client);
  const res = await client.query(
    `SELECT DISTINCT ON (service_key) service_key, requires_aml
     FROM service_stage_templates
     WHERE is_active = true
     ORDER BY service_key, id DESC`
  );
  const map = new Map();
  for (const row of res.rows) {
    if (!row.service_key) continue;
    map.set(String(row.service_key).trim(), row.requires_aml === true);
  }
  return map;
}

function serviceKeyRequiresAmlFromTemplateMap(serviceKey, templateRequiresAmlMap) {
  const key = String(serviceKey || '').trim();
  if (!key || !templateRequiresAmlMap || templateRequiresAmlMap.size === 0) return false;
  if (templateRequiresAmlMap.has(key)) return templateRequiresAmlMap.get(key) === true;
  if (!FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS.has(key)) {
    return templateRequiresAmlMap.get('company_formation') === true;
  }
  return false;
}

function activeOrderServiceLines(lines) {
  return (lines || []).filter(
    (line) => line && line.isActive !== false && String(line.status || '').toLowerCase() !== 'cancelled'
  );
}

/**
 * Batch `requires_aml` check for order list/search rows (one template sync + map lookup per order).
 * @param {Map<string, object[]>} servicesByOrderId
 * @returns {Map<string, boolean>}
 */
function batchServicesRequireAmlProfileForOrders(servicesByOrderId, templateRequiresAmlMap) {
  const out = new Map();
  for (const [orderId, lines] of servicesByOrderId || []) {
    const active = activeOrderServiceLines(lines);
    let requires = false;
    for (const line of active) {
      if (serviceKeyRequiresAmlFromTemplateMap(line.serviceKey, templateRequiresAmlMap)) {
        requires = true;
        break;
      }
    }
    out.set(orderId, requires);
  }
  return out;
}

module.exports = {
  submissionServicesRequireAmlProfile,
  orderActiveServicesRequireAmlProfile,
  loadActiveTemplateRequiresAmlMap,
  serviceKeyRequiresAmlFromTemplateMap,
  batchServicesRequireAmlProfileForOrders,
  activeOrderServiceLines,
};
