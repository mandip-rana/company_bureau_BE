const { isValidId } = require('../../shared/utils/id.util.js');
const {
  ALLOWED_ORDER_FORM_FORMATION_TYPES,
  normalizeOrderFormFormationType,
  isAllowedOrderFormFormationType,
} = require('./formation-type.constants');
const { isKnownOngoingServiceFormKey } = require('./ongoing-service-keys');
const { isAdditionalOneOffAosServiceKey } = require('./additional-one-off-aos.util');

function isStandaloneIntakeServiceTypeKey(key) {
  const k = String(key || '')
    .trim()
    .toLowerCase();
  if (!k) return false;
  return isKnownOngoingServiceFormKey(k) || isAdditionalOneOffAosServiceKey(k);
}

/**
 * Resolve intake formation label for token-less submit (top-level wins over meta_json).
 * Standalone ongoing / additional one-off (`*_aos`) webhooks may send only `service_type` (no formation_type);
 * treat as `company` intake so formation snapshot + service lines match the company-style AML pipeline.
 * @param {object} body
 * @returns {string|null} normalized allowlisted value or null if missing
 */
function resolveFormationTypeFromUnlinkedBody(body) {
  const b = body && typeof body === 'object' ? body : {};
  const top = normalizeOrderFormFormationType(b.formation_type);
  if (top) return top;
  const mj = b.meta_json;
  if (mj && typeof mj === 'object' && !Array.isArray(mj)) {
    const inner = normalizeOrderFormFormationType(mj.formation_type);
    if (inner) return inner;
  }
  const fromTop =
    b.service_type != null && String(b.service_type).trim()
      ? String(b.service_type).trim().toLowerCase()
      : b.serviceType != null && String(b.serviceType).trim()
        ? String(b.serviceType).trim().toLowerCase()
        : '';
  if (fromTop && isStandaloneIntakeServiceTypeKey(fromTop)) {
    return 'company';
  }
  if (mj && typeof mj === 'object' && !Array.isArray(mj)) {
    const fromMeta =
      mj.service_type != null && String(mj.service_type).trim()
        ? String(mj.service_type).trim().toLowerCase()
        : mj.serviceType != null && String(mj.serviceType).trim()
          ? String(mj.serviceType).trim().toLowerCase()
          : '';
    if (fromMeta && isStandaloneIntakeServiceTypeKey(fromMeta)) {
      return 'company';
    }
  }
  return null;
}

function validateSendOrderFormRequest(body) {
  const errors = [];
  if (body.subject === undefined || body.subject === null || !String(body.subject).trim()) {
    errors.push('subject is required');
  }
  if (body.body === undefined || body.body === null || typeof body.body !== 'string') {
    errors.push('body is required and must be a string');
  }
  if (body.mailbox_id === undefined || body.mailbox_id === null || body.mailbox_id === '') {
    errors.push('mailbox_id is required');
  } else if (!isValidId(body.mailbox_id)) {
    errors.push('mailbox_id must be a valid id');
  }
  if (body.form_id === undefined || body.form_id === null) {
    errors.push('form_id is required');
  } else if (Array.isArray(body.form_id)) {
    if (body.form_id.length === 0) {
      errors.push('form_id must contain at least one order form id');
    } else if (body.form_id.some((id) => !isValidId(id))) {
      errors.push('form_id must contain valid ids only');
    }
  } else if (!isValidId(body.form_id)) {
    errors.push('form_id must be a valid id or an array of valid ids');
  }
  if (
    body.formation_type !== undefined &&
    body.formation_type !== null &&
    String(body.formation_type).trim() !== '' &&
    !isAllowedOrderFormFormationType(body.formation_type)
  ) {
    errors.push(`formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')}`);
  }
  if (
    body.form_version !== undefined &&
    (typeof body.form_version !== 'string' || !String(body.form_version).trim())
  ) {
    errors.push('form_version must be a non-empty string when provided');
  }
  return errors;
}

function validateToken(token) {
  const errors = [];
  if (!token || typeof token !== 'string' || !token.trim()) {
    errors.push('token is required');
  }
  return errors;
}

function validateSubmitPayload(body, resolvedToken) {
  const errors = validateToken(resolvedToken);
  const hasWrappedMetaJson =
    body.meta_json !== undefined && body.meta_json !== null && typeof body.meta_json === 'object';
  const rawKeys = Object.keys(body || {}).filter((k) => !['token', 'form_version'].includes(k));
  if (!hasWrappedMetaJson && rawKeys.length === 0) {
    errors.push('Payload data is required');
  }
  if (body.meta_json !== undefined && (body.meta_json === null || typeof body.meta_json !== 'object')) {
    errors.push('meta_json must be an object when provided');
  }
  if (
    body.form_version !== undefined &&
    (typeof body.form_version !== 'string' || !String(body.form_version).trim())
  ) {
    errors.push('form_version must be a non-empty string when provided');
  }
  return errors;
}

/**
 * Token-less branch of POST /submit (no token in body or Authorization). Email must exist on meta after normalisation.
 */
function validateUnlinkedSubmitPayload(body) {
  const errors = [];
  const hasWrappedMetaJson =
    body.meta_json !== undefined && body.meta_json !== null && typeof body.meta_json === 'object';
  const rawKeys = Object.keys(body || {}).filter(
    (k) => !['form_version', 'formation_type'].includes(k)
  );
  if (!hasWrappedMetaJson && rawKeys.length === 0) {
    errors.push('Payload data is required');
  }
  if (
    body.meta_json !== undefined &&
    (body.meta_json === null || typeof body.meta_json !== 'object')
  ) {
    errors.push('meta_json must be an object when provided');
  }
  if (
    body.form_version !== undefined &&
    (typeof body.form_version !== 'string' || !String(body.form_version).trim())
  ) {
    errors.push('form_version must be a non-empty string when provided');
  }
  const resolved = resolveFormationTypeFromUnlinkedBody(body);
  if (!resolved) {
    errors.push(
      'formation_type is required (top-level or meta_json.formation_type), or service_type must be a known ongoing or additional one-off (_aos) product key'
    );
  } else if (!isAllowedOrderFormFormationType(resolved)) {
    errors.push(`formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')}`);
  }
  return errors;
}

/**
 * Authenticated CRM revision: body must be `{ "meta_json": { ... } }` only.
 * `form_version` is set server-side (auto bump from latest submission).
 */
function validateOrderFormRevisionPayload(body) {
  const errors = [];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    errors.push('Body must be a JSON object');
    return errors;
  }
  const keys = Object.keys(body);
  const unexpected = keys.filter((k) => k !== 'meta_json' && k !== 'aml_compliance_required');
  if (unexpected.length) {
    errors.push(
      `Only meta_json and aml_compliance_required are allowed on this endpoint; remove: ${unexpected.join(', ')}`
    );
  }
  if (body.meta_json === undefined || body.meta_json === null) {
    errors.push('meta_json is required');
  } else if (typeof body.meta_json !== 'object' || Array.isArray(body.meta_json)) {
    errors.push('meta_json must be a non-empty object');
  }
  return errors;
}

module.exports = {
  validateSendOrderFormRequest,
  validateToken,
  validateSubmitPayload,
  validateUnlinkedSubmitPayload,
  validateOrderFormRevisionPayload,
  resolveFormationTypeFromUnlinkedBody,
  isStandaloneIntakeServiceTypeKey,
};
