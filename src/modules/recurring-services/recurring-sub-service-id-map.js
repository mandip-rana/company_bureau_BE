const { isValidId } = require('../../shared/utils/id.util.js');

/**
 * Maps CRM dropdown option id (GET /dropdowns/sub-services → `id`) to `order_services.service_key`.
 * Legacy numeric ids are kept for reference; UUID option ids are accepted when valid.
 */
const SUB_SERVICE_ID_TO_SERVICE_KEY = {
  26: 'company_formation',
  27: 'branch_formation',
  28: 'express_formation',
  29: 'readymade_formation',
  30: 'uk_formation',
  75: 'lp_formation',
  76: 'business_name_registration',
  82: 'first_annual_return',
  83: 'tax_registration',
  84: 'rbo_filing',
  85: 'director_bond',
  86: 'bank_account_setup',
  87: 'first_annual_return',
  88: 'voluntary_strike_off',
  89: 'section_343_court_application',
  90: 'ipn_application',
  91: 'cosec_work',
  110: 'compliance_fee',
  112: 'business_name_registration',
  102: 'annual_branch_compliance_ra',
  103: 'annual_branch_compliance_ro_ra',
  98: 'ro_with_named_secretary',
  99: 'cosec_with_named_secretary',
  100: 'cosec_ro_service',
  101: 'cosec_ro_named_secretary',
  94: 'named_secretary_only',
  95: 'annual_registered_office_only',
  96: 'annual_company_secretarial',
  97: 'shares_in_trust',
  104: 'virtual_office',
  105: 'mail_scanning',
  106: 'web_design_web_hosting',
  107: 'uk_annual_ro',
  108: 'uk_annual_cosec',
  109: 'uk_annual_ro_and_cosec',
  113: 'annual_branch_compliance_ro',
};

const KNOWN_SUB_SERVICE_IDS = new Set(Object.keys(SUB_SERVICE_ID_TO_SERVICE_KEY));

/**
 * @param {string|number|null|undefined} rawId
 * @returns {string|null} service_key or null if missing / unknown
 */
function resolveServiceKeyFromSubServiceId(rawId) {
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') return null;
  const id = String(rawId).trim();
  const key = SUB_SERVICE_ID_TO_SERVICE_KEY[id];
  return key != null && String(key).trim() !== '' ? String(key).trim().toLowerCase() : null;
}

function isKnownSubServiceId(rawId) {
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') return false;
  const id = String(rawId).trim();
  if (KNOWN_SUB_SERVICE_IDS.has(id)) return true;
  return isValidId(id);
}

module.exports = {
  SUB_SERVICE_ID_TO_SERVICE_KEY,
  resolveServiceKeyFromSubServiceId,
  isKnownSubServiceId,
};
