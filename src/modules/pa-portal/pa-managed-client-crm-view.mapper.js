const { extractManagedClientFromMeta, getPathValue } = require('./pa-portal-pipeline.helper');
const { normalizeOrderFormMetaJson } = require('../order-form-requests/order-form-meta.normalize');
const { mapFormationToOfficers } = require('../clients/services/client-officers.mapper');
const { mapFormationAddresses } = require('../clients/services/client-formation-details.mapper');

function pickStr(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s || null;
}

function defaultAmlPayload() {
  return { amlStatusLabel: null, riskLevel: null, nextReviewDate: null };
}

function buildAddressFromNormalized(norm) {
  if (!norm || typeof norm !== 'object') {
    return {
      address_line_1: null,
      address_line_2: null,
      city: null,
      state: null,
      postal_code: null,
      country: null,
    };
  }
  return {
    address_line_1: pickStr(norm.address_line_1) ?? pickStr(norm.address_street) ?? null,
    address_line_2: pickStr(norm.address_line_2) ?? null,
    city: pickStr(norm.address_city ?? norm.city) ?? null,
    state: pickStr(norm.address_state ?? norm.state) ?? null,
    postal_code: pickStr(norm.address_zip ?? norm.postal_code) ?? null,
    country: pickStr(norm.address_country ?? norm.country) ?? null,
  };
}

function formationFromNormalizedMeta(norm) {
  if (!norm || typeof norm !== 'object') return null;
  return {
    directors: norm.directors,
    shareholders: norm.shareholders,
    beneficialOwners: norm.beneficial_owners ?? norm.beneficialOwners,
    derivedFlags: {
      registered_office: norm.registered_office,
      trading_address: norm.trading_address,
      central_admin_address: norm.central_admin_address,
      company_objects: norm.company_objects,
    },
    companyName: norm.company_name,
    companyType: norm.company_type,
    clientType: norm.client_type,
  };
}

function formationAddressDefaults(base) {
  return {
    registered_address: base?.address ?? null,
    trading_address: null,
    central_admin_address: null,
    registered_office_provider: null,
    company_objects: null,
  };
}

/**
 * CRM GET /clients/:id-shaped payload for a PA managed client (standard client profile, not PA portal).
 */
function mapManagedClientToCrmClientView(managedClient, metaJson, formationRow = null) {
  const mc = managedClient || {};
  const rawMeta = metaJson && typeof metaJson === 'object' ? metaJson : null;
  const norm = rawMeta ? normalizeOrderFormMetaJson(rawMeta) : null;
  const profile = extractManagedClientFromMeta(norm || rawMeta || {});

  const companyName =
    pickStr(profile.companyName) ||
    pickStr(mc.companyName) ||
    pickStr(norm?.company_name) ||
    pickStr(rawMeta?.company_name);
  const contactName =
    pickStr(
      getPathValue(norm || rawMeta, [
        'contact_name',
        'client_details.name',
        'your_details.name',
        'customer_details.name',
      ])
    ) || pickStr(profile.displayName);

  const baseAddress = buildAddressFromNormalized(norm || rawMeta || {});

  const base = {
    id: mc.id,
    client_code: mc.clientCode ?? null,
    company_name: companyName,
    company_type: pickStr(norm?.company_type) ?? pickStr(rawMeta?.company_type) ?? null,
    client_type: pickStr(norm?.client_type) ?? pickStr(rawMeta?.client_type) ?? 'Standard Client',
    client_source:
      pickStr(norm?.client_source) ??
      pickStr(norm?.referral_source) ??
      pickStr(rawMeta?.client_source) ??
      null,
    is_reliance_letter: false,
    client_aml_identity_locked: true,
    registered_company_name_locked: false,
    contact: {
      name: contactName,
      email: pickStr(profile.email) || pickStr(mc.email) || null,
      phone: pickStr(profile.phone) || pickStr(mc.phone) || null,
    },
    address: baseAddress,
    marketing_preferences: { consent: null, opt_out: null },
    total_orders: mc.orderCount != null ? Number(mc.orderCount) : 0,
    company_no:
      pickStr(norm?.company_registration_number) ??
      pickStr(norm?.company_number) ??
      pickStr(norm?.registration_number) ??
      null,
    date_of_incorporation:
      pickStr(norm?.company_incorporation_date) ?? pickStr(norm?.date_of_incorporation) ?? null,
    isActive: mc.isActive !== false,
    created_at: mc.createdAt,
    updated_at: mc.updatedAt ?? null,
    has_pa_client_portal: false,
    relianceLetterStatus: null,
    aml: defaultAmlPayload(),
  };

  const emptyOfficers = { directors: [], shareholders: [], beneficial_owners: [] };
  let formation = formationRow;
  if (!formation && norm) {
    formation = formationFromNormalizedMeta(norm);
  }

  if (!formation) {
    return {
      ...base,
      ...emptyOfficers,
      ...formationAddressDefaults(base),
    };
  }

  const officers = mapFormationToOfficers(formation);
  const formationDetails = mapFormationAddresses(formation, base.address);
  const registeredAddress = formationDetails.registered_address;
  const hasRegisteredFromFormation = Boolean(
    registeredAddress &&
      (registeredAddress.address_line_1 || registeredAddress.city || registeredAddress.country)
  );

  return {
    ...base,
    ...officers,
    address: hasRegisteredFromFormation ? registeredAddress : base.address,
    registered_address: hasRegisteredFromFormation ? registeredAddress : base.address,
    trading_address: formationDetails.trading_address,
    central_admin_address: formationDetails.central_admin_address,
    registered_office_provider: formationDetails.registered_office_provider,
    company_objects: formationDetails.company_objects,
  };
}

module.exports = {
  mapManagedClientToCrmClientView,
};
