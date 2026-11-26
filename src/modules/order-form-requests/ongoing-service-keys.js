/**
 * Known `service_key` / root `service_type` values for standalone ongoing order-form payloads.
 * Must match CRM `service_stage_templates.service_key` / portal `service_type`.
 * Extend this set when new ongoing products are added.
 */
const ONGOING_SERVICE_FORM_KEYS = new Set([
  'named_secretary_only',
  'annual_registered_office_only',
  'annual_company_secretarial',
  'shares_in_trust',
  'ro_with_named_secretary',
  'cosec_with_named_secretary',
  'cosec_ro_service',
  'cosec_ro_named_secretary',
  'annual_branch_compliance_ro',
  'annual_branch_compliance_ra',
  'annual_branch_compliance_ro_ra',
  'uk_annual_ro',
  'uk_annual_cosec',
  'uk_annual_ro_and_cosec',
  'mail_scanning',
  'virtual_office',
]);

const UK_ONGOING_SERVICE_FORM_KEYS = new Set([
  'uk_annual_ro',
  'uk_annual_cosec',
  'uk_annual_ro_and_cosec',
]);

function isKnownOngoingServiceFormKey(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return ONGOING_SERVICE_FORM_KEYS.has(k);
}

function isUkOngoingServiceFormKey(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return UK_ONGOING_SERVICE_FORM_KEYS.has(k);
}

/** Virtual office standalone: `service_details` + `company_details` + directors / BOs at root. */
function isVirtualOfficeStandaloneShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.new_company && typeof meta.new_company === 'object') return false;
  if (meta.your_details && typeof meta.your_details === 'object') return false;
  const st = String(meta.service_type || '')
    .trim()
    .toLowerCase();
  if (st === 'virtual_office') return true;
  const sd = meta.service_details;
  return Boolean(sd && typeof sd === 'object' && String(sd.selected_package || '').trim() !== '');
}

/** Mail scanning standalone: `client_details` + `company_details` with scan/forward fields. */
function isMailScanningStandaloneShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.new_company && typeof meta.new_company === 'object') return false;
  if (meta.your_details && typeof meta.your_details === 'object') return false;
  if (isBranchOngoingStandaloneShape(meta) || isUkOngoingStandaloneShape(meta)) return false;
  if (!meta.client_details || typeof meta.client_details !== 'object') return false;
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  return Boolean(
    cod.scanned_post_email !== undefined ||
      cod.hard_copy_handling !== undefined ||
      (cod.forwarding_address && typeof cod.forwarding_address === 'object')
  );
}

/** IE branch ongoing portal shape: `client_details` + `branch_details` / `mother_company`. */
function isBranchOngoingStandaloneShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.new_company && typeof meta.new_company === 'object') return false;
  if (meta.your_details && typeof meta.your_details === 'object') return false;
  if (!meta.client_details || typeof meta.client_details !== 'object') return false;
  const bd = meta.branch_details && typeof meta.branch_details === 'object';
  const mc = meta.mother_company && typeof meta.mother_company === 'object';
  return Boolean(bd || mc);
}

/** UK ongoing portal shape: `client_details` + `company_details`, UK services / shareholders. */
function isUkOngoingStandaloneShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (meta.new_company && typeof meta.new_company === 'object') return false;
  if (meta.your_details && typeof meta.your_details === 'object') return false;
  if (isBranchOngoingStandaloneShape(meta)) return false;
  if (!meta.client_details || typeof meta.client_details !== 'object') return false;
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  if (!Object.keys(cod).length) return false;
  const sr = meta.services_required && typeof meta.services_required === 'object' ? meta.services_required : {};
  const ukServiceSignals =
    sr.combined_secretarial_compliance !== undefined || sr.registered_office_option !== undefined;
  return Boolean(ukServiceSignals || (Array.isArray(meta.shareholders) && meta.shareholders.length > 0));
}

/** Original eight IE ongoing products (`company_details` + PA + AML, no branch/UK portal blocks). */
function isLegacyIrishOngoingStandaloneShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (
    isBranchOngoingStandaloneShape(meta) ||
    isUkOngoingStandaloneShape(meta) ||
    isMailScanningStandaloneShape(meta) ||
    isVirtualOfficeStandaloneShape(meta)
  ) {
    return false;
  }
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const hasCompany = Object.keys(cod).length > 0;
  const hasPa =
    (meta.pa_aml_status && typeof meta.pa_aml_status === 'object') ||
    (meta.pa_aml && typeof meta.pa_aml === 'object');
  const hasAml =
    (meta.aml_cft && typeof meta.aml_cft === 'object') ||
    (meta.aml && typeof meta.aml === 'object');
  return Boolean(hasCompany && hasPa && hasAml && !meta.new_company && !meta.your_details);
}

module.exports = {
  ONGOING_SERVICE_FORM_KEYS,
  UK_ONGOING_SERVICE_FORM_KEYS,
  isKnownOngoingServiceFormKey,
  isUkOngoingServiceFormKey,
  isMailScanningStandaloneShape,
  isVirtualOfficeStandaloneShape,
  isBranchOngoingStandaloneShape,
  isUkOngoingStandaloneShape,
  isLegacyIrishOngoingStandaloneShape,
};
