const { resolveFormationTypeFromServiceKey } = require('./formation-type.constants');
const { parsePipedSelectionLine, vatInclusiveAmount } = require('./company-formation-v3-expand');

function normalizeServiceKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase();
}

function isAdditionalOneOffAosServiceKey(raw) {
  const key = normalizeServiceKey(raw);
  return key.endsWith('_aos');
}

/** Standalone `_aos` products that persist snapshot only (no `service_portfolios` row). */
const ADDITIONAL_ONE_OFF_AOS_KEYS_WITHOUT_PORTFOLIO = new Set([
  'rbo_filing_aos',
  'ipn_application_aos',
]);

function shouldCreatePortfolioForAdditionalOneOffAosServiceKey(raw) {
  const key = normalizeServiceKey(raw);
  return (
    isAdditionalOneOffAosServiceKey(key) && !ADDITIONAL_ONE_OFF_AOS_KEYS_WITHOUT_PORTFOLIO.has(key)
  );
}

/** True when `service_key` is a company/branch/UK/etc. formation workflow line. */
function isFormationOrderServiceKey(serviceKey) {
  return resolveFormationTypeFromServiceKey(serviceKey) != null;
}

function submissionServicesIncludeFormation(submissionServices) {
  if (!Array.isArray(submissionServices)) return false;
  return submissionServices.some((s) => s && isFormationOrderServiceKey(s.serviceKey));
}

/**
 * Formation bundled with AOS on the same order — defer portfolio until incorporation API runs.
 */
function orderIncludesFormationService(submissionServices, existingOrderServices) {
  if (submissionServicesIncludeFormation(submissionServices)) return true;
  if (!Array.isArray(existingOrderServices)) return false;
  return existingOrderServices.some(
    (s) => s && s.isActive !== false && isFormationOrderServiceKey(s.serviceKey)
  );
}

function shouldDeferAosPortfolioUntilIncorporation(serviceKey, ctx = {}) {
  if (!shouldCreatePortfolioForAdditionalOneOffAosServiceKey(serviceKey)) return false;
  return orderIncludesFormationService(ctx.submissionServices, ctx.existingOrderServices);
}

/** Standalone Section 137 Bond: portfolio on `job_completed_*`, not at order intake. */
function shouldDeferStandaloneSection137PortfolioOnIntake(serviceKey, ctx = {}) {
  if (normalizeServiceKey(serviceKey) !== 'section_137_bond_aos') return false;
  return !orderIncludesFormationService(ctx.submissionServices, ctx.existingOrderServices);
}

/** Skip portfolio row on order-form intake. */
function shouldDeferAosPortfolioOnIntake(serviceKey, ctx = {}) {
  return (
    shouldDeferAosPortfolioUntilIncorporation(serviceKey, ctx) ||
    shouldDeferStandaloneSection137PortfolioOnIntake(serviceKey, ctx)
  );
}

function sanitizeOrderFormCompanyName(raw) {
  const v = String(raw || '').trim();
  if (!v || v.toLowerCase() === 'none') return null;
  return v;
}

function pickStrValue(raw) {
  const v = String(raw ?? '').trim();
  if (!v || v.toLowerCase() === 'none') return null;
  return v;
}

/** Free-text answers where Gravity sends placeholders (`Na`, `N/A`, etc.). */
function pickOptionalFormText(raw) {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  const lower = v.toLowerCase();
  if (['none', 'na', 'n/a', 'n.a.', '-', 'nil', 'not available'].includes(lower)) return null;
  return v;
}

function pickFurtherInformationText(raw) {
  const v = pickOptionalFormText(raw);
  if (!v) return null;
  if (v.toLowerCase() === 'no') return null;
  return v;
}

/**
 * Gravity product subtotal block — preserved for UI as the final line price.
 * Example: `{ name: "Product Name", price: "430,50 €", quantity: "1" }`.
 */
function normalizeProductSubtotalBlock(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    const price = String(raw).trim();
    if (!price) return null;
    return { name: 'Product Name', price, quantity: '1' };
  }
  if (typeof raw !== 'object') return null;
  const name = String(raw.name ?? '').trim() || 'Product Name';
  const price = raw.price != null ? String(raw.price).trim() : '';
  const quantity = raw.quantity != null ? String(raw.quantity).trim() : '1';
  if (!price) return null;
  return {
    name,
    price,
    quantity: quantity || '1',
  };
}

