/**
 * Maps structured order-form submit payloads (nested your_details / new_company / etc.)
 * onto the flat field names and shapes expected by order-form-request.service.js.
 */

const { extractCompanyTypeAbbrevFromLabel } = require('./order-form-company-type-abbrev');
const {
  expandCompanyFormationV3Meta,
  registeredOfficeAddressFromMeta,
  parsePipedSelectionLine,
} = require('./company-formation-v3-expand');
const {
  isKnownOngoingServiceFormKey,
  isUkOngoingServiceFormKey,
  isMailScanningStandaloneShape,
  isVirtualOfficeStandaloneShape,
  isBranchOngoingStandaloneShape,
  isUkOngoingStandaloneShape,
  isLegacyIrishOngoingStandaloneShape,
} = require('./ongoing-service-keys');
const {
  isAdditionalOneOffAosServiceKey,
  sanitizeOrderFormCompanyName,
  pickStrValue,
  pickAosCompanyIncorporationDate,
  pickAosCompanyRegistrationNumber,
  normalizeVoluntaryStrikeOffAosOrderFormMeta,
  normalizeTaxRegistrationAosOrderFormMeta,
  normalizeIpnApplicationAosOrderFormMeta,
  normalizeSection137BondAosOrderFormMeta,
} = require('./additional-one-off-aos.util');

function pickStr(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function nonEmptySelectionArray(value) {
  return Array.isArray(value) && value.some((x) => x != null && String(x).trim() !== '');
}

function isStructuredOrderFormV2(meta) {
  return (
    meta &&
    typeof meta === 'object' &&
    typeof meta.your_details === 'object' &&
    meta.your_details !== null &&
    typeof meta.new_company === 'object' &&
    meta.new_company !== null
  );
}

function mapDirectorRow(d) {
  if (!d || typeof d !== 'object') return d;
  const ra =
    d.residential_address && typeof d.residential_address === 'object'
      ? d.residential_address
      : d.address && typeof d.address === 'object'
        ? d.address
        : {};
  const name = [pickStr(d.forename), pickStr(d.surname)].filter(Boolean).join(' ').trim();
  const fullName = pickStr(d.full_name) || pickStr(d.name);
  const pps =
    pickStr(d.pps_number) || pickStr(d.ppsn) || pickStr(d.ppsn_number) || pickStr(d.ipn);
  return {
    ...d,
    name: name || fullName,
    full_name: fullName || d.full_name,
    pps_number: pps || d.pps_number,
    ppsn: pickStr(d.ppsn) || pps || d.ppsn,
    forename: d.forename,
    surname: d.surname,
    residential_address: d.residential_address,
    address: d.address,
    address_line_1:
      pickStr(ra.street) || pickStr(d.address_line_1) || pickStr(d.address_line1),
    address_line_2: pickStr(ra.line2) || pickStr(d.address_line_2),
    address_city: pickStr(ra.city) || pickStr(d.address_city),
    address_state: pickStr(ra.state) || pickStr(d.address_state),
    address_zip: pickStr(ra.zip) || pickStr(ra.eircode) || pickStr(d.address_zip),
    address_country: pickStr(ra.country) || pickStr(d.address_country),
  };
}

function isCorporateShareholderType(typeStr) {
  const t = pickStr(typeStr).toLowerCase();
  if (!t) return false;
  return t !== 'individual' && t !== 'natural person';
}

function mapShareholderRow(s) {
  if (!s || typeof s !== 'object') return s;
  const addr =
    s.address && typeof s.address === 'object' && Object.keys(s.address).length
      ? s.address
      : s.residential_address && typeof s.residential_address === 'object'
        ? s.residential_address
        : {};
  const typeStr = pickStr(s.type);
  const isCorporate =
    s.is_corporate === true ||
    s.isCorporate === true ||
    isCorporateShareholderType(typeStr);
  const corpEntityName =
    pickStr(s.corporate_signing_person) || pickStr(s.company_name) || pickStr(s.corporate_name);
  const individualName = pickStr(s.full_name) || pickStr(s.name);
  const displayName = isCorporate ? corpEntityName || individualName : individualName;
  return {
    ...s,
    name: displayName,
    full_name: isCorporate ? corpEntityName || pickStr(s.full_name) || individualName : s.full_name,
    corporate_signing_person: s.corporate_signing_person,
    is_corporate: isCorporate,
    isCorporate,
    address_line_1: pickStr(addr.street) || pickStr(s.address_line_1) || pickStr(s.address_line1),
    address_line_2: pickStr(addr.line2) || pickStr(s.address_line_2),
    address_city: pickStr(addr.city) || pickStr(s.address_city),
    address_state: pickStr(addr.state) || pickStr(s.address_state),
    address_zip: pickStr(addr.zip) || pickStr(addr.eircode) || pickStr(s.address_zip),
    address_country: pickStr(addr.country) || pickStr(s.address_country),
    shares_held:
      s.shares_held != null && String(s.shares_held).trim() !== ''
        ? s.shares_held
        : s.shareholding_percent != null && String(s.shareholding_percent).trim() !== ''
          ? s.shareholding_percent
          : s.no_of_shares != null && String(s.no_of_shares).trim() !== ''
            ? s.no_of_shares
            : s.number_of_shares,
    shareholding_percent: s.shareholding_percent,
  };
}

function yesLikeOrderForm(v) {
  if (v == null || v === '') return false;
  const s = String(v).trim().toLowerCase();
  return ['yes', 'y', 'true', '1'].includes(s);
}

/** Map standalone ongoing `aml_cft` block to `aml_pep` keys expected by PA reliance questionnaire helpers. */
function amlCftToAmlPepShape(amlCft) {
  if (!amlCft || typeof amlCft !== 'object') return null;
  return {
    any_officer_is_pep: amlCft.is_anyone_a_pep,
    criminal_offences_or_bankrupt: amlCft.criminal_bankruptcy_history,
    criminal_bankruptcy_details: amlCft.criminal_bankruptcy_details,
    source_of_funds: amlCft.source_of_funds,
    rationale_for_incorporation: amlCft.rationale_for_service,
    geographical_trading_areas: amlCft.geographical_trading_areas,
    cash_based_percentage: amlCft.cash_based_percentage,
    annual_turnover_anticipated: amlCft.annual_turnover_anticipated,
    number_of_employees: amlCft.number_of_employees,
  };
}

function buildPaAmlFromMeta(meta) {
  const fromStatus = meta.pa_aml_status && typeof meta.pa_aml_status === 'object' ? meta.pa_aml_status : {};
  return {
    ...(meta.pa_aml && typeof meta.pa_aml === 'object' ? meta.pa_aml : {}),
    ...(fromStatus.is_pa_aml_regulated !== undefined || fromStatus.will_provide_aml_documents !== undefined
      ? {
          is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
          will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
        }
      : {}),
  };
}

function buildAmlBlocksFromMeta(meta) {
  const amlCftRaw = meta.aml_cft && typeof meta.aml_cft === 'object' ? meta.aml_cft : {};
  const amlPortal = meta.aml && typeof meta.aml === 'object' ? meta.aml : {};
  const aml_cft = { ...amlPortal, ...amlCftRaw };
  const aml_pep =
    meta.aml_pep && typeof meta.aml_pep === 'object' && Object.keys(meta.aml_pep).length > 0
      ? meta.aml_pep
      : amlCftToAmlPepShape(aml_cft) || {};
  return { aml_cft, aml_pep };
}

function flattenClientDetailsToMeta(meta, yd) {
  const ydAddr = yd.address && typeof yd.address === 'object' ? yd.address : {};
  const rawClientCo = pickStr(yd.company_name);
  const clientCoName = rawClientCo && rawClientCo.toLowerCase() !== 'none' ? rawClientCo : '';
  return {
    contact_name: pickStr(yd.name) || meta.contact_name,
    name: pickStr(yd.name) || meta.name,
    email: pickStr(yd.email) || pickStr(meta.email) || meta.email,
    phone: pickStr(yd.phone) || meta.phone,
    address_line_1: pickStr(ydAddr.street) || pickStr(meta.address_line_1),
    address_line_2: pickStr(ydAddr.line2) || pickStr(meta.address_line_2),
    address_city: pickStr(ydAddr.city) || pickStr(meta.address_city),
    address_state: pickStr(ydAddr.state) || pickStr(meta.address_state),
    address_zip: pickStr(ydAddr.zip) || pickStr(meta.address_zip),
    address_country: pickStr(ydAddr.country) || pickStr(meta.address_country),
    client_company_name: clientCoName || null,
  };
}

function normRegNoValue(v) {
  const s = pickStr(v);
  if (!s || s.toLowerCase() === 'none') return '';
  return s;
}

/** Parse display strings like "€ 461.25" or "EUR1193.1" for order line pricing (collectPipedPrices). */
function parseOngoingSubtotalToPipedPrice(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return `Subtotal|${Number(raw.toFixed(2))}`;
  }
  const s0 = String(raw).trim();
  if (!s0) return null;
  const stripped = s0
    .replace(/€/g, '')
    .replace(/EUR/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!stripped) return null;
  const m = stripped.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(String(m[1]).replace(',', '.'));
  if (Number.isNaN(n) || n < 0) return null;
  const rounded = Number(n.toFixed(2));
  return `Subtotal|${rounded}`;
}

