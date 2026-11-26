const { resolveServiceKeyFromSubServiceId } = require('../recurring-services/recurring-sub-service-id-map');
const {
  resolveAdditionalOneOffAosServiceKey,
  getAdditionalOneOffAosDisplayName,
  isAdditionalOneOffAosServiceKey,
  isFormationOrderServiceKey,
  mapPipedAdditionalServiceLabelToAosKey,
} = require('./additional-one-off-aos.util');

const SUB_CATEGORY_TO_ONGOING_SERVICE_ALIASES = {
  core_sub_service: ['core services'],
  combined_sub_service: ['combined services'],
  branch_sub_service: ['branch services'],
  support_sub_service: ['support services'],
  uk_sub_service: ['uk services'],
  compliance_sub_service: ['compliance'],
};

const SERVICE_KEY_TO_SUB_SERVICE = {
  tax_registration_aos: { cat: 'additional_one_off_sub_service', aliases: ['tax registration'] },
  bank_account_setup_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['bank account setup', 'bank account'],
  },
  rbo_filing_aos: { cat: 'additional_one_off_sub_service', aliases: ['rbo filing', 'rbo'] },
  first_annual_return_filing_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['first annual return filing', 'first annual return'],
  },
  full_annual_return_filing_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['full annual return', 'full annual return filing'],
  },
  voluntary_strike_off_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['voluntary strike off', 'voluntary strike-off'],
  },
  section_137_bond_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['section 137 bond', 'section 137', 'director bond', 'eea bond'],
  },
  ipn_application_aos: {
    cat: 'additional_one_off_sub_service',
    aliases: ['ipn application', 'ipn', 'vif filing', 'vif'],
  },
  cosec_work: { cat: 'additional_one_off_sub_service', aliases: ['cosec work'] },
  section_343_court_application: {
    cat: 'additional_one_off_sub_service',
    aliases: ['section 343', 'section 343 court application'],
  },
  director_bond: { cat: 'additional_one_off_sub_service', aliases: ['director bond'] },
  tax_registration: { cat: 'additional_one_off_sub_service', aliases: ['tax registration'] },
  bank_account_setup: { cat: 'additional_one_off_sub_service', aliases: ['bank account setup'] },
  rbo_filing: { cat: 'additional_one_off_sub_service', aliases: ['rbo filing'] },
  first_annual_return: {
    cat: 'additional_one_off_sub_service',
    aliases: ['first annual return', 'first annual return filing'],
  },
  full_annual_return: {
    cat: 'additional_one_off_sub_service',
    aliases: ['full annual return', 'full annual return filing'],
  },
  virtual_office: {
    cat: 'support_sub_service',
    aliases: [
      'virtual office',
      'virtual office service',
      'silver virtual office',
      'gold virtual office',
      'bronze virtual office',
    ],
  },
  named_secretary_only: {
    cat: 'core_sub_service',
    aliases: ['named secretary only', 'named secretary only service'],
  },
  annual_registered_office_only: {
    cat: 'core_sub_service',
    aliases: [
      'annual registered office only',
      'registered office only',
      'annual registered office only service',
    ],
  },
  annual_company_secretarial: {
    cat: 'core_sub_service',
    aliases: [
      'annual company secretarial',
      'annual company secretarial service',
      'company secretarial service',
    ],
  },
  shares_in_trust: {
    cat: 'core_sub_service',
    aliases: [
      'shares in trust',
      'shares in trust not available',
      'shares in trust (not available)',
    ],
  },
  ro_with_named_secretary: {
    cat: 'combined_sub_service',
    aliases: [
      'registered office with named secretary',
      'annual registered office with named secretary',
      'ro with named secretary',
    ],
  },
  cosec_with_named_secretary: {
    cat: 'combined_sub_service',
    aliases: [
      'company secretarial with named secretary',
      'annual company secretarial with named secretary',
      'cosec with named secretary',
    ],
  },
  cosec_ro_service: {
    cat: 'combined_sub_service',
    aliases: [
      'company secretarial & ro service',
      'secretarial & ro service',
      'annual company secretarial & ro service',
      'company secretarial and ro service',
    ],
  },
  cosec_ro_named_secretary: {
    cat: 'combined_sub_service',
    aliases: [
      'company secretarial + ro + named secretary',
      'annual company secretarial, ro service & named secretary',
      'company secretarial, ro service & named secretary',
      'cosec ro named secretary',
      'annual company secretarial ro service named secretary',
    ],
  },
  annual_branch_compliance_ro: {
    cat: 'branch_sub_service',
    aliases: [
      'annual branch compliance & registered office',
      'annual branch compliance registered office',
    ],
  },
  annual_branch_compliance_ra: {
    cat: 'branch_sub_service',
    aliases: [
      'annual branch compliance & registered agent',
      'annual branch compliance registered agent',
    ],
  },
  annual_branch_compliance_ro_ra: {
    cat: 'branch_sub_service',
    aliases: [
      'annual branch compliance, ro service & registered agent',
      'annual branch compliance, ro & registered agent',
    ],
  },
  mail_scanning: {
    cat: 'support_sub_service',
    aliases: ['mail scanning', 'mail scanning service'],
  },
  web_design_web_hosting: {
    cat: 'support_sub_service',
    aliases: ['web design', 'web hosting', 'web design / web hosting'],
  },
  uk_annual_ro: {
    cat: 'uk_sub_service',
    aliases: ['uk annual registered office', 'uk registered office'],
  },
  uk_annual_cosec: {
    cat: 'uk_sub_service',
    aliases: [
      'uk annual company secretarial',
      'uk annual company secretarial service',
      'uk company secretarial',
    ],
  },
  uk_annual_ro_and_cosec: {
    cat: 'uk_sub_service',
    aliases: [
      'uk annual registered office & company secretarial',
      'uk annual ro and cosec',
      'uk ro and cosec',
    ],
  },
  compliance_fee: {
    cat: 'compliance_sub_service',
    aliases: ['compliance fee'],
  },
};