/** Single piped price for `collectPipedPrices` — derived only from `subtotal.price`. */
function parseProductSubtotalToPipedPrice(subtotal) {
  const block = normalizeProductSubtotalBlock(subtotal);
  if (!block?.price) return null;
  const stripped = block.price.replace(/€/g, '').replace(/EUR/gi, '').replace(/\s+/g, '').trim();
  const m = stripped.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(String(m[1]).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return `Subtotal|${Number(n.toFixed(2))}`;
}

function normalizeFinancialStatementsBlock(fs) {
  if (!fs || typeof fs !== 'object') return {};
  return {
    company_size: pickStrValue(fs.company_size),
    changes_since_incorporation:
      pickStrValue(fs.changes_since_incorporation) ?? fs.changes_since_incorporation ?? null,
    changes_details: pickStrValue(fs.changes_details),
    financial_statements_option: pickStrValue(fs.financial_statements_option),
  };
}

/** Order-review hint: AR outstanding vs up to date / add-on filing selected. */
function deriveVoluntaryStrikeOffAnnualReturnFlags(annualReturn, annualReturnFilingAddonSelected) {
  const label = String(annualReturn?.label || '').trim();
  const labelLower = label.toLowerCase();
  const yesNo = normalizeYesNoAnswer(label);

  if (annualReturnFilingAddonSelected) {
    return {
      annual_return_status_normalized: true,
      annual_return_outstanding: true,
      annual_return_up_to_date: false,
    };
  }
  if (yesNo === true) {
    return {
      annual_return_status_normalized: true,
      annual_return_outstanding: false,
      annual_return_up_to_date: true,
    };
  }
  if (yesNo === false) {
    return {
      annual_return_status_normalized: false,
      annual_return_outstanding: true,
      annual_return_up_to_date: false,
    };
  }
  if (labelLower.includes('outstanding') || labelLower.includes('not filed')) {
    return {
      annual_return_status_normalized: null,
      annual_return_outstanding: true,
      annual_return_up_to_date: false,
    };
  }
  return {
    annual_return_status_normalized: yesNo,
    annual_return_outstanding: null,
    annual_return_up_to_date: null,
  };
}

/** `YYYY-MM-DD` from root or `company_details` (annual return AOS forms). */
function pickAosCompanyIncorporationDate(meta) {
  const safe = meta && typeof meta === 'object' ? meta : {};
  const company =
    safe.company_details && typeof safe.company_details === 'object' ? safe.company_details : {};
  for (const raw of [company.company_incorporation_date, safe.company_incorporation_date]) {
    if (raw == null || String(raw).trim() === '') continue;
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const d = new Date(`${s}T00:00:00.000Z`);
      if (Number.isFinite(d.getTime())) return s;
    }
    const d = new Date(s);
    if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}

/** CRO registration number from root or `company_details`. */
function pickAosCompanyRegistrationNumber(meta) {
  const safe = meta && typeof meta === 'object' ? meta : {};
  const company =
    safe.company_details && typeof safe.company_details === 'object' ? safe.company_details : {};
  const candidates = [
    company.company_registration_number,
    safe.company_registration_number,
    company.registration_number,
    safe.registration_number,
    company.company_number,
    safe.company_number,
  ];
  for (const raw of candidates) {
    const v = pickStrValue(raw);
    if (v) return v;
  }
  return null;
}

function derivePortfolioTypeFromAosServiceKey(raw) {
  const key = normalizeServiceKey(raw);
  if (!key) return null;
  return isAdditionalOneOffAosServiceKey(key) ? key.slice(0, -4) : key;
}

/**
 * UI display for portfolio `currentStage`: strip service/portfolio suffix from workflow keys
 * (e.g. `aml_sent_tax_registration` + `tax_registration_aos` → `aml_sent`).
 */
function formatPortfolioDisplayStage(stageKey, opts = {}) {
  const raw = String(stageKey ?? '').trim();
  if (!raw) return null;
  const sk = normalizeServiceKey(opts.serviceKey);
  const pt =
    String(opts.portfolioType || '')
      .trim()
      .toLowerCase() ||
    derivePortfolioTypeFromAosServiceKey(sk) ||
    '';
  const candidates = [];
  if (pt) candidates.push(pt);
  if (sk.endsWith('_aos')) {
    const base = sk.slice(0, -4);
    if (base && !candidates.includes(base)) candidates.push(base);
  }
  if (sk && !candidates.includes(sk)) candidates.push(sk);

  const lower = raw.toLowerCase();
  for (const suf of candidates) {
    if (!suf) continue;
    const tail = `_${suf}`;
    if (lower.endsWith(tail) && lower.length > tail.length) {
      return raw.slice(0, raw.length - tail.length);
    }
  }
  return raw;
}

/** CRM product names when `service_stage_templates.name` is not seeded for `_aos` keys. */
const ADDITIONAL_ONE_OFF_AOS_DISPLAY_NAMES = {
  voluntary_strike_off_aos: 'Voluntary Strike Off',
  first_annual_return_filing_aos: 'First Annual Return Filing',
  full_annual_return_filing_aos: 'Full Annual Return Filing',
  rbo_filing_aos: 'RBO Filing',
  section_137_bond_aos: 'Section 137 Bond',
  ipn_application_aos: 'IPN Application',
  bank_account_setup_aos: 'Bank Account Setup',
  tax_registration_aos: 'Tax Registration',
};

function getAdditionalOneOffAosDisplayName(serviceKey) {
  const key = normalizeServiceKey(serviceKey);
  if (!key) return null;
  const name = ADDITIONAL_ONE_OFF_AOS_DISPLAY_NAMES[key];
  return name != null && String(name).trim() ? String(name).trim() : null;
}

/** Legacy formation add-on keys → current `order_services.service_key`. */
const LEGACY_FORMATION_ADDON_TO_AOS_KEY = {
  tax_registration: 'tax_registration_aos',
  bank_account_setup: 'bank_account_setup_aos',
  rbo_filing: 'rbo_filing_aos',
  first_annual_return: 'first_annual_return_filing_aos',
  full_annual_return: 'full_annual_return_filing_aos',
  director_bond: 'section_137_bond_aos',
  voluntary_strike_off: 'voluntary_strike_off_aos',
  ipn_application: 'ipn_application_aos',
  vif_filing: 'ipn_application_aos',
};

function resolveAdditionalOneOffAosServiceKey(raw) {
  const key = normalizeServiceKey(raw);
  if (!key) return null;
  if (isAdditionalOneOffAosServiceKey(key)) return key;
  return LEGACY_FORMATION_ADDON_TO_AOS_KEY[key] || null;
}

/**
 * Map Gravity piped label (before `|`) from `additional_services` arrays to `_aos` service_key.
 */
function mapPipedAdditionalServiceLabelToAosKey(lineRaw) {
  const label = String(lineRaw || '')
    .split('|')[0]
    .trim()
    .toLowerCase();
  if (!label) return null;
  if (label.includes('6 month') || label.includes('6-month') || label.includes('six month')) {
    return 'first_annual_return_filing_aos';
  }
  if (label.includes('full annual return')) return 'full_annual_return_filing_aos';
  if (label.includes('first annual return')) return 'first_annual_return_filing_aos';
  if (label.includes('voluntary strike')) return 'voluntary_strike_off_aos';
  if (label.includes('section 137') || label.includes('137 bond')) return 'section_137_bond_aos';
  if (label.includes('director bond') || label.includes('eea bond')) return 'section_137_bond_aos';
  if (label.includes('ipn')) return 'ipn_application_aos';
  if (label.includes('tax registration')) return 'tax_registration_aos';
  if (label.includes('bank account')) return 'bank_account_setup_aos';
  if (label.includes('rbo')) return 'rbo_filing_aos';
  return resolveAdditionalOneOffAosServiceKey(label.replace(/\s+/g, '_'));
}

/**
 * Merge formation order-form context into each add-on line payload (directors, company, email).
 */
function buildFormationBundledAosPayload(metaJson, linePayload = {}) {
  const base = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const cod =
    base.company_details && typeof base.company_details === 'object' ? base.company_details : {};
  const incDate = pickAosCompanyIncorporationDate(base);
  const regNo = pickAosCompanyRegistrationNumber(base);
  return {
    ...base,
    ...linePayload,
    directors: base.directors,
    beneficial_owners: base.beneficial_owners,
    company_name: base.company_name,
    email: base.email,
    company_incorporation_date: incDate,
    company_registration_number: regNo,
    company_details: {
      ...cod,
      company_name: cod.company_name || base.company_name,
      email: cod.email || base.email,
      company_incorporation_date: incDate || cod.company_incorporation_date || null,
      company_registration_number: regNo || cod.company_registration_number || null,
    },
  };
}

const FINANCIAL_STATEMENTS_PATHWAY_KEYS = new Set([
  'accounts_ready',
  'dormant_accounts',
  'dormant_audited_accounts',
  'refer_local_accountant',
  'other',
]);

function parseFinancialStatementsPathway(raw) {
  const v = String(raw || '')
    .trim()
    .toLowerCase();
  if (!v) return null;
  if (FINANCIAL_STATEMENTS_PATHWAY_KEYS.has(v)) return v;
  if (v.includes('accounts already prepared') || v.includes('ready for submission')) {
    return 'accounts_ready';
  }
  if (v.includes('buy dormant audited')) return 'dormant_audited_accounts';
  if (v.includes('buy dormant financial')) return 'dormant_accounts';
  if (v.includes('refer me to a local accountant')) return 'refer_local_accountant';
  return 'other';
}

/** Prefer stored pathway key; else derive from order-form option label. */
function resolveFinancialStatementsPathwayKey(storedPathway, storedOption) {
  const fromPathway = parseFinancialStatementsPathway(storedPathway);
  if (fromPathway && fromPathway !== 'other') return fromPathway;
  const fromOption = parseFinancialStatementsPathway(storedOption);
  return fromOption || fromPathway || null;
}

function normalizeYesNoAnswer(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (['yes', 'y', 'true', '1'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
}

function normalizeConsentConfirmed(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'confirmed'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
}

function parseEuroAmountFromLabel(label) {
  const m = String(label || '').match(/€\s*([\d.,]+)/i);
  if (!m) return null;
  const n = Number(String(m[1]).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
}

function parseAosPipedField(raw) {
  const parsed = parsePipedSelectionLine(raw);
  if (!parsed) return { label: null, amountIncVat: null, piped: null };
  const amountIncVat = parsed.amountIncVat ?? parseEuroAmountFromLabel(parsed.label);
  return {
    label: parsed.label || null,
    amountIncVat,
    piped: parsed.piped || null,
  };
}

function pickAnnualReturnStatusRaw(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const cod =
    base.company_details && typeof base.company_details === 'object' ? base.company_details : {};
  return base.annual_return_status ?? cod.annual_return_status ?? null;
}

/**
 * VSO order-form annual return add-on line (standalone submit, not formation bundle).
 * - `Yes|0` → no extra service
 * - Full annual return proceed option → `full_annual_return_filing_aos`
 * - 6 month return proceed option → `first_annual_return_filing_aos`
 */
function resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey(meta) {
  const annualReturn = parseAosPipedField(pickAnnualReturnStatusRaw(meta));
  const label = String(annualReturn.label || '')
    .trim()
    .toLowerCase();
  if (!label) return null;

  const yesNo = normalizeYesNoAnswer(annualReturn.label);
  if (yesNo === true || yesNo === false || label === 'yes' || label === 'no') {
    return null;
  }

  if (
    label.includes('6 month') ||
    label.includes('6-month') ||
    label.includes('six month') ||
    (label.includes('proceed') && label.includes('6 month'))
  ) {
    return 'first_annual_return_filing_aos';
  }

  if (
    label.includes('full annual return') ||
    (label.includes('proceed') && label.includes('annual return'))
  ) {
    return 'full_annual_return_filing_aos';
  }

  if (label.includes('proceed') && label.includes('return filing')) {
    return 'first_annual_return_filing_aos';
  }

  return null;
}

function resolveAnnualReturnFilingAddonType(serviceKey) {
  const key = normalizeServiceKey(serviceKey);
  if (key === 'full_annual_return_filing_aos') return 'full';
  if (key === 'first_annual_return_filing_aos') return 'first';
  return null;
}

const VOLUNTARY_STRIKE_OFF_ANNUAL_RETURN_ADDON_KEYS = new Set([
  'first_annual_return_filing_aos',
  'full_annual_return_filing_aos',
]);

function isVoluntaryStrikeOffBundledAnnualReturnAddonServiceKey(serviceKey) {
  return VOLUNTARY_STRIKE_OFF_ANNUAL_RETURN_ADDON_KEYS.has(normalizeServiceKey(serviceKey));
}

/** Gravity product subtotal (inc VAT) from normalized or raw VSO payload. */
function parseSubtotalAmountIncVat(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.subtotal_piped != null) {
    const fromPiped = parseAosPipedField(payload.subtotal_piped);
    if (fromPiped.amountIncVat != null) return fromPiped.amountIncVat;
  }
  const subtotalPiped = parseProductSubtotalToPipedPrice(payload.subtotal);
  if (subtotalPiped) {
    const fromSubtotal = parseAosPipedField(subtotalPiped);
    if (fromSubtotal.amountIncVat != null) return fromSubtotal.amountIncVat;
  }
  return null;
}

/** Annual return add-on line price (inc VAT) when bundled from a VSO order. */
function parseAnnualReturnAddonAmountIncVat(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.annual_return_status_price != null) {
    const n = Number(payload.annual_return_status_price);
    if (Number.isFinite(n) && n > 0) return Number(n.toFixed(2));
  }
  const annualReturn = parseAosPipedField(pickAnnualReturnStatusRaw(payload));
  return annualReturn.amountIncVat;
}

function resolveVoluntaryStrikeOffBundledAnnualReturnServiceCost(payload) {
  return parseAnnualReturnAddonAmountIncVat(payload);
}

/**
 * VSO primary line: order subtotal minus any annual-return add-on lines on the same order.
 * Example: subtotal 430.5, 6-month AR 135.3 → VSO line 295.2.
 */
function resolveVoluntaryStrikeOffPrimaryServiceCost(payload, submissionServices) {
  const subtotal = parseSubtotalAmountIncVat(payload);
  if (subtotal == null) return null;

  let addonTotal = 0;
  for (const svc of submissionServices || []) {
    if (!isVoluntaryStrikeOffBundledAnnualReturnAddonServiceKey(svc?.serviceKey)) continue;
    const linePayload =
      svc?.extractedPayload && typeof svc.extractedPayload === 'object' ? svc.extractedPayload : {};
    if (!linePayload.bundled_from_voluntary_strike_off_aos) continue;
    const addonCost = parseAnnualReturnAddonAmountIncVat(linePayload);
    if (addonCost != null) addonTotal += addonCost;
  }

  const primary = Number((subtotal - addonTotal).toFixed(2));
  return primary >= 0 ? primary : null;
}

function pickVoluntaryStrikeOffTradingBlock(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const vso =
    base.voluntary_strike_off && typeof base.voluntary_strike_off === 'object'
      ? base.voluntary_strike_off
      : {};
  const trading =
    base.trading_tax_status && typeof base.trading_tax_status === 'object'
      ? base.trading_tax_status
      : vso.trading_tax_status && typeof vso.trading_tax_status === 'object'
        ? vso.trading_tax_status
        : {};
  return trading;
}

/** VSO spreadsheet TRADED / NEVER TRADED → never_traded | ceased_trading | traded. */
function deriveVoluntaryStrikeOffTradingStatus(meta) {
  const trading = pickVoluntaryStrikeOffTradingBlock(meta);
  const hasEverTraded =
    trading.has_ever_traded_normalized ?? normalizeYesNoAnswer(trading.has_ever_traded);
  if (hasEverTraded === false) return 'never_traded';
  if (hasEverTraded === true) {
    const cessation = pickStrValue(trading.cessation_of_trading_date);
    return cessation ? 'ceased_trading' : 'traded';
  }
  return null;
}

function parseOptionalDateOnly(raw) {
  const s = pickStrValue(raw);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function deriveHasRegisteredBusinessNames(meta, businessNamesOption, registeredBusinessNames) {
  if (registeredBusinessNames) return true;
  const label = String(businessNamesOption || '')
    .trim()
    .toLowerCase();
  if (!label) return null;
  if (label === 'yes' || label.startsWith('yes') || label.includes('business name')) return true;
  if (label === 'no' || label.startsWith('no')) return false;
  return null;
}

function pickVoluntaryStrikeOffPaAbFlags(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const vso =
    base.voluntary_strike_off && typeof base.voluntary_strike_off === 'object'
      ? base.voluntary_strike_off
      : {};
  const paAml = base.pa_aml && typeof base.pa_aml === 'object' ? base.pa_aml : {};
  const isPaClient =
    base.is_pa_client === true ||
    vso.is_pa_client === true ||
    normalizeYesNoAnswer(paAml.is_regulated_for_aml ?? paAml.is_pa_aml_regulated) === true ||
    String(paAml.client_type || vso.client_type || base.client_type || '')
      .toLowerCase()
      .includes('pa');
  const isAbClient =
    base.is_ab_client === true ||
    vso.is_ab_client === true ||
    normalizeYesNoAnswer(paAml.is_ab_client) === true ||
    String(paAml.client_type || vso.client_type || base.client_type || '')
      .toLowerCase()
      .includes('ab');
  return { isPaClient: isPaClient || null, isAbClient: isAbClient || null };
}

/**
 * Order-form columns for `additional_one_off_service_snapshots` (VSO intake).
 * Populated on submit from normalized voluntary_strike_off_aos meta.
 */
function pickVoluntaryStrikeOffSnapshotColumns(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const cod =
    base.company_details && typeof base.company_details === 'object' ? base.company_details : {};
  const vso =
    base.voluntary_strike_off && typeof base.voluntary_strike_off === 'object'
      ? base.voluntary_strike_off
      : {};
  const eligibility =
    base.eligibility && typeof base.eligibility === 'object'
      ? base.eligibility
      : vso.eligibility && typeof vso.eligibility === 'object'
        ? vso.eligibility
        : {};
  const trading = pickVoluntaryStrikeOffTradingBlock(base);
  const businessNames = parseAosPipedField(
    cod.business_names_option || base.business_names_option || vso.business_names_option
  );
  const annualReturn = parseAosPipedField(
    base.annual_return_status || cod.annual_return_status || vso.annual_return_status
  );
  const annualReturnAddonServiceKey = resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey(base);
  const annualReturnFilingAddonType = resolveAnnualReturnFilingAddonType(
    annualReturnAddonServiceKey
  );
  const registeredBusinessNames =
    pickOptionalFormText(cod.registered_business_names) ||
    pickOptionalFormText(base.registered_business_names) ||
    pickOptionalFormText(vso.registered_business_names);
  const consentRaw =
    base.consent && typeof base.consent === 'object'
      ? base.consent
      : vso.consent && typeof vso.consent === 'object'
        ? vso.consent
        : { confirmed: base.consent ?? vso.consent };
  const beneficialOwners = Array.isArray(base.beneficial_owners)
    ? base.beneficial_owners
    : Array.isArray(vso.beneficial_owners)
      ? vso.beneficial_owners
      : [];
  const numBeneficialOwnersRaw =
    base.num_beneficial_owners ?? vso.num_beneficial_owners ?? beneficialOwners.length;
  const numBeneficialOwners = Number.isFinite(Number(numBeneficialOwnersRaw))
    ? Number(numBeneficialOwnersRaw)
    : beneficialOwners.length || null;
  const { isPaClient, isAbClient } = pickVoluntaryStrikeOffPaAbFlags(base);
  const annualReturnPrice =
    base.annual_return_status_price != null
      ? Number(base.annual_return_status_price)
      : vso.annual_return_status_price != null
        ? Number(vso.annual_return_status_price)
        : annualReturn.amountIncVat;

  return {
    tradingStatus: deriveVoluntaryStrikeOffTradingStatus(base),
    registeredBusinessNames,
    hasRegisteredBusinessNames: deriveHasRegisteredBusinessNames(
      base,
      businessNames.label,
      registeredBusinessNames
    ),
    businessNamesOption: businessNames.label,
    annualReturnStatus: annualReturn.label,
    annualReturnStatusPrice:
      Number.isFinite(annualReturnPrice) && annualReturnPrice > 0
        ? Number(annualReturnPrice.toFixed(2))
        : null,
    annualReturnFilingAddonType,
    annualReturnFilingAddonSelected: annualReturnAddonServiceKey != null,
    isPaClient,
    isAbClient,
    eligibilityAssetsAbove150:
      eligibility.assets_or_liabilities_above_150_normalized ??
      normalizeYesNoAnswer(eligibility.assets_or_liabilities_above_150),
    consentConfirmed: normalizeConsentConfirmed(consentRaw?.confirmed ?? base.consent),
    furtherInformation: pickFurtherInformationText(
      base.further_information ?? vso.further_information
    ),
    taxNumber: pickStrValue(trading.tax_number) || null,
    cessationOfTradingDate: parseOptionalDateOnly(trading.cessation_of_trading_date),
    numBeneficialOwners,
    beneficialOwnersJson: beneficialOwners,
  };
}

/** VSO spreadsheet COSEC OR ABB CLIENT column — set on order-review complete, not from order form. */
function deriveVoluntaryStrikeOffCosecOrAbbClientLabel(isPaClient, isAbClient) {
  if (isPaClient === true && isAbClient === true) return 'ABB & COSEC';
  if (isAbClient === true) return 'ABB';
  if (isPaClient === true) return 'PA';
  return null;
}

/**
 * Initial `service_portfolios` columns + `portfolio_metadata.vso_intake` from VSO order form.
 * Workflow milestone dates (LONO, newspaper, H15, etc.) are set later via stage actions / APIs.
 */
function pickVoluntaryStrikeOffPortfolioSeedColumns(meta) {
  const snapshotCols = pickVoluntaryStrikeOffSnapshotColumns(meta);
  const base = meta && typeof meta === 'object' ? meta : {};
  const vso =
    base.voluntary_strike_off && typeof base.voluntary_strike_off === 'object'
      ? base.voluntary_strike_off
      : {};
  const cod =
    base.company_details && typeof base.company_details === 'object' ? base.company_details : {};
  const trading = pickVoluntaryStrikeOffTradingBlock(base);
  const annualReturn = parseAosPipedField(
    base.annual_return_status || cod.annual_return_status || vso.annual_return_status
  );
  const annualReturnFlags = deriveVoluntaryStrikeOffAnnualReturnFlags(
    annualReturn,
    snapshotCols.annualReturnFilingAddonSelected === true
  );
  const directors = Array.isArray(base.directors)
    ? base.directors
    : Array.isArray(vso.directors)
      ? vso.directors
      : [];

  const portfolioMetadata = {
    vso_intake: {
      trading_status: snapshotCols.tradingStatus,
      has_registered_business_names: snapshotCols.hasRegisteredBusinessNames,
      registered_business_names: snapshotCols.registeredBusinessNames,
      business_names_option: snapshotCols.businessNamesOption,
      annual_return_status: snapshotCols.annualReturnStatus,
      annual_return_status_price: snapshotCols.annualReturnStatusPrice,
      annual_return_filing_addon_type: snapshotCols.annualReturnFilingAddonType,
      annual_return_filing_addon_selected: snapshotCols.annualReturnFilingAddonSelected,
      annual_return_outstanding: annualReturnFlags.annual_return_outstanding,
      annual_return_up_to_date: annualReturnFlags.annual_return_up_to_date,
      eligibility_assets_above_150: snapshotCols.eligibilityAssetsAbove150,
      consent_confirmed: snapshotCols.consentConfirmed,
      further_information: snapshotCols.furtherInformation,
      tax_number: snapshotCols.taxNumber,
      cessation_of_trading_date: snapshotCols.cessationOfTradingDate,
      has_ever_traded_normalized: normalizeYesNoAnswer(trading.has_ever_traded),
      bank_account_closed_normalized: normalizeYesNoAnswer(trading.bank_account_closed),
      confirms_no_taxable_income_normalized: normalizeYesNoAnswer(
        trading.confirms_no_taxable_income
      ),
      tax_returns_filed_and_deregistered_normalized: normalizeYesNoAnswer(
        trading.tax_returns_filed_and_deregistered
      ),
      num_beneficial_owners: snapshotCols.numBeneficialOwners,
      beneficial_owners: snapshotCols.beneficialOwnersJson,
      company_incorporation_date: pickAosCompanyIncorporationDate(base),
      company_size:
        pickStrValue(base.company_size) ||
        pickStrValue(cod.company_size) ||
        pickStrValue(vso.company_size),
      changes_since_incorporation:
        base.changes_since_incorporation ??
        cod.changes_since_incorporation ??
        vso.changes_since_incorporation ??
        null,
      changes_details:
        pickOptionalFormText(base.changes_details) ||
        pickOptionalFormText(cod.changes_details) ||
        pickOptionalFormText(vso.changes_details),
      financial_statements_option:
        pickStrValue(base.financial_statements_option) ||
        pickStrValue(cod.financial_statements_option) ||
        pickStrValue(vso.financial_statements_option),
      contact_email: pickStrValue(base.email) || pickStrValue(cod.email) || pickStrValue(vso.email),
      num_directors:
        base.num_directors != null && String(base.num_directors).trim() !== ''
          ? Number(base.num_directors)
          : directors.length || null,
      directors,
    },
    vso_intake_synced_at: new Date().toISOString(),
  };

  return {
    tradingStatus: snapshotCols.tradingStatus,
    hasRegisteredBusinessNames: snapshotCols.hasRegisteredBusinessNames,
    applicationStatus: null,
    annualReturnOutstanding: annualReturnFlags.annual_return_outstanding ?? null,
    notes: snapshotCols.furtherInformation ?? null,
    portfolioMetadata,
  };
}

function pickTaxRegistrationVatLine(meta) {
  const raw = meta?.vat_registration;
  if (raw == null) return null;
  if (String(raw).trim() === '') return '';
  if (Array.isArray(raw))
    return raw.find((line) => line != null && String(line).trim() !== '') ?? null;
  return raw;
}

function parseTaxRegistrationVatLine(raw) {
  if (raw === '') return { label: null, amountIncVat: null, selected: false };
  if (raw == null) return { label: null, amountIncVat: null, selected: null };

  const parsed = parsePipedSelectionLine(raw);
  if (!parsed) return { label: null, amountIncVat: null, selected: null };

  let amountIncVat = parsed.amountIncVat;
  if (amountIncVat == null && /\+\s*vat/i.test(parsed.label)) {
    const m = String(parsed.label).match(/€\s*([\d.,]+)\s*\+\s*vat/i);
    if (m) amountIncVat = vatInclusiveAmount(Number(String(m[1]).replace(',', '.')));
  }
  if (amountIncVat == null) amountIncVat = parseEuroAmountFromLabel(parsed.label);
  if (amountIncVat != null && Number.isFinite(amountIncVat)) {
    amountIncVat = Number(amountIncVat.toFixed(2));
  } else {
    amountIncVat = null;
  }

  const label = parsed.label || null;
  let selected = null;
  if (label || amountIncVat != null) {
    const yesNo = normalizeYesNoAnswer(label);
    if (yesNo != null) selected = yesNo;
    else if (label && /yes/i.test(label)) selected = true;
    else if (label && /no/i.test(label)) selected = false;
    else if (amountIncVat > 0) selected = true;
  }

  return { label, amountIncVat, selected };
}

function pickTaxRegistrationSnapshotColumns(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const residency =
    base.director_residency && typeof base.director_residency === 'object'
      ? base.director_residency
      : {};
  const vatRaw = pickTaxRegistrationVatLine(base);
  const vat = parseTaxRegistrationVatLine(vatRaw);

  return {
    directorResidencyName:
      pickStrValue(residency.directors_name) ||
      pickStrValue(residency.director_name) ||
      pickStrValue(residency.name),
    isIrishResident: normalizeYesNoAnswer(residency.is_irish_resident),
    hasIrishBasedDirectorOrEmployee: normalizeYesNoAnswer(
      residency.has_irish_based_director_or_employee
    ),
    vatRegistrationSelected: vat.selected,
    vatRegistrationOption: vat.label,
    vatRegistrationPrice: vat.amountIncVat,
    specialInstructions: pickOptionalFormText(base.special_instructions),
  };
}

function pickTaxRegistrationPortfolioSeedColumns(meta) {
  const c = pickTaxRegistrationSnapshotColumns(meta);
  return {
    notes: c.specialInstructions ?? null,
    portfolioMetadata: {
      tax_registration_intake: {
        director_residency_name: c.directorResidencyName,
        is_irish_resident: c.isIrishResident,
        has_irish_based_director_or_employee: c.hasIrishBasedDirectorOrEmployee,
        vat_registration_selected: c.vatRegistrationSelected,
        vat_registration_option: c.vatRegistrationOption,
        vat_registration_price: c.vatRegistrationPrice,
        special_instructions: c.specialInstructions,
      },
      tax_registration_intake_synced_at: new Date().toISOString(),
    },
  };
}

/** Tax-specific fields on top of `normalizeAdditionalOneOffAosStandaloneOrderForm` output. */
function normalizeTaxRegistrationAosOrderFormMeta(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const residency =
    base.director_residency && typeof base.director_residency === 'object'
      ? base.director_residency
      : {};
  const vat = parseTaxRegistrationVatLine(pickTaxRegistrationVatLine(base));
  const directorName =
    pickStrValue(residency.directors_name) ||
    pickStrValue(residency.director_name) ||
    pickStrValue(residency.name);
  const subtotal = normalizeProductSubtotalBlock(base.subtotal);
  const subtotalPiped = parseProductSubtotalToPipedPrice(subtotal);

  return {
    ...base,
    service_type: 'tax_registration_aos',
    director_residency: {
      ...residency,
      directors_name: directorName,
      is_irish_resident_normalized: normalizeYesNoAnswer(residency.is_irish_resident),
      has_irish_based_director_or_employee_normalized: normalizeYesNoAnswer(
        residency.has_irish_based_director_or_employee
      ),
    },
    vat_registration_label: vat.label,
    vat_registration_price: vat.amountIncVat,
    vat_registration_selected: vat.selected,
    special_instructions: pickOptionalFormText(base.special_instructions),
    ...(subtotal ? { subtotal } : {}),
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  };
}

function resolveTaxRegistrationAosServiceCost(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const subtotal = parseSubtotalAmountIncVat(payload);
  if (subtotal != null) return subtotal;

  const seen = new Set();
  const lines = [];
  const add = (raw) => {
    if (raw == null) return;
    if (Array.isArray(raw)) return raw.forEach(add);
    const s = String(raw).trim();
    if (s.includes('|') && !seen.has(s)) {
      seen.add(s);
      lines.push(s);
    }
  };

  const tax = payload.tax_registration;
  if (Array.isArray(tax) || (typeof tax === 'string' && tax.includes('|'))) add(tax);
  add(payload.vat_registration);

  let total = 0;
  for (const line of lines) {
    const { amountIncVat } = parseTaxRegistrationVatLine(line);
    if (amountIncVat > 0) total += amountIncVat;
  }
  return total > 0 ? Number(total.toFixed(2)) : null;
}

function normalizeIpnApplicationIndividualRow(row, index) {
  if (!row || typeof row !== 'object') return row;
  const ra =
    row.residential_address && typeof row.residential_address === 'object'
      ? row.residential_address
      : {};
  const firstName = pickStrValue(row.first_name);
  const lastName = pickStrValue(row.last_name);
  const fullName =
    pickStrValue(row.full_name) || [firstName, lastName].filter(Boolean).join(' ').trim() || null;
  return {
    ...row,
    index: row.index != null ? Number(row.index) : index + 1,
    first_name: firstName,
    last_name: lastName,
    full_name: fullName,
    date_of_birth: pickStrValue(row.date_of_birth),
    nationality: pickStrValue(row.nationality),
    residential_address: {
      street: pickStrValue(ra.street),
      line2: pickStrValue(ra.line2),
      city: pickStrValue(ra.city),
      state: pickStrValue(ra.state),
      zip: pickStrValue(ra.zip),
      country: pickStrValue(ra.country),
    },
  };
}

function pickIpnApplicationContactName(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const individuals = Array.isArray(base.individuals) ? base.individuals : [];
  for (const row of individuals) {
    if (!row || typeof row !== 'object') continue;
    const full =
      pickStrValue(row.full_name) ||
      [pickStrValue(row.first_name), pickStrValue(row.last_name)].filter(Boolean).join(' ').trim();
    if (full) return full;
  }
  return null;
}

function pickIpnApplicationContactFirstLast(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const individuals = Array.isArray(base.individuals) ? base.individuals : [];
  for (const row of individuals) {
    if (!row || typeof row !== 'object') continue;
    let first = pickStrValue(row.first_name);
    let last = pickStrValue(row.last_name);
    if (!first && !last) {
      const full = pickStrValue(row.full_name) || pickStrValue(row.name);
      if (!full) continue;
      const parts = full.split(/\s+/).filter(Boolean);
      first = parts[0] || '';
      last = parts.slice(1).join(' ') || '';
    }
    if (first || last) return { first, last };
  }
  return { first: '', last: '' };
}

function pickIpnApplicationSnapshotColumns(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const individuals = Array.isArray(base.individuals) ? base.individuals : [];
  const ipnCount = Number.isFinite(Number(base.ipn_count))
    ? Number(base.ipn_count)
    : individuals.length || null;

  return {
    contactEmail: pickStrValue(base.email),
    ipnCount,
    individualsJson: individuals,
    subtotalIncVat: base.subtotal_inc_vat ?? parseSubtotalAmountIncVat(base),
    specialInstructions: pickOptionalFormText(base.special_instructions),
  };
}

/** IPN-specific fields on top of `normalizeAdditionalOneOffAosStandaloneOrderForm` output. */
function normalizeIpnApplicationAosOrderFormMeta(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const individuals = Array.isArray(base.individuals)
    ? base.individuals.map((row, i) => normalizeIpnApplicationIndividualRow(row, i))
    : [];
  const ipnCount = Number.isFinite(Number(base.ipn_count))
    ? Number(base.ipn_count)
    : individuals.length || null;
  const subtotal = normalizeProductSubtotalBlock(base.subtotal);
  const subtotalPiped = parseProductSubtotalToPipedPrice(base.subtotal);
  const subtotalIncVat = parseSubtotalAmountIncVat({
    ...base,
    ...(subtotal ? { subtotal } : {}),
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
  const contactName = pickIpnApplicationContactName({ ...base, individuals });
  const { first, last } = pickIpnApplicationContactFirstLast({ ...base, individuals });

  return {
    ...base,
    service_type: 'ipn_application_aos',
    email: pickStrValue(base.email),
    ipn_count: ipnCount,
    individuals,
    contact_name: contactName,
    ...(first ? { first_name: first } : {}),
    ...(last ? { last_name: last } : {}),
    subtotal_inc_vat: subtotalIncVat,
    special_instructions: pickOptionalFormText(base.special_instructions),
    ...(subtotal ? { subtotal } : {}),
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  };
}

function pickSection137BondDirectorName(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const directors = Array.isArray(base.directors) ? base.directors : [];
  const first = directors[0] && typeof directors[0] === 'object' ? directors[0] : {};
  return (
    pickStrValue(base.director_name) ||
    pickStrValue(first.full_name) ||
    pickStrValue(first.name) ||
    [pickStrValue(first.first_name), pickStrValue(first.last_name)].filter(Boolean).join(' ').trim() ||
    null
  );
}

function pickSection137BondSnapshotColumns(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  return {
    bondDirectorName: pickSection137BondDirectorName(base),
    specialInstructions: pickOptionalFormText(base.special_instructions),
  };
}

function pickSection137BondPortfolioSeedColumns(meta) {
  const c = pickSection137BondSnapshotColumns(meta);
  return {
    notes: c.specialInstructions ?? null,
    portfolioMetadata: {
      section_137_bond_intake: {
        director_name: c.bondDirectorName,
        special_instructions: c.specialInstructions,
      },
      section_137_bond_intake_synced_at: new Date().toISOString(),
    },
  };
}

/** Section 137 Bond-specific fields on top of `normalizeAdditionalOneOffAosStandaloneOrderForm` output. */
function normalizeSection137BondAosOrderFormMeta(meta) {
  const base = meta && typeof meta === 'object' ? meta : {};
  const directorName = pickSection137BondDirectorName(base);

  return {
    ...base,
    service_type: 'section_137_bond_aos',
    director_name: directorName,
    special_instructions: pickOptionalFormText(base.special_instructions),
    pa_aml: base.pa_aml && typeof base.pa_aml === 'object' ? base.pa_aml : {},
    aml_cft: base.aml_cft && typeof base.aml_cft === 'object' ? base.aml_cft : {},
    aml_pep: base.aml_pep && typeof base.aml_pep === 'object' ? base.aml_pep : {},
  };
}

function resolveIpnApplicationAosServiceCost(payload) {
  if (!payload || typeof payload !== 'object') return null;

  const fromSubtotal = parseSubtotalAmountIncVat(payload);
  if (fromSubtotal != null) return fromSubtotal;

  const stored = Number(payload.subtotal_inc_vat);
  if (Number.isFinite(stored) && stored > 0) return Number(stored.toFixed(2));

  const lines = payload.ipn_application;
  if (!Array.isArray(lines)) return null;

  let total = 0;
  const seen = new Set();
  for (const line of lines) {
    const s = String(line || '').trim();
    if (!s.includes('|') || seen.has(s)) continue;
    seen.add(s);
    const parsed = parsePipedSelectionLine(s);
    if (parsed?.amountIncVat > 0) total += parsed.amountIncVat;
  }
  return total > 0 ? Number(total.toFixed(2)) : null;
}

function normalizeVoluntaryStrikeOffDirectorRow(d) {
  if (!d || typeof d !== 'object') return d;
  const fullName = pickStrValue(d.full_name) || pickStrValue(d.name);
  const pps = pickStrValue(d.pps_number) || pickStrValue(d.ppsn) || pickStrValue(d.ppsn_number);
  return {
    ...d,
    index: d.index != null ? d.index : null,
    full_name: fullName,
    name: fullName || pickStrValue(d.name),
    ppsn: pps,
    pps_number: pps,
  };
}

/**
 * Map standalone `voluntary_strike_off_aos` Gravity payload → CRM snapshot shape for UI + portfolio.
 * Stage workflow fields (dates, portfolio status) are populated later from stage transitions.
 */
function normalizeVoluntaryStrikeOffAosOrderFormMeta(meta) {
  const base = meta && typeof meta === 'object' ? { ...meta } : {};
  const cod =
    base.company_details && typeof base.company_details === 'object'
      ? { ...base.company_details }
      : {};
  const eligibility =
    base.eligibility && typeof base.eligibility === 'object' ? { ...base.eligibility } : {};
  const trading =
    base.trading_tax_status && typeof base.trading_tax_status === 'object'
      ? { ...base.trading_tax_status }
      : {};
  const fsNested = normalizeFinancialStatementsBlock(base.financial_statements);
  const consentRaw =
    base.consent && typeof base.consent === 'object' ? base.consent : { confirmed: base.consent };
  const subtotal = normalizeProductSubtotalBlock(base.subtotal);
  const subtotalPiped = parseProductSubtotalToPipedPrice(subtotal);
  const beneficialOwners = Array.isArray(base.beneficial_owners) ? base.beneficial_owners : [];
  const numBeneficialOwners =
    base.num_beneficial_owners != null && String(base.num_beneficial_owners).trim() !== ''
      ? Number(base.num_beneficial_owners)
      : beneficialOwners.length;

  const regNo =
    pickAosCompanyRegistrationNumber(base) ||
    pickStrValue(cod.company_registration_number) ||
    pickStrValue(cod.company_number);
  const companyName = sanitizeOrderFormCompanyName(cod.company_name || base.company_name);
  const email = pickStrValue(cod.email) || pickStrValue(base.email);

  const businessNames = parseAosPipedField(cod.business_names_option || base.business_names_option);
  const annualReturn = parseAosPipedField(base.annual_return_status || cod.annual_return_status);

  const assetsAbove150 = normalizeYesNoAnswer(eligibility.assets_or_liabilities_above_150);
  const hasEverTraded = normalizeYesNoAnswer(trading.has_ever_traded);
  const bankAccountClosed = normalizeYesNoAnswer(trading.bank_account_closed);
  const confirmsNoTaxableIncome = normalizeYesNoAnswer(trading.confirms_no_taxable_income);
  const taxReturnsFiled = normalizeYesNoAnswer(trading.tax_returns_filed_and_deregistered);

  const annualReturnAddonServiceKey = resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey(base);
  const annualReturnFilingAddonSelected = annualReturnAddonServiceKey != null;
  const annualReturnFilingAddonType = resolveAnnualReturnFilingAddonType(
    annualReturnAddonServiceKey
  );
  const annualReturnFlags = deriveVoluntaryStrikeOffAnnualReturnFlags(
    annualReturn,
    annualReturnFilingAddonSelected
  );
  const registeredBusinessNames =
    pickOptionalFormText(cod.registered_business_names) ||
    pickOptionalFormText(base.registered_business_names);
  const furtherInformation = pickFurtherInformationText(base.further_information);

  const directors = Array.isArray(base.directors)
    ? base.directors.map(normalizeVoluntaryStrikeOffDirectorRow)
    : [];

  const fsOption =
    pickStrValue(fsNested.financial_statements_option) ||
    pickStrValue(cod.financial_statements_option) ||
    pickStrValue(base.financial_statements_option);
  const changesSince =
    fsNested.changes_since_incorporation ??
    cod.changes_since_incorporation ??
    base.changes_since_incorporation ??
    null;
  const changesDetails =
    pickStrValue(fsNested.changes_details) ||
    pickStrValue(cod.changes_details) ||
    pickStrValue(base.changes_details);
  const companySize =
    pickStrValue(fsNested.company_size) ||
    pickStrValue(cod.company_size) ||
    pickStrValue(base.company_size);
  const companyIncorporationDate = pickAosCompanyIncorporationDate(base);
  const consentNormalized = {
    ...(typeof base.consent === 'object' ? base.consent : {}),
    confirmed: consentRaw?.confirmed ?? base.consent,
    confirmed_normalized: normalizeConsentConfirmed(consentRaw?.confirmed ?? base.consent),
  };
  const companyDetailsNormalized = {
    email,
    company_name: companyName,
    company_number: regNo,
    company_registration_number: regNo,
    company_incorporation_date: companyIncorporationDate,
    registered_business_names: registeredBusinessNames,
    business_names_option: businessNames.label,
    business_names_option_label: businessNames.label,
    business_names_option_price: businessNames.amountIncVat,
    changes_since_incorporation: changesSince,
    changes_details: changesDetails,
    company_size: companySize,
    financial_statements_option: fsOption,
  };

  const paAml = base.pa_aml && typeof base.pa_aml === 'object' ? base.pa_aml : {};
  const isPaClient =
    normalizeYesNoAnswer(paAml.is_regulated_for_aml ?? paAml.is_pa_aml_regulated) === true ||
    String(paAml.client_type || '')
      .toLowerCase()
      .includes('pa');
  const isAbClient =
    normalizeYesNoAnswer(paAml.is_ab_client) === true ||
    String(paAml.client_type || '')
      .toLowerCase()
      .includes('ab');

  const tradingTaxStatus = {
    ...trading,
    tax_number: pickStrValue(trading.tax_number) || null,
    has_ever_traded: trading.has_ever_traded ?? null,
    has_ever_traded_normalized: hasEverTraded,
    bank_account_closed: trading.bank_account_closed ?? null,
    bank_account_closed_normalized: bankAccountClosed,
    cessation_of_trading_date: pickStrValue(trading.cessation_of_trading_date) || null,
    confirms_no_taxable_income: trading.confirms_no_taxable_income ?? null,
    confirms_no_taxable_income_normalized: confirmsNoTaxableIncome,
    tax_returns_filed_and_deregistered: trading.tax_returns_filed_and_deregistered ?? null,
    tax_returns_filed_and_deregistered_normalized: taxReturnsFiled,
  };

  const eligibilityNormalized = {
    ...eligibility,
    assets_or_liabilities_above_150: eligibility.assets_or_liabilities_above_150 ?? null,
    assets_or_liabilities_above_150_normalized: assetsAbove150,
  };

  const voluntaryStrikeOff = {
    company_name: companyName,
    company_number: regNo,
    company_registration_number: regNo,
    company_incorporation_date: companyIncorporationDate,
    email,
    company_details: companyDetailsNormalized,
    directors,
    num_directors: base.num_directors ?? directors.length ?? null,
    beneficial_owners: beneficialOwners,
    num_beneficial_owners: Number.isFinite(numBeneficialOwners)
      ? numBeneficialOwners
      : beneficialOwners.length,
    eligibility: eligibilityNormalized,
    trading_tax_status: tradingTaxStatus,
    annual_return_status: annualReturn.label,
    annual_return_status_label: annualReturn.label,
    annual_return_status_price: annualReturn.amountIncVat,
    annual_return_filing_addon_selected: annualReturnFilingAddonSelected,
    annual_return_addon_service_key: annualReturnAddonServiceKey,
    annual_return_filing_addon_type: annualReturnFilingAddonType,
    ...annualReturnFlags,
    registered_business_names: registeredBusinessNames,
    business_names_option: businessNames.label,
    business_names_option_label: businessNames.label,
    business_names_option_price: businessNames.amountIncVat,
    financial_statements: fsNested,
    changes_since_incorporation: changesSince,
    changes_details: changesDetails,
    company_size: companySize,
    financial_statements_option: fsOption,
    further_information: furtherInformation,
    consent: consentNormalized,
    subtotal,
    pa_aml: paAml,
    aml_cft: base.aml_cft && typeof base.aml_cft === 'object' ? base.aml_cft : {},
    aml_pep: base.aml_pep && typeof base.aml_pep === 'object' ? base.aml_pep : {},
    client_type: isPaClient ? 'PA Client' : isAbClient ? 'AB Client' : base.client_type || null,
    is_pa_client: isPaClient,
    is_ab_client: isAbClient,
  };

  return {
    ...base,
    service_type: 'voluntary_strike_off_aos',
    email,
    company_name: companyName,
    company_number: regNo,
    company_registration_number: regNo,
    company_incorporation_date: companyIncorporationDate,
    directors,
    num_directors: base.num_directors ?? directors.length ?? null,
    beneficial_owners: beneficialOwners,
    num_beneficial_owners: Number.isFinite(numBeneficialOwners)
      ? numBeneficialOwners
      : beneficialOwners.length,
    company_details: companyDetailsNormalized,
    registered_business_names: registeredBusinessNames,
    business_names_option: businessNames.label,
    business_names_option_label: businessNames.label,
    business_names_option_price: businessNames.amountIncVat,
    eligibility: eligibilityNormalized,
    trading_tax_status: tradingTaxStatus,
    annual_return_status: annualReturn.label,
    annual_return_status_label: annualReturn.label,
    annual_return_status_price: annualReturn.amountIncVat,
    annual_return_filing_addon_selected: annualReturnFilingAddonSelected,
    annual_return_addon_service_key: annualReturnAddonServiceKey,
    annual_return_filing_addon_type: annualReturnFilingAddonType,
    ...annualReturnFlags,
    further_information: furtherInformation,
    financial_statements: fsNested,
    changes_since_incorporation: changesSince,
    changes_details: changesDetails,
    company_size: companySize,
    financial_statements_option: fsOption,
    consent: consentNormalized,
    subtotal,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
    client_type: voluntaryStrikeOff.client_type,
    is_pa_client: isPaClient,
    is_ab_client: isAbClient,
    voluntary_strike_off: voluntaryStrikeOff,
  };
}

module.exports = {
  isAdditionalOneOffAosServiceKey,
  shouldCreatePortfolioForAdditionalOneOffAosServiceKey,
  isFormationOrderServiceKey,
  submissionServicesIncludeFormation,
  orderIncludesFormationService,
  shouldDeferAosPortfolioUntilIncorporation,
  shouldDeferAosPortfolioOnIntake,
  sanitizeOrderFormCompanyName,
  pickStrValue,
  pickOptionalFormText,
  pickFurtherInformationText,
  normalizeProductSubtotalBlock,
  parseProductSubtotalToPipedPrice,
  deriveVoluntaryStrikeOffAnnualReturnFlags,
  pickAosCompanyIncorporationDate,
  pickAosCompanyRegistrationNumber,
  derivePortfolioTypeFromAosServiceKey,
  formatPortfolioDisplayStage,
  mapPipedAdditionalServiceLabelToAosKey,
  resolveAdditionalOneOffAosServiceKey,
  buildFormationBundledAosPayload,
  getAdditionalOneOffAosDisplayName,
  parseFinancialStatementsPathway,
  resolveFinancialStatementsPathwayKey,
  normalizeYesNoAnswer,
  normalizeVoluntaryStrikeOffAosOrderFormMeta,
  normalizeTaxRegistrationAosOrderFormMeta,
  pickTaxRegistrationSnapshotColumns,
  pickTaxRegistrationPortfolioSeedColumns,
  resolveTaxRegistrationAosServiceCost,
  normalizeIpnApplicationAosOrderFormMeta,
  pickIpnApplicationContactName,
  pickIpnApplicationContactFirstLast,
  pickIpnApplicationSnapshotColumns,
  resolveIpnApplicationAosServiceCost,
  normalizeSection137BondAosOrderFormMeta,
  pickSection137BondSnapshotColumns,
  pickSection137BondPortfolioSeedColumns,
  pickAnnualReturnStatusRaw,
  resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey,
  resolveAnnualReturnFilingAddonType,
  parseSubtotalAmountIncVat,
  parseAnnualReturnAddonAmountIncVat,
  isVoluntaryStrikeOffBundledAnnualReturnAddonServiceKey,
  resolveVoluntaryStrikeOffBundledAnnualReturnServiceCost,
  resolveVoluntaryStrikeOffPrimaryServiceCost,
  deriveVoluntaryStrikeOffTradingStatus,
  pickVoluntaryStrikeOffSnapshotColumns,
  pickVoluntaryStrikeOffPortfolioSeedColumns,
  deriveVoluntaryStrikeOffCosecOrAbbClientLabel,
};