function isOngoingStandaloneServiceOrderFormMeta(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (isKnownOngoingServiceFormKey(meta.service_type)) return true;
  return isLegacyIrishOngoingStandaloneShape(meta);
}

/** IE core/combined ongoing (original eight products). */
function normalizeOngoingStandaloneServiceOrderForm(meta, serviceType) {
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const mfa =
    cod.mail_forwarding_address && typeof cod.mail_forwarding_address === 'object'
      ? cod.mail_forwarding_address
      : {};
  const pa_aml = buildPaAmlFromMeta(meta);
  const { aml_cft: amlCft, aml_pep } = buildAmlBlocksFromMeta(meta);

  const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
  const beneficialOwners = Array.isArray(meta.beneficial_owners)
    ? meta.beneficial_owners.map(mapBeneficialOwnerRow)
    : [];
  const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];

  const corp = meta.corporate_shareholder && typeof meta.corporate_shareholder === 'object' ? meta.corporate_shareholder : {};
  const hasCorp = yesLikeOrderForm(corp.has_corporate_shareholder_over_25pct);

  const rawNameFromCod = pickStr(cod.company_name);
  const companyNameFromCod =
    rawNameFromCod && rawNameFromCod.toLowerCase() !== 'none' ? rawNameFromCod : '';
  const companyName =
    companyNameFromCod ||
    pickStr(meta.company_name) ||
    pickStr(meta.name);

  const regFromCod = normRegNoValue(cod.registration_number);
  const coNoFromCod = normRegNoValue(cod.company_number);
  const company_registration_number =
    regFromCod || coNoFromCod || normRegNoValue(meta.registration_number) || normRegNoValue(meta.company_number);
  const registration_number_flat = regFromCod || null;
  const company_number_flat = coNoFromCod || null;

  const codEmail = pickStr(cod.email);
  const subtotalPiped = parseOngoingSubtotalToPipedPrice(meta.subtotal);

  const eff = pickStr(cod.effective_date) || pickStr(meta.effective_date);
  const doc = pickStr(cod.date_of_changes) || pickStr(meta.date_of_changes);
  const fullChg = pickStr(cod.full_details_of_changes) || pickStr(meta.full_details_of_changes);

  const yd = meta.client_details && typeof meta.client_details === 'object' ? meta.client_details : {};
  const clientFlat = Object.keys(yd).length ? flattenClientDetailsToMeta(meta, yd) : {};
  const st = serviceType || String(meta.service_type || '').trim().toLowerCase();

  return attachOrderFormCanonicalFields({
    ...meta,
    ...clientFlat,
    service_type: st || meta.service_type,
    company_name: companyName || meta.company_name,
    email: codEmail || clientFlat.email || pickStr(meta.email) || meta.email,
    address_line_1: pickStr(mfa.street) || clientFlat.address_line_1 || pickStr(meta.address_line_1),
    address_line_2: pickStr(mfa.line2) || clientFlat.address_line_2 || pickStr(meta.address_line_2),
    address_city: pickStr(mfa.city) || clientFlat.address_city || pickStr(meta.address_city),
    address_state: pickStr(mfa.state) || clientFlat.address_state || pickStr(meta.address_state),
    address_zip: pickStr(mfa.zip) || clientFlat.address_zip || pickStr(meta.address_zip),
    address_country: pickStr(mfa.country) || clientFlat.address_country || pickStr(meta.address_country),
    company_number: company_number_flat || meta.company_number,
    registration_number: registration_number_flat || meta.registration_number,
    company_registration_number:
      (company_registration_number || pickStr(meta.company_registration_number)) || null,
    effective_date: eff || null,
    date_of_changes: doc || null,
    full_details_of_changes: fullChg || null,
    pa_aml,
    aml_cft: amlCft,
    aml_pep,
    directors,
    beneficial_owners: beneficialOwners,
    shareholders: shareholders.length ? shareholders : meta.shareholders,
    has_corporate_shareholder: hasCorp,
    company_objects: pickStr(amlCft.rationale_for_service) || meta.company_objects,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
}

/**
 * Company formation `additional_services`: one virtual office line per tier (same shape as standalone).
 */
const FORMATION_VIRTUAL_OFFICE_PACKAGES = [
  {
    tier: 'gold',
    primaryKey: 'virtual_office_gold',
    relatedKeys: ['virtual_office_gold_contact_email'],
  },
  {
    tier: 'bronze',
    primaryKey: 'virtual_office_bronze_call_fwd',
    relatedKeys: ['virtual_office_bronze_divert_phone'],
  },
  {
    tier: 'silver',
    primaryKey: 'virtual_office_silver_call_ans',
    relatedKeys: ['virtual_office_silver_contact_email'],
  },
];

function pickSelectedPackageLabelFromPipedLines(lines) {
  if (!nonEmptySelectionArray(lines)) return null;
  const parsed = parsePipedSelectionLine(lines[0]);
  const label = parsed?.label != null ? String(parsed.label).trim() : '';
  return label || null;
}

function listFormationBundleVirtualOfficePackages(addl) {
  if (!addl || typeof addl !== 'object') return [];
  return FORMATION_VIRTUAL_OFFICE_PACKAGES.filter((tierDef) =>
    nonEmptySelectionArray(addl[tierDef.primaryKey])
  );
}

/** Payload for one formation-bundled VO line — mirrors `normalizeVirtualOfficeStandaloneOrderForm` fields. */
function buildFormationBundleVirtualOfficeLinePayload(metaJson, addl, tierDef) {
  const primaryLines = addl[tierDef.primaryKey];
  const selectedPackage = pickSelectedPackageLabelFromPipedLines(primaryLines);
  const packageTier = parseVirtualOfficePackageTier(selectedPackage) || tierDef.tier;
  const tierAddl = {};
  for (const k of [tierDef.primaryKey, ...(tierDef.relatedKeys || [])]) {
    if (nonEmptySelectionArray(addl[k])) tierAddl[k] = addl[k];
  }
  const cd =
    metaJson.client_details && typeof metaJson.client_details === 'object'
      ? metaJson.client_details
      : {};
  const cod =
    metaJson.company_details && typeof metaJson.company_details === 'object'
      ? metaJson.company_details
      : {};
  const service_details = {
    selected_package: selectedPackage,
    package_tier: packageTier,
    call_divert_phone_number: null,
    answered_call_messages_email: null,
    already_availing_secretarial_ro_service: null,
  };
  return {
    service_type: 'virtual_office',
    service_details,
    selected_package: selectedPackage,
    package_tier: packageTier,
    virtual_office_package_tier: packageTier,
    directors: metaJson.directors,
    beneficial_owners: metaJson.beneficial_owners,
    shareholders: metaJson.shareholders,
    client_details: cd,
    company_details: cod,
    company_name: metaJson.company_name || cod.company_name || null,
    email: cd.email || metaJson.email || cod.email || null,
    additional_services: tierAddl,
    ...tierAddl,
  };
}

/** Derive silver / gold / bronze from portal `selected_package` label. */
function parseVirtualOfficePackageTier(selectedPackage) {
  const s = String(selectedPackage || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('silver')) return 'silver';
  if (s.includes('gold')) return 'gold';
  if (s.includes('bronze')) return 'bronze';
  return null;
}

/** Virtual office standalone (Silver / Gold / Bronze — same fields, package + price differ). */
function normalizeVirtualOfficeStandaloneOrderForm(meta, serviceType) {
  const sd =
    meta.service_details && typeof meta.service_details === 'object' ? meta.service_details : {};
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const yd = meta.client_details && typeof meta.client_details === 'object' ? meta.client_details : {};
  const clientFlat = Object.keys(yd).length ? flattenClientDetailsToMeta(meta, yd) : {};

  const rawNameFromCod = pickStr(cod.company_name);
  const companyNameFromCod =
    rawNameFromCod && rawNameFromCod.toLowerCase() !== 'none' ? rawNameFromCod : '';
  const companyName =
    companyNameFromCod ||
    pickStr(meta.company_name) ||
    pickStr(clientFlat.client_company_name) ||
    pickStr(clientFlat.name);

  const regFromCod = normRegNoValue(cod.registration_number);
  const company_registration_number =
    regFromCod || normRegNoValue(meta.registration_number) || normRegNoValue(meta.company_number);

  const selectedPackage = pickStr(sd.selected_package) || pickStr(meta.selected_package);
  const packageTier = parseVirtualOfficePackageTier(selectedPackage);

  const service_details = {
    selected_package: selectedPackage || null,
    package_tier: packageTier,
    call_divert_phone_number: pickStr(sd.call_divert_phone_number) || null,
    answered_call_messages_email: pickStr(sd.answered_call_messages_email) || null,
    already_availing_secretarial_ro_service:
      pickStr(sd.already_availing_secretarial_ro_service) || null,
  };

  const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
  const beneficialOwners = Array.isArray(meta.beneficial_owners)
    ? meta.beneficial_owners.map(mapBeneficialOwnerRow)
    : [];

  const corp =
    meta.corporate_shareholder && typeof meta.corporate_shareholder === 'object'
      ? meta.corporate_shareholder
      : {};
  const hasCorp = yesLikeOrderForm(corp.has_corporate_shareholder_over_25pct);

  const pa_aml = buildPaAmlFromMeta(meta);
  const { aml_cft: amlCft, aml_pep } = buildAmlBlocksFromMeta(meta);
  const subtotalPiped = parseOngoingSubtotalToPipedPrice(meta.subtotal);
  const st = serviceType || String(meta.service_type || '').trim().toLowerCase() || 'virtual_office';

  const numDirectors =
    meta.num_directors != null && String(meta.num_directors).trim() !== ''
      ? Number(meta.num_directors)
      : directors.length;
  const numBeneficialOwners =
    meta.num_beneficial_owners != null && String(meta.num_beneficial_owners).trim() !== ''
      ? Number(meta.num_beneficial_owners)
      : beneficialOwners.length;

  return attachOrderFormCanonicalFields({
    ...meta,
    ...clientFlat,
    service_type: st,
    service_details,
    selected_package: selectedPackage || null,
    package_tier: packageTier,
    virtual_office_package_tier: packageTier,
    call_divert_phone_number: service_details.call_divert_phone_number,
    answered_call_messages_email: service_details.answered_call_messages_email,
    already_availing_secretarial_ro_service: service_details.already_availing_secretarial_ro_service,
    directors,
    beneficial_owners: beneficialOwners,
    num_directors: Number.isFinite(numDirectors) ? numDirectors : 0,
    num_beneficial_owners: Number.isFinite(numBeneficialOwners) ? numBeneficialOwners : 0,
    no_of_directors: Number.isFinite(numDirectors) ? numDirectors : 0,
    corporate_shareholder: {
      ...corp,
      has_corporate_shareholder_over_25pct: corp.has_corporate_shareholder_over_25pct ?? null,
      name: pickStr(corp.name) || null,
      ownership_percent:
        corp.ownership_percent != null && String(corp.ownership_percent).trim() !== ''
          ? String(corp.ownership_percent).trim()
          : null,
    },
    has_corporate_shareholder: hasCorp,
    pa_aml,
    aml_cft: amlCft,
    aml_pep,
    email: clientFlat.email || pickStr(meta.email) || meta.email,
    company_name: companyName || meta.company_name,
    company_details: {
      ...cod,
      company_name: companyNameFromCod || cod.company_name || companyName || null,
      registration_number: regFromCod || cod.registration_number || null,
    },
    company_registration_number:
      company_registration_number || pickStr(meta.company_registration_number) || null,
    registration_number: regFromCod || meta.registration_number,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
}

/** Mail scanning standalone ongoing. */
function normalizeMailScanningStandaloneOrderForm(meta, serviceType) {
  const yd = meta.client_details && typeof meta.client_details === 'object' ? meta.client_details : {};
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const fwd =
    cod.forwarding_address && typeof cod.forwarding_address === 'object' ? cod.forwarding_address : {};
  const pa_aml = buildPaAmlFromMeta(meta);
  const { aml_cft: amlCft, aml_pep } = buildAmlBlocksFromMeta(meta);
  const clientFlat = flattenClientDetailsToMeta(meta, yd);

  const rawNameFromCod = pickStr(cod.company_name);
  const companyNameFromCod =
    rawNameFromCod && rawNameFromCod.toLowerCase() !== 'none' ? rawNameFromCod : '';
  const companyName =
    companyNameFromCod ||
    pickStr(meta.company_name) ||
    pickStr(clientFlat.client_company_name) ||
    pickStr(clientFlat.name);

  const regFromCod = normRegNoValue(cod.registration_number);
  const company_registration_number =
    regFromCod || normRegNoValue(meta.registration_number) || normRegNoValue(meta.company_number);
  const subtotalPiped = parseOngoingSubtotalToPipedPrice(meta.subtotal);
  const st = serviceType || String(meta.service_type || '').trim().toLowerCase() || 'mail_scanning';

  const mailForwardingAddress = {
    ...(cod.mail_forwarding_address && typeof cod.mail_forwarding_address === 'object'
      ? cod.mail_forwarding_address
      : {}),
    ...fwd,
  };

  return attachOrderFormCanonicalFields({
    ...meta,
    ...clientFlat,
    service_type: st,
    company_name: companyName || meta.company_name,
    company_details: {
      ...cod,
      company_name: companyNameFromCod || cod.company_name,
      registration_number: regFromCod || cod.registration_number,
      scanned_post_email: pickStr(cod.scanned_post_email) || cod.scanned_post_email,
      hard_copy_handling: pickStr(cod.hard_copy_handling) || cod.hard_copy_handling,
      forwarding_address: fwd,
      mail_forwarding_address: Object.keys(mailForwardingAddress).length ? mailForwardingAddress : cod.mail_forwarding_address,
    },
    scanned_post_email: pickStr(cod.scanned_post_email) || null,
    hard_copy_handling: pickStr(cod.hard_copy_handling) || null,
    company_registration_number: company_registration_number || pickStr(meta.company_registration_number) || null,
    registration_number: regFromCod || meta.registration_number,
    email: clientFlat.email || pickStr(cod.scanned_post_email) || pickStr(meta.email) || meta.email,
    address_line_1: pickStr(fwd.street) || clientFlat.address_line_1 || pickStr(meta.address_line_1),
    address_line_2: pickStr(fwd.line2) || clientFlat.address_line_2 || pickStr(meta.address_line_2),
    address_city: pickStr(fwd.city) || clientFlat.address_city || pickStr(meta.address_city),
    address_state: pickStr(fwd.state) || clientFlat.address_state || pickStr(meta.address_state),
    address_zip: pickStr(fwd.zip) || clientFlat.address_zip || pickStr(meta.address_zip),
    address_country: pickStr(fwd.country) || clientFlat.address_country || pickStr(meta.address_country),
    pa_aml,
    aml_cft: amlCft,
    aml_pep,
    company_objects: pickStr(amlCft.rationale_for_service) || meta.company_objects,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
}

/** When `same_as_shareholder` is yes and BO name is empty, copy from matching shareholder row. */
function mapUkBeneficialOwners(meta) {
  const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders : [];
  const rows = Array.isArray(meta.beneficial_owners) ? meta.beneficial_owners : [];
  return rows.map((bo) => {
    const mapped = mapBeneficialOwnerRow(bo);
    if (pickStr(mapped.full_name) || pickStr(mapped.name)) return mapped;
    if (!yesLikeOrderForm(bo?.same_as_shareholder)) return mapped;
    const idx = bo?.index != null && String(bo.index).trim() !== '' ? Number(bo.index) : null;
    const match =
      (idx != null && !Number.isNaN(idx)
        ? shareholders.find((s) => Number(s?.index) === idx)
        : null) || shareholders[0];
    if (!match) return mapped;
    const fullName = pickStr(bo.full_name) || pickStr(match.full_name) || pickStr(match.name);
    return mapBeneficialOwnerRow({
      ...match,
      ...bo,
      full_name: fullName || bo.full_name,
      name: fullName || null,
      same_as_shareholder: bo.same_as_shareholder,
      nationality: pickStr(bo.nationality) || match.nationality,
      date_of_birth: pickStr(bo.date_of_birth) || match.date_of_birth,
      residential_address:
        bo.residential_address && typeof bo.residential_address === 'object' && pickStr(bo.residential_address.street)
          ? bo.residential_address
          : match.residential_address || bo.residential_address,
      nature_of_control: pickStr(bo.nature_of_control) || match.nature_of_control,
      extent_of_control_pct: pickStr(bo.extent_of_control_pct) || match.shareholding_percent,
      identity_verification_code: bo.identity_verification_code || match.identity_verification_code,
    });
  });
}

/** UK annual ongoing (RO, CoSec, or combined). */
function normalizeUkOngoingStandaloneOrderForm(meta, serviceType) {
  const yd = meta.client_details && typeof meta.client_details === 'object' ? meta.client_details : {};
  const ydAddr = yd.address && typeof yd.address === 'object' ? yd.address : {};
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const sr =
    meta.services_required && typeof meta.services_required === 'object' ? meta.services_required : {};
  const pa_aml = buildPaAmlFromMeta(meta);
  const { aml_cft: amlCft, aml_pep } = buildAmlBlocksFromMeta(meta);
  const clientFlat = flattenClientDetailsToMeta(meta, yd);

  const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
  const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];
  const beneficialOwners = mapUkBeneficialOwners(meta);
  const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

  const rawNameFromCod = pickStr(cod.company_name);
  const companyNameFromCod =
    rawNameFromCod && rawNameFromCod.toLowerCase() !== 'none' ? rawNameFromCod : '';
  const companyName =
    companyNameFromCod ||
    pickStr(meta.company_name) ||
    pickStr(clientFlat.client_company_name) ||
    pickStr(clientFlat.name);

  const regFromCod = normRegNoValue(cod.registration_number);
  const company_registration_number =
    regFromCod || normRegNoValue(meta.registration_number) || normRegNoValue(meta.company_number);
  const subtotalPiped = parseOngoingSubtotalToPipedPrice(meta.subtotal);
  const doc = pickStr(cod.date_of_changes) || pickStr(meta.date_of_changes);
  const st = serviceType || String(meta.service_type || '').trim().toLowerCase();

  return attachOrderFormCanonicalFields({
    ...meta,
    ...clientFlat,
    service_type: st || meta.service_type,
    client_details: {
      ...(typeof meta.client_details === 'object' ? meta.client_details : {}),
      name: pickStr(yd.name) || yd.name,
      company_name: pickStr(yd.company_name) || yd.company_name,
      email: pickStr(yd.email) || yd.email,
      phone: pickStr(yd.phone) || yd.phone,
      address: ydAddr,
    },
    company_details: {
      ...cod,
      company_name: companyNameFromCod || cod.company_name,
      registration_number: regFromCod || cod.registration_number,
      date_of_changes: doc || cod.date_of_changes,
    },
    services_required: sr,
    company_name: companyName || meta.company_name,
    company_registration_number: company_registration_number || pickStr(meta.company_registration_number) || null,
    registration_number: regFromCod || meta.registration_number,
    date_of_changes: doc || null,
    email: clientFlat.email || pickStr(meta.email) || meta.email,
    phone: clientFlat.phone || meta.phone,
    address_line_1: clientFlat.address_line_1 || pickStr(meta.address_line_1),
    address_line_2: clientFlat.address_line_2 || pickStr(meta.address_line_2),
    address_city: clientFlat.address_city || pickStr(meta.address_city),
    address_state: clientFlat.address_state || pickStr(meta.address_state),
    address_zip: clientFlat.address_zip || pickStr(meta.address_zip),
    address_country: clientFlat.address_country || pickStr(meta.address_country),
    pa_aml,
    pa_aml_status:
      meta.pa_aml_status && typeof meta.pa_aml_status === 'object' ? meta.pa_aml_status : meta.pa_aml_status,
    aml: meta.aml && typeof meta.aml === 'object' ? meta.aml : meta.aml,
    aml_cft: amlCft,
    aml_pep,
    directors,
    shareholders,
    beneficial_owners: beneficialOwners,
    num_directors: meta.num_directors ?? meta.no_of_directors,
    num_shareholders: meta.num_shareholders ?? meta.no_of_shareholders,
    num_beneficial_owners: meta.num_beneficial_owners,
    has_corporate_shareholder: hasCorp,
    company_objects: pickStr(amlCft.rationale_for_service) || meta.company_objects,
    payment_method: meta.payment_method,
    special_requests: meta.special_requests,
    consent: meta.consent,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
}

/** IE branch annual compliance standalone ongoing (RO / RA / RO+RA). */
function normalizeBranchOngoingStandaloneOrderForm(meta, serviceType) {
  const yd = meta.client_details && typeof meta.client_details === 'object' ? meta.client_details : {};
  const bd = meta.branch_details && typeof meta.branch_details === 'object' ? meta.branch_details : {};
  const pa_aml = buildPaAmlFromMeta(meta);
  const { aml_cft: amlCft, aml_pep } = buildAmlBlocksFromMeta(meta);
  const clientFlat = flattenClientDetailsToMeta(meta, yd);

  const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
  const beneficialOwners = Array.isArray(meta.beneficial_owners)
    ? meta.beneficial_owners.map(mapBeneficialOwnerRow)
    : [];

  const branchName = pickStr(bd.branch_name);
  const companyName =
    (branchName && branchName.toLowerCase() !== 'none' ? branchName : '') ||
    pickStr(meta.company_name) ||
    pickStr(clientFlat.client_company_name);

  const regFromBranch = normRegNoValue(bd.registration_number);
  const company_registration_number =
    regFromBranch || normRegNoValue(meta.registration_number) || normRegNoValue(meta.company_number);
  const subtotalPiped = parseOngoingSubtotalToPipedPrice(meta.subtotal);
  const doc = pickStr(bd.date_of_changes) || pickStr(meta.date_of_changes);

  const company_details = {
    company_name: branchName || null,
    registration_number: regFromBranch || null,
    date_of_changes: doc || null,
  };

  const st = serviceType || String(meta.service_type || '').trim().toLowerCase();

  return attachOrderFormCanonicalFields({
    ...meta,
    ...clientFlat,
    service_type: st || meta.service_type,
    company_name: companyName || meta.company_name,
    company_details: {
      ...(meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {}),
      ...company_details,
    },
    company_registration_number: company_registration_number || pickStr(meta.company_registration_number) || null,
    registration_number: regFromBranch || meta.registration_number,
    date_of_changes: doc || null,
    pa_aml,
    aml_cft: amlCft,
    aml_pep,
    directors,
    beneficial_owners: beneficialOwners,
    num_directors: meta.num_directors ?? meta.no_of_directors,
    num_beneficial_owners: meta.num_beneficial_owners,
    company_objects: pickStr(amlCft.rationale_for_service) || meta.company_objects,
    ...(subtotalPiped ? { subtotal_piped: subtotalPiped } : {}),
  });
}

/** Standalone additional one-off (`*_aos`) order forms (annual return, RBO, etc.). */
function normalizeAdditionalOneOffAosStandaloneOrderForm(meta, serviceType) {
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const companyName = sanitizeOrderFormCompanyName(cod.company_name || meta.company_name);
  const email = pickStr(cod.email) || pickStr(meta.email) || null;
  const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
  const beneficialOwners = Array.isArray(meta.beneficial_owners)
    ? meta.beneficial_owners.map(mapBeneficialOwnerRow)
    : [];
  const numDirectors =
    meta.num_directors != null && String(meta.num_directors).trim() !== ''
      ? Number(meta.num_directors)
      : directors.length;
  const numBeneficialOwners =
    meta.num_beneficial_owners != null && String(meta.num_beneficial_owners).trim() !== ''
      ? Number(meta.num_beneficial_owners)
      : beneficialOwners.length;
  const fsOption = pickStr(cod.financial_statements_option) || pickStr(meta.financial_statements_option);
  const st = serviceType || String(meta.service_type || '').trim().toLowerCase();
  const changesSince =
    cod.changes_since_incorporation ?? meta.changes_since_incorporation ?? null;
  const changesDetails = pickStr(cod.changes_details) || pickStr(meta.changes_details) || null;
  const companySize = pickStr(cod.company_size) || pickStr(meta.company_size) || null;
  const companyIncorporationDate = pickAosCompanyIncorporationDate({ ...meta, company_details: cod });
  const companyRegistrationNumber = pickAosCompanyRegistrationNumber({
    ...meta,
    company_details: cod,
  });

  let out = attachOrderFormCanonicalFields({
    ...meta,
    service_type: st,
    email,
    company_name: companyName,
    company_incorporation_date: companyIncorporationDate,
    company_registration_number: companyRegistrationNumber,
    company_number: companyRegistrationNumber,
    company_details: {
      ...cod,
      company_name: companyName,
      email: email || pickStrValue(cod.email) || pickStrValue(meta.email),
      company_size: companySize || pickStrValue(cod.company_size) || null,
      changes_since_incorporation: changesSince,
      changes_details: changesDetails,
      financial_statements_option: fsOption || pickStrValue(cod.financial_statements_option) || null,
      company_incorporation_date: companyIncorporationDate || cod.company_incorporation_date || null,
      company_registration_number: companyRegistrationNumber,
      company_number: companyRegistrationNumber,
    },
    directors,
    beneficial_owners: beneficialOwners,
    num_directors: Number.isFinite(numDirectors) ? numDirectors : directors.length || null,
    num_beneficial_owners: Number.isFinite(numBeneficialOwners)
      ? numBeneficialOwners
      : beneficialOwners.length || null,
    changes_since_incorporation: changesSince,
    changes_details: changesDetails,
    company_size: companySize,
    financial_statements_option: fsOption || null,
  });

  if (st === 'voluntary_strike_off_aos') {
    out = normalizeVoluntaryStrikeOffAosOrderFormMeta(out);
  }
  if (st === 'tax_registration_aos') {
    out = normalizeTaxRegistrationAosOrderFormMeta(out);
  }
  if (st === 'ipn_application_aos') {
    out = normalizeIpnApplicationAosOrderFormMeta(out);
  }
  if (st === 'section_137_bond_aos') {
    out = normalizeSection137BondAosOrderFormMeta(out);
  }
  return out;
}

/** Beneficial owners: align with director/shareholder flat address fields for AML / CRM consumers. */
function mapBeneficialOwnerRow(b) {
  if (!b || typeof b !== 'object') return b;
  const ra =
    (b.residential_address && typeof b.residential_address === 'object'
      ? b.residential_address
      : null) || (b.address && typeof b.address === 'object' ? b.address : {});
  const name = pickStr(b.full_name) || pickStr(b.name);
  const controlPct = pickStr(b.extent_of_control_pct ?? b.extent_of_control);
  return {
    ...b,
    name: name || null,
    full_name: b.full_name ?? name ?? null,
    extent_of_control: pickStr(b.extent_of_control) || b.extent_of_control || null,
    extent_of_control_pct: pickStr(b.extent_of_control_pct) || b.extent_of_control_pct || null,
    nature_of_control: pickStr(b.nature_of_control) || b.nature_of_control || null,
    shareholding_percent:
      b.shareholding_percent ??
      (controlPct && controlPct.includes('%') ? controlPct : controlPct ? `${controlPct}%` : null),
    address_line_1: pickStr(ra.street) || pickStr(b.address_line_1),
    address_line_2: pickStr(ra.line2) || pickStr(b.address_line_2),
    address_city: pickStr(ra.city) || pickStr(b.address_city),
    address_state: pickStr(ra.state) || pickStr(b.address_state),
    address_zip: pickStr(ra.zip) || pickStr(ra.eircode) || pickStr(b.address_zip),
    address_country: pickStr(ra.country) || pickStr(b.address_country),
    residential_address:
      b.residential_address && typeof b.residential_address === 'object'
        ? b.residential_address
        : b.address && typeof b.address === 'object'
          ? b.address
          : ra,
  };
}

/**
 * Adds `company_type_abbrev` (and nested `new_company.company_type_abbrev` when present),
 * re-maps directors/shareholders/beneficial_owners for consistent AML-facing shapes.
 */
/** Keep `pa_aml` / `aml_pep` on normalized meta for PA reliance questionnaire auto-fill. */
function ensurePaRelianceAmlBlocksOnMeta(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const { aml_cft, aml_pep } = buildAmlBlocksFromMeta(meta);
  const pa_aml = buildPaAmlFromMeta(meta);
  return {
    ...meta,
    pa_aml,
    aml_pep,
    aml_cft,
  };
}

function attachOrderFormCanonicalFields(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const rawCt =
    pickStr(meta.company_type) ||
    pickStr(meta.new_company && typeof meta.new_company === 'object' ? meta.new_company.company_type : '');
  const abbrev = extractCompanyTypeAbbrevFromLabel(rawCt);
  const next = { ...meta };
  if (abbrev) {
    next.company_type_abbrev = abbrev;
    if (next.new_company && typeof next.new_company === 'object') {
      next.new_company = { ...next.new_company, company_type_abbrev: abbrev };
    }
  }
  if (Array.isArray(next.directors) && next.directors.length) {
    next.directors = next.directors.map((d) => mapDirectorRow(d));
  }
  if (Array.isArray(next.shareholders) && next.shareholders.length) {
    next.shareholders = next.shareholders.map((s) => mapShareholderRow(s));
  }
  if (Array.isArray(next.beneficial_owners) && next.beneficial_owners.length) {
    next.beneficial_owners = next.beneficial_owners.map((row) => mapBeneficialOwnerRow(row));
  }
  return ensurePaRelianceAmlBlocksOnMeta(next);
}

function anyPpsn(directors, shareholders) {
  const rows = [...(Array.isArray(directors) ? directors : []), ...(Array.isArray(shareholders) ? shareholders : [])];
  return rows.some((x) => pickStr(x?.pps_number));
}

/**
 * UK formation portal shape (overlaps branch structurally: customer_details + company_details).
 * @param {object} meta
 * @returns {boolean}
 */
function isUkOrderFormMetaShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  const ft = pickStr(meta.formation_type).toLowerCase();
  if (ft === 'uk') return true;
  const co = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  if (
    co.business_name_in_ireland !== undefined ||
    co.legal_title !== undefined
  ) {
    return false;
  }
  const j = pickStr(meta.jurisdiction).toLowerCase();
  const ukJurisdiction =
    j.includes('uk') ||
    j.includes('england') ||
    j.includes('wales') ||
    j.includes('scotland') ||
    j.includes('northern ireland');
  const hasUkNameSignal =
    co.first_choice_name !== undefined ||
    co.second_choice_name !== undefined ||
    Boolean(pickStr(co.first_choice_name) || pickStr(co.second_choice_name));
  return Boolean(
    meta.customer_details &&
      typeof meta.customer_details === 'object' &&
      meta.company_details &&
      typeof meta.company_details === 'object' &&
      !(meta.new_company && typeof meta.new_company === 'object') &&
      ukJurisdiction &&
      hasUkNameSignal
  );
}

/**
 * Branch portal shape (customer_details + company_details; no new_company), including signals that
 * distinguish branch from readymade / company flows.
 * @param {object} meta
 * @returns {boolean}
 */
function isBranchOrderFormMetaShape(meta) {
  if (!meta || typeof meta !== 'object') return false;
  if (isUkOrderFormMetaShape(meta)) return false;
  return Boolean(
    meta.customer_details &&
      typeof meta.customer_details === 'object' &&
      meta.company_details &&
      typeof meta.company_details === 'object' &&
      !(meta.new_company && typeof meta.new_company === 'object') &&
      (meta.services_required != null ||
        meta.pa_aml_status != null ||
        meta.delivery_and_payment != null ||
        meta.company_details.business_name_in_ireland !== undefined ||
        meta.company_details.legal_title !== undefined)
  );
}

/**
 * When `formation_type` is missing from the payload, infer intake type from structure so token
 * submit matches unlinked behaviour (order_form_requests row may still say `company` by mistake).
 * Readymade checks run before branch so DAC-specific fields win.
 * @param {object} meta
 * @returns {'branch'|'readymade'|'uk'|'express'|'business'|'company'|null}
 */
function inferFormationTypeFromMetaShape(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const standaloneSvc = pickStr(meta.service_type).toLowerCase();
  if (
    standaloneSvc &&
    (isKnownOngoingServiceFormKey(standaloneSvc) || isAdditionalOneOffAosServiceKey(standaloneSvc))
  ) {
    return 'company';
  }
  if (pickStr(meta.formation_type).toLowerCase() === 'express') return 'express';
  if (pickStr(meta.formation_type).toLowerCase() === 'business') return 'business';
  const cod = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const readymadeByType = pickStr(meta.formation_type).toLowerCase() === 'readymade';
  const readymadeStructural =
    meta.client_details &&
    typeof meta.client_details === 'object' &&
    meta.company_details &&
    typeof meta.company_details === 'object' &&
    !(meta.new_company && typeof meta.new_company === 'object') &&
    !meta.customer_details &&
    (readymadeByType ||
      cod.existing_company_name !== undefined ||
      cod.proposed_new_name !== undefined ||
      meta.company_secretary != null);

  if (readymadeStructural) return 'readymade';
  if (isUkOrderFormMetaShape(meta)) return 'uk';
  if (isBranchOrderFormMetaShape(meta)) return 'branch';

  const ieBranchVariant =
    meta.client_details &&
    typeof meta.client_details === 'object' &&
    meta.company_details &&
    typeof meta.company_details === 'object' &&
    !(meta.new_company && typeof meta.new_company === 'object') &&
    !meta.customer_details &&
    (cod.business_name_in_ireland !== undefined || cod.legal_title !== undefined);

  if (ieBranchVariant) return 'branch';

  return null;
}

/**
 * @param {object|undefined|null} meta
 * @returns {object|undefined|null}
 */
function normalizeOrderFormMetaJson(meta) {
  if (!meta || typeof meta !== 'object') return meta;

  // V2: original shape using `your_details` + `new_company`.
  if (isStructuredOrderFormV2(meta)) {
    const yd = meta.your_details || {};
    const ydAddr = yd.address || {};
    const nc = meta.new_company || {};
    const addl = meta.additional_services || {};
    const sec = meta.secretary || {};
    const eea = meta.eea || {};
    const del = meta.delivery || {};

    const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
    const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];

    const companyName =
      pickStr(nc.first_choice_name) ||
      pickStr(nc.second_choice_name) ||
      pickStr(yd.company_name) ||
      pickStr(meta.company_name);

    const companyTypeFlat = pickStr(meta.company_type) || pickStr(nc.company_type);

    const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

    return attachOrderFormCanonicalFields({
      ...meta,
      company_name: companyName || meta.company_name,
      company_type: companyTypeFlat || meta.company_type,
      contact_name: pickStr(yd.name) || meta.contact_name,
      name: pickStr(yd.name) || meta.name,
      email: pickStr(yd.email) || pickStr(meta.email) || meta.email,
      phone: pickStr(yd.phone) || meta.phone,
      address_line_1: pickStr(ydAddr.street) || meta.address_line_1,
      address_line_2: pickStr(ydAddr.line2) || meta.address_line_2,
      address_city: pickStr(ydAddr.city) || meta.address_city,
      address_state: pickStr(ydAddr.state) || meta.address_state,
      address_zip: pickStr(ydAddr.zip) || meta.address_zip,
      address_country: pickStr(ydAddr.country) || meta.address_country,
      company_objects: nc.objects != null ? nc.objects : meta.company_objects,
      first_choice_name: nc.first_choice_name,
      second_choice_name: nc.second_choice_name,
      directors,
      shareholders,
      has_eea_director: eea.has_eea_resident_director != null ? eea.has_eea_resident_director : meta.has_eea_director,
      has_corporate_shareholder: hasCorp,
      ppsn_provided: anyPpsn(directors, shareholders) ? 'Yes' : 'No',
      cosec_use_bureau: sec.use_cb_secretarial_services != null ? sec.use_cb_secretarial_services : meta.cosec_use_bureau,
      cosec_option: sec.cosec_option != null ? sec.cosec_option : meta.cosec_option,
      tax_registration: addl.tax_registration != null ? addl.tax_registration : meta.tax_registration,
      vat_registration: addl.vat_registration != null ? addl.vat_registration : meta.vat_registration,
      bank_account: addl.bank_account != null ? addl.bank_account : meta.bank_account,
      virtual_office_basic: addl.virtual_office_call_fwd != null ? addl.virtual_office_call_fwd : meta.virtual_office_basic,
      virtual_office_full: addl.virtual_office_call_ans != null ? addl.virtual_office_call_ans : meta.virtual_office_full,
      annual_cosec: addl.annual_cosec_services != null ? addl.annual_cosec_services : meta.annual_cosec,
      referral_source: meta.heard_about_us != null ? meta.heard_about_us : meta.referral_source,
      client_source: meta.heard_about_us != null ? meta.heard_about_us : meta.client_source,
      country_of_residence: del.country_of_residence != null ? del.country_of_residence : meta.country_of_residence,
      formation_subtype: meta.is_clg === true ? 'CLG' : meta.formation_subtype,
    });
  }

  // V3-ish: payload shape uses `client_details` (instead of `your_details`).
  // This supports the payload you sent in the ticket.
  if (meta.client_details && typeof meta.client_details === 'object' && meta.new_company && typeof meta.new_company === 'object') {
    const expandedV3 = expandCompanyFormationV3Meta(meta, {
      mapDirectorRow,
      mapShareholderRow,
      mapBeneficialOwnerRow,
    });
    const yd = expandedV3.client_details || meta.client_details || {};
    const ydAddr = yd.address || {};
    const nc = expandedV3.new_company || meta.new_company || {};
    const addl = expandedV3.additional_services || meta.additional_services || {};
    const sec = expandedV3.secretary || meta.secretary || {};
    const eea = expandedV3.eea || meta.eea || {};
    const del = expandedV3.delivery || meta.delivery || {};
    const regAddr =
      registeredOfficeAddressFromMeta(expandedV3) ||
      registeredOfficeAddressFromMeta(meta) ||
      expandedV3.registered_office?.address ||
      meta.registered_office?.address ||
      {};

    const mergedAddl = {
      ...addl,
      ...(nonEmptySelectionArray(meta.tax_registration) ? { tax_registration: meta.tax_registration } : {}),
      ...(nonEmptySelectionArray(meta.vat_registration) ? { vat_registration: meta.vat_registration } : {}),
      ...(nonEmptySelectionArray(meta.bank_account) ? { bank_account: meta.bank_account } : {}),
      ...(nonEmptySelectionArray(meta.annual_cosec) ? { annual_cosec_services: meta.annual_cosec } : {}),
    };

    const directors = Array.isArray(expandedV3.directors) ? expandedV3.directors : [];
    const shareholders = Array.isArray(expandedV3.shareholders) ? expandedV3.shareholders : [];
    const beneficialOwners = Array.isArray(expandedV3.beneficial_owners)
      ? expandedV3.beneficial_owners
      : [];

    const companyName =
      pickStr(nc.first_choice_name) ||
      pickStr(nc.second_choice_name) ||
      pickStr(meta.first_choice_name) ||
      pickStr(meta.second_choice_name) ||
      pickStr(yd.company_name) ||
      pickStr(meta.company_name);

    const companyTypeFlat = pickStr(meta.company_type) || pickStr(nc.company_type);

    const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

    const heard =
      pickStr(meta.client_source) ||
      pickStr(meta.heard_about_us) ||
      pickStr(meta.referral_source);

    const hasEeaFlat =
      meta.has_eea_director != null && String(meta.has_eea_director).trim() !== ''
        ? meta.has_eea_director
        : null;

    const { aml_cft: amlCftV3, aml_pep: amlPepV3 } = buildAmlBlocksFromMeta({
      ...expandedV3,
      ...meta,
    });
    const paAmlV3 = buildPaAmlFromMeta({ ...expandedV3, ...meta });

    return attachOrderFormCanonicalFields({
      ...expandedV3,
      pa_aml: paAmlV3,
      aml_pep: amlPepV3,
      aml_cft: amlCftV3,
      additional_services: mergedAddl,
      beneficial_owners: beneficialOwners,
      company_name: companyName || meta.company_name,
      company_type: companyTypeFlat || meta.company_type,
      contact_name: pickStr(yd.name) || meta.contact_name,
      name: pickStr(yd.name) || meta.name,
      email: pickStr(yd.email) || pickStr(meta.email) || meta.email,
      phone: pickStr(yd.phone) || meta.phone,
      address_line_1: pickStr(ydAddr.street) || pickStr(regAddr.street) || meta.address_line_1,
      address_line_2: pickStr(ydAddr.line2) || pickStr(regAddr.line2) || meta.address_line_2,
      address_city: pickStr(ydAddr.city) || pickStr(regAddr.city) || meta.address_city,
      address_state: pickStr(ydAddr.state) || pickStr(regAddr.state) || meta.address_state,
      address_zip: pickStr(ydAddr.zip) || pickStr(regAddr.zip) || meta.address_zip,
      address_country: pickStr(ydAddr.country) || pickStr(regAddr.country) || meta.address_country,
      company_objects:
        nc.objects != null && String(nc.objects).trim() !== ''
          ? nc.objects
          : meta.company_objects != null
            ? meta.company_objects
            : null,
      first_choice_name: nc.first_choice_name ?? meta.first_choice_name,
      second_choice_name: nc.second_choice_name ?? meta.second_choice_name,
      directors,
      shareholders,
      has_eea_director:
        hasEeaFlat != null ? hasEeaFlat : eea.has_eea_resident_director != null ? eea.has_eea_resident_director : meta.has_eea_director,
      has_corporate_shareholder: hasCorp,
      ppsn_provided:
        meta.ppsn_provided !== undefined && meta.ppsn_provided !== null && String(meta.ppsn_provided).trim() !== ''
          ? String(meta.ppsn_provided).trim()
          : anyPpsn(directors, shareholders)
            ? 'Yes'
            : 'No',
      cosec_use_bureau: sec.use_cb_secretarial_services != null ? sec.use_cb_secretarial_services : meta.cosec_use_bureau,
      cosec_option: sec.cosec_option != null ? sec.cosec_option : meta.cosec_option,
      tax_registration: mergedAddl.tax_registration != null ? mergedAddl.tax_registration : meta.tax_registration,
      vat_registration: mergedAddl.vat_registration != null ? mergedAddl.vat_registration : meta.vat_registration,
      bank_account: mergedAddl.bank_account != null ? mergedAddl.bank_account : meta.bank_account,
      virtual_office_basic: mergedAddl.virtual_office_call_fwd != null ? mergedAddl.virtual_office_call_fwd : meta.virtual_office_basic,
      virtual_office_full: mergedAddl.virtual_office_call_ans != null ? mergedAddl.virtual_office_call_ans : meta.virtual_office_full,
      annual_cosec: mergedAddl.annual_cosec_services != null ? mergedAddl.annual_cosec_services : meta.annual_cosec,
      referral_source: heard || meta.referral_source,
      client_source: heard || meta.client_source,
      country_of_residence: del.country_of_residence != null ? del.country_of_residence : meta.country_of_residence,
      formation_subtype: meta.is_clg === true ? 'CLG' : meta.formation_subtype,
    });
  }

  // UK formation: same top-level blocks as branch portal but company name choices + UK jurisdiction.
  if (isUkOrderFormMetaShape(meta)) {
    const cd = meta.customer_details || {};
    const cdAddr = cd.address || {};
    const co = meta.company_details || {};
    const fromStatus = meta.pa_aml_status && typeof meta.pa_aml_status === 'object' ? meta.pa_aml_status : {};
    const pa_aml = {
      ...(meta.pa_aml && typeof meta.pa_aml === 'object' ? meta.pa_aml : {}),
      ...(fromStatus.is_pa_aml_regulated !== undefined || fromStatus.will_provide_aml_documents !== undefined
        ? {
            is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
            will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
          }
        : {}),
    };

    const ctRaw = meta.company_type;
    const companyTypeFlat =
      typeof ctRaw === 'object' && ctRaw !== null && !Array.isArray(ctRaw)
        ? pickStr(ctRaw.company_type)
        : pickStr(ctRaw);

    const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
    const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];
    const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

    const secTopUk = meta.secretary && typeof meta.secretary === 'object' ? meta.secretary : {};
    const secIn = meta.company_secretary && typeof meta.company_secretary === 'object' ? meta.company_secretary : {};
    const secretary = {
      ...secIn,
      ...secTopUk,
      use_cb_secretarial_services:
        secTopUk.use_cb_secretarial_services ??
        secIn.use_cb_secretarial_services ??
        (pickStr(secTopUk.name || secIn.name) ? 'Yes' : undefined),
    };

    const sr =
      meta.services_required && typeof meta.services_required === 'object' ? meta.services_required : {};
    const wantVo = pickStr(sr.virtual_office).toLowerCase() === 'yes';

    const companyName =
      pickStr(meta.first_choice_name) ||
      pickStr(meta.second_choice_name) ||
      pickStr(co.first_choice_name) ||
      pickStr(co.second_choice_name) ||
      pickStr(cd.company_name) ||
      pickStr(meta.company_name);

    const ppsnOut =
      meta.ppsn_provided !== undefined && meta.ppsn_provided !== null && String(meta.ppsn_provided).trim() !== ''
        ? String(meta.ppsn_provided).trim()
        : anyPpsn(directors, shareholders)
          ? 'Yes'
          : 'No';

    return attachOrderFormCanonicalFields({
      ...meta,
      company_name: companyName || meta.company_name,
      company_type: companyTypeFlat || meta.company_type,
      contact_name: pickStr(cd.name) || meta.contact_name,
      name: pickStr(cd.name) || meta.name,
      email: pickStr(cd.email) || pickStr(meta.email) || meta.email,
      phone: pickStr(cd.phone) || meta.phone,
      address_line_1: pickStr(cdAddr.street) || meta.address_line_1,
      address_line_2: pickStr(cdAddr.line2) || meta.address_line_2,
      address_city: pickStr(cdAddr.city) || meta.address_city,
      address_state: pickStr(cdAddr.state) || meta.address_state,
      address_zip: pickStr(cdAddr.eircode) || pickStr(cdAddr.zip) || meta.address_zip,
      address_country: pickStr(cdAddr.country) || meta.address_country,
      client_details: {
        email: pickStr(cd.email),
        name: pickStr(cd.name),
        phone: pickStr(cd.phone),
        company_name: pickStr(cd.company_name),
        address: cdAddr,
      },
      pa_aml,
      secretary,
      directors,
      shareholders,
      num_directors: meta.no_of_directors ?? meta.num_directors,
      num_shareholders: meta.no_of_shareholders ?? meta.num_shareholders,
      has_corporate_shareholder: hasCorp,
      ppsn_provided: ppsnOut,
      virtual_office_basic: wantVo ? 'Yes' : meta.virtual_office_basic,
      first_choice_name: meta.first_choice_name ?? co.first_choice_name,
      second_choice_name: meta.second_choice_name ?? co.second_choice_name,
      additional_services: {
        ...(meta.additional_services && typeof meta.additional_services === 'object' ? meta.additional_services : {}),
      },
    });
  }

  // Branch formation portal: `customer_details` + `company_details` + `services_required` / `pa_aml_status`
  // (no `new_company` — distinct from standard company V2/V3).
  if (isBranchOrderFormMetaShape(meta)) {
    const cd = meta.customer_details || {};
    const cdAddr = cd.address || {};
    const co = meta.company_details || {};
    const fromStatus = meta.pa_aml_status && typeof meta.pa_aml_status === 'object' ? meta.pa_aml_status : {};
    const pa_aml = {
      ...(meta.pa_aml && typeof meta.pa_aml === 'object' ? meta.pa_aml : {}),
      ...(fromStatus.is_pa_aml_regulated !== undefined || fromStatus.will_provide_aml_documents !== undefined
        ? {
            is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
            will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
          }
        : {}),
    };

    const ctRaw = meta.company_type;
    const companyTypeFlat =
      typeof ctRaw === 'object' && ctRaw !== null && !Array.isArray(ctRaw)
        ? pickStr(ctRaw.company_type)
        : pickStr(ctRaw);

    const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
    const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];
    const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

    const sr =
      meta.services_required && typeof meta.services_required === 'object' ? meta.services_required : {};
    const taxFromSr = pickStr(sr.tax_registration).toLowerCase() === 'yes' ? ['Tax registration (branch portal)'] : null;
    const vatFromSr = pickStr(sr.vat_registration).toLowerCase() === 'yes' ? ['VAT registration (branch portal)'] : null;
    const wantVo = pickStr(sr.virtual_office).toLowerCase() === 'yes';

    const branchPpsn =
      meta.ppsn_provided !== undefined && meta.ppsn_provided !== null && String(meta.ppsn_provided).trim() !== ''
        ? String(meta.ppsn_provided).trim()
        : anyPpsn(directors, shareholders)
          ? 'Yes'
          : 'No';

    return attachOrderFormCanonicalFields({
      ...meta,
      company_name:
        pickStr(meta.company_name) ||
        pickStr(cd.company_name) ||
        pickStr(co.business_name_in_ireland) ||
        meta.company_name,
      company_type: companyTypeFlat || meta.company_type,
      contact_name: pickStr(cd.name) || pickStr(meta.contact_name) || meta.contact_name,
      name: pickStr(cd.name) || pickStr(meta.name) || meta.name,
      email: pickStr(cd.email) || pickStr(meta.email) || meta.email,
      phone: pickStr(cd.phone) || pickStr(meta.phone) || meta.phone,
      address_line_1: pickStr(cdAddr.street) || pickStr(meta.address_line_1),
      address_line_2: pickStr(cdAddr.line2) || pickStr(meta.address_line_2),
      address_city: pickStr(cdAddr.city) || pickStr(meta.address_city),
      address_state: pickStr(cdAddr.state) || pickStr(meta.address_state),
      address_zip: pickStr(cdAddr.eircode) || pickStr(cdAddr.zip) || pickStr(meta.address_zip),
      address_country: pickStr(cdAddr.country) || pickStr(meta.address_country),
      client_details: {
        email: pickStr(cd.email),
        name: pickStr(cd.name),
        phone: pickStr(cd.phone),
        company_name: pickStr(cd.company_name),
        address: cdAddr,
      },
      pa_aml,
      directors,
      shareholders,
      num_directors: meta.no_of_directors ?? meta.num_directors,
      num_shareholders: meta.no_of_shareholders ?? meta.num_shareholders,
      has_corporate_shareholder: hasCorp,
      ppsn_provided: branchPpsn,
      virtual_office_basic: wantVo ? 'Yes' : meta.virtual_office_basic,
      additional_services: {
        ...(meta.additional_services && typeof meta.additional_services === 'object' ? meta.additional_services : {}),
        ...(taxFromSr ? { tax_registration: taxFromSr } : {}),
        ...(vatFromSr ? { vat_registration: vatFromSr } : {}),
      },
    });
  }

  // Readymade (DAC) portal: `client_details` + nested `company_details` (no `new_company`, no `customer_details` — branch uses customer_details).
  if (
    meta.client_details &&
    typeof meta.client_details === 'object' &&
    meta.company_details &&
    typeof meta.company_details === 'object' &&
    !(meta.new_company && typeof meta.new_company === 'object') &&
    !meta.customer_details &&
    (pickStr(meta.formation_type).toLowerCase() === 'readymade' ||
      meta.company_details.existing_company_name !== undefined ||
      meta.company_details.proposed_new_name !== undefined ||
      meta.company_secretary != null)
  ) {
    const yd = meta.client_details || {};
    const ydAddr = yd.address || {};
    const cod = meta.company_details || {};
    const fromStatus = meta.pa_aml_status && typeof meta.pa_aml_status === 'object' ? meta.pa_aml_status : {};
    const pa_aml = {
      ...(meta.pa_aml && typeof meta.pa_aml === 'object' ? meta.pa_aml : {}),
      ...(fromStatus.is_pa_aml_regulated !== undefined || fromStatus.will_provide_aml_documents !== undefined
        ? {
            is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
            will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
          }
        : {}),
    };

    const secTop = meta.secretary && typeof meta.secretary === 'object' ? meta.secretary : {};
    const secIn = meta.company_secretary && typeof meta.company_secretary === 'object' ? meta.company_secretary : {};
    const secretary = {
      ...secIn,
      ...secTop,
      use_cb_secretarial_services:
        secTop.use_cb_secretarial_services ??
        secIn.use_cb_secretarial_services ??
        (pickStr(secTop.name || secIn.name) ? 'Yes' : undefined),
    };

    const directors = Array.isArray(meta.directors) ? meta.directors.map(mapDirectorRow) : [];
    const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders.map(mapShareholderRow) : [];
    const hasCorp = shareholders.some((s) => s && (s.is_corporate === true || s.isCorporate === true));

    const proposed = pickStr(cod.proposed_new_name);
    const existing = pickStr(cod.existing_company_name);
    const companyName =
      (proposed && proposed.toLowerCase() !== 'none' ? proposed : null) ||
      (existing && existing.toLowerCase() !== 'none' ? existing : null) ||
      proposed ||
      existing ||
      pickStr(meta.company_name);

    return attachOrderFormCanonicalFields({
      ...meta,
      company_name: companyName || meta.company_name,
      company_type: meta.company_type,
      contact_name: pickStr(yd.name) || meta.contact_name,
      name: pickStr(yd.name) || meta.name,
      email: pickStr(yd.email) || pickStr(meta.email) || meta.email,
      phone: pickStr(yd.phone) || meta.phone,
      address_line_1: pickStr(ydAddr.street) || meta.address_line_1,
      address_line_2: pickStr(ydAddr.line2) || meta.address_line_2,
      address_city: pickStr(ydAddr.city) || meta.address_city,
      address_state: pickStr(ydAddr.state) || meta.address_state,
      address_zip: pickStr(ydAddr.eircode) || pickStr(ydAddr.zip) || meta.address_zip,
      address_country: pickStr(ydAddr.country) || meta.address_country,
      client_details: {
        ...(typeof meta.client_details === 'object' ? meta.client_details : {}),
        email: pickStr(yd.email),
        name: pickStr(yd.name),
        phone: pickStr(yd.phone),
        firm_name: pickStr(yd.firm_name),
        address: ydAddr,
      },
      pa_aml,
      secretary,
      directors,
      shareholders,
      num_directors: meta.no_of_directors ?? meta.num_directors,
      num_shareholders: meta.no_of_shareholders ?? meta.num_shareholders,
      has_corporate_shareholder: hasCorp,
      ppsn_provided:
        meta.ppsn_provided !== undefined && meta.ppsn_provided !== null && String(meta.ppsn_provided).trim() !== ''
          ? String(meta.ppsn_provided).trim()
          : anyPpsn(directors, shareholders)
            ? 'Yes'
            : 'No',
    });
  }

  const aosSt = String(meta.service_type || '').trim().toLowerCase();
  if (isAdditionalOneOffAosServiceKey(aosSt)) {
    return normalizeAdditionalOneOffAosStandaloneOrderForm(meta, aosSt);
  }

  if (isOngoingStandaloneServiceOrderFormMeta(meta)) {
    const st = String(meta.service_type || '').trim().toLowerCase();
    if (st === 'virtual_office' || isVirtualOfficeStandaloneShape(meta)) {
      return normalizeVirtualOfficeStandaloneOrderForm(meta, st || 'virtual_office');
    }
    if (st === 'mail_scanning') {
      return normalizeMailScanningStandaloneOrderForm(meta, st);
    }
    if (isUkOngoingServiceFormKey(st)) {
      return normalizeUkOngoingStandaloneOrderForm(meta, st);
    }
    if (isBranchOngoingStandaloneShape(meta) && isKnownOngoingServiceFormKey(st)) {
      return normalizeBranchOngoingStandaloneOrderForm(meta, st);
    }
    return normalizeOngoingStandaloneServiceOrderForm(meta, st);
  }

  // Unknown shape; leave as-is (existing behavior).
  return attachOrderFormCanonicalFields({ ...meta });
}

module.exports = {
  normalizeOrderFormMetaJson,
  isStructuredOrderFormV2,
  isUkOrderFormMetaShape,
  isBranchOrderFormMetaShape,
  inferFormationTypeFromMetaShape,
  mapBeneficialOwnerRow,
  listFormationBundleVirtualOfficePackages,
  buildFormationBundleVirtualOfficeLinePayload,
  parseVirtualOfficePackageTier,
};
