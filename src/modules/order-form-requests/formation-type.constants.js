/**
 * Order-form intake labels (short codes). Maps to service_key via resolveServiceKeyFromFormationType.
 * @see docs/branch-formation-implementation-plan.md
 */

const ALLOWED_ORDER_FORM_FORMATION_TYPES = Object.freeze([
  'company',
  'branch',
  'uk',
  'express',
  'readymade',
  'business',
]);

/**
 * @param {unknown} value
 * @returns {string|null} lowercased trimmed or null
 */
function normalizeOrderFormFormationType(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim().toLowerCase();
  return s || null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isAllowedOrderFormFormationType(value) {
  const n = normalizeOrderFormFormationType(value);
  return Boolean(n && ALLOWED_ORDER_FORM_FORMATION_TYPES.includes(n));
}

/**
 * Canonical workflow key for new `order_services` rows.
 * @param {unknown} formationType
 * @returns {string} `service_stage_templates.service_key`
 */
function resolveServiceKeyFromFormationType(formationType) {
  const n = normalizeOrderFormFormationType(formationType);
  if (n === 'branch') return 'branch_formation';
  if (n === 'readymade') return 'readymade_formation';
  if (n === 'express') return 'express_formation';
  if (n === 'uk') return 'uk_formation';
  if (n === 'business') return 'business_name_registration';
  return 'company_formation';
}

/**
 * Inverse of {@link resolveServiceKeyFromFormationType} for `order_services.service_key`.
 * @param {unknown} serviceKey
 * @returns {'company'|'branch'|'uk'|'express'|'readymade'|'business'|null}
 */
function resolveFormationTypeFromServiceKey(serviceKey) {
  const k = String(serviceKey ?? '')
    .trim()
    .toLowerCase();
  if (k === 'branch_formation') return 'branch';
  if (k === 'readymade_formation') return 'readymade';
  if (k === 'express_formation') return 'express';
  if (k === 'uk_formation') return 'uk';
  if (k === 'business_name_registration') return 'business';
  if (k === 'company_formation') return 'company';
  return null;
}

/**
 * Primary order-form workflow: first active line whose `service_key` maps to a formation intake type.
 * @param {{ serviceKey?: string|null, isActive?: boolean }[]} services
 * @returns {'company'|'branch'|'uk'|'express'|'readymade'|'business'|null}
 */
function inferFormationTypeFromOrderServices(services) {
  if (!Array.isArray(services)) return null;
  for (const s of services) {
    if (!s || s.isActive === false) continue;
    const ft = resolveFormationTypeFromServiceKey(s.serviceKey);
    if (ft) return ft;
  }
  return null;
}

module.exports = {
  ALLOWED_ORDER_FORM_FORMATION_TYPES,
  normalizeOrderFormFormationType,
  isAllowedOrderFormFormationType,
  resolveServiceKeyFromFormationType,
  resolveFormationTypeFromServiceKey,
  inferFormationTypeFromOrderServices,
};