const FORMATION_LABEL_MATCHERS = [
  {
    test: (l) => l.includes('express') && l.includes('formation'),
    key: 'express_formation',
  },
  {
    test: (l) => l.includes('readymade') && l.includes('formation'),
    key: 'readymade_formation',
  },
  {
    test: (l) => (l.includes('uk') || l.startsWith('uk ')) && l.includes('formation'),
    key: 'uk_formation',
  },
  {
    test: (l) => l.includes('branch') && l.includes('formation'),
    key: 'branch_formation',
  },
  {
    test: (l) => l.includes('lp') && l.includes('formation'),
    key: 'lp_formation',
  },
  {
    test: (l) => l.includes('business name'),
    key: 'business_name_registration',
  },
  {
    test: (l) => l.includes('company formation'),
    key: 'company_formation',
  },
];

function normDropdownLabel(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function resolveServiceTemplateName(labelsByKey, serviceKey) {
  const k = String(serviceKey || '')
    .trim()
    .toLowerCase();
  if (!k) return null;
  const fromMap = labelsByKey instanceof Map ? labelsByKey.get(k) : null;
  return fromMap != null && String(fromMap).trim() ? String(fromMap).trim() : null;
}

function resolveServiceTypeForCategory(categoryKey, serviceKey) {
  const cat = String(categoryKey || '').trim();
  if (cat === 'formation_sub_service') return 'one_off';
  if (cat === 'additional_one_off_sub_service') return 'one_off';
  if (cat === 'compliance_sub_service') return 'one_off';
  if (isFormationOrderServiceKey(serviceKey)) return 'one_off';
  if (isAdditionalOneOffAosServiceKey(serviceKey)) return 'one_off';
  return 'ongoing';
}

function matchServiceKeyFromCategoryAndLabel(categoryKey, label) {
  const want = normDropdownLabel(label);
  const cat = String(categoryKey || '').trim();
  if (!want) return null;

  if (cat === 'formation_sub_service') {
    for (const matcher of FORMATION_LABEL_MATCHERS) {
      if (matcher.test(want)) return matcher.key;
    }
    return null;
  }

  let bestKey = null;
  let bestScore = 0;
  for (const [serviceKey, conf] of Object.entries(SERVICE_KEY_TO_SUB_SERVICE)) {
    if (conf.cat !== cat) continue;
    for (const alias of conf.aliases) {
      const a = normDropdownLabel(alias);
      if (!a) continue;
      if (want === a) return serviceKey;
      if (want.includes(a) || a.includes(want)) {
        const score = a.length;
        if (score > bestScore) {
          bestScore = score;
          bestKey = serviceKey;
        }
      }
    }
  }

  if (bestKey) return bestKey;

  const aosFromLabel = mapPipedAdditionalServiceLabelToAosKey(label);
  if (aosFromLabel) return aosFromLabel;

  return null;
}

function canonicalizeServiceKey(serviceKey, categoryKey) {
  let key = String(serviceKey || '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  const aos = resolveAdditionalOneOffAosServiceKey(key);
  if (aos) return aos;
  if (categoryKey === 'additional_one_off_sub_service' && !key.endsWith('_aos')) {
    const fromMap = resolveAdditionalOneOffAosServiceKey(key.replace(/_aos$/, ''));
    if (fromMap) return fromMap;
  }
  return key;
}

function buildMinimalExtractedPayload(serviceKey, serviceType, label) {
  const key = String(serviceKey || '').trim().toLowerCase();
  if (serviceType === 'one_off' && isAdditionalOneOffAosServiceKey(key)) {
    return {
      service_type: key,
      additional_service_label: label,
      manual_crm_add: true,
    };
  }
  if (serviceType === 'ongoing') {
    return {
      service_type: key,
      manual_crm_add: true,
    };
  }
  return { manual_crm_add: true };
}

/**
 * Map CRM sub-service dropdown row → order form submission service line.
 * @param {{ id: string, label: string, categoryKey: string }} option
 * @param {Map<string, string>} templateLabelsByKey
 */
function resolveSubServiceOptionToOrderLine(option, templateLabelsByKey) {
  if (!option) return null;
  const label = String(option.label || '').trim();
  const categoryKey = String(option.categoryKey || '').trim();

  let serviceKey =
    resolveServiceKeyFromSubServiceId(option.id) ||
    matchServiceKeyFromCategoryAndLabel(categoryKey, label);
  serviceKey = canonicalizeServiceKey(serviceKey, categoryKey);
  if (!serviceKey) return null;

  const serviceType = resolveServiceTypeForCategory(categoryKey, serviceKey);
  const serviceName =
    getAdditionalOneOffAosDisplayName(serviceKey) ||
    resolveServiceTemplateName(templateLabelsByKey, serviceKey) ||
    label;

  return {
    serviceKey,
    serviceName,
    serviceType,
    extractedPayload: buildMinimalExtractedPayload(serviceKey, serviceType, label),
  };
}

/**
 * Drop sub-service dropdown rows whose resolved `service_key` is already on the order.
 * Unmapped options are kept (same as the global sub-services list).
 */
function filterSubServicesExcludingServiceKeys(subServices, excludedServiceKeys, templateLabelsByKey) {
  const excluded = new Set(
    (excludedServiceKeys || [])
      .map((key) =>
        String(key || '')
          .trim()
          .toLowerCase()
      )
      .filter(Boolean)
  );
  if (excluded.size === 0) {
    return Array.isArray(subServices) ? [...subServices] : [];
  }
  return (subServices || []).filter((option) => {
    const line = resolveSubServiceOptionToOrderLine(option, templateLabelsByKey);
    if (!line?.serviceKey) return true;
    return !excluded.has(String(line.serviceKey).trim().toLowerCase());
  });
}

module.exports = {
  SUB_CATEGORY_TO_ONGOING_SERVICE_ALIASES,
  SERVICE_KEY_TO_SUB_SERVICE,
  normDropdownLabel,
  resolveSubServiceOptionToOrderLine,
  filterSubServicesExcludingServiceKeys,
};
