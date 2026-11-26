function cleanOnboardingValue(value) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || text.toLowerCase() === 'none') return null;
  return text;
}

function readPractice(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return {};
  const pd = metaJson.practice_details;
  return pd && typeof pd === 'object' ? pd : {};
}

function readDeclaration(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return {};
  const dec = metaJson.declaration;
  return dec && typeof dec === 'object' ? dec : {};
}

function readAddress(metaJson) {
  const pd = readPractice(metaJson);
  const addr = pd.full_address;
  return addr && typeof addr === 'object' ? addr : {};
}

/**
 * Map PA onboarding submission meta_json → CRM clients table patch.
 * Email is intentionally omitted — CRM client email stays on the lead email at conversion.
 */
function mapPaOnboardingToCrmClientPatch(metaJson) {
  const practice = readPractice(metaJson);
  const declaration = readDeclaration(metaJson);
  const address = readAddress(metaJson);

  const companyName =
    cleanOnboardingValue(practice.practice_name) ||
    cleanOnboardingValue(declaration.firm);
  const contactName =
    cleanOnboardingValue(practice.main_business_contact) ||
    cleanOnboardingValue(declaration.print_name);

  const patch = {};
  if (companyName) patch.companyName = companyName;
  if (contactName) {
    patch.contactName = contactName;
    patch.primaryContactName = contactName;
  }
  const phone = cleanOnboardingValue(practice.phone);
  if (phone) patch.phone = phone;

  const addressLine1 = cleanOnboardingValue(address.street);
  const addressLine2 = cleanOnboardingValue(address.line2);
  const city = cleanOnboardingValue(address.city);
  const state = cleanOnboardingValue(address.state);
  const postalCode = cleanOnboardingValue(address.zip);
  const country = cleanOnboardingValue(address.country);

  if (addressLine1) patch.addressLine1 = addressLine1;
  if (addressLine2) patch.addressLine2 = addressLine2;
  if (city) patch.city = city;
  if (state) patch.state = state;
  if (postalCode) patch.postalCode = postalCode;
  if (country) patch.country = country;

  return patch;
}

function mapPaOnboardingToPaClientPatch(metaJson) {
  const practice = readPractice(metaJson);
  const declaration = readDeclaration(metaJson);

  const firmName =
    cleanOnboardingValue(practice.practice_name) ||
    cleanOnboardingValue(declaration.firm);
  const contactName =
    cleanOnboardingValue(practice.main_business_contact) ||
    cleanOnboardingValue(declaration.print_name);
  const phone = cleanOnboardingValue(practice.phone);

  const patch = {};
  if (firmName) patch.firmName = firmName;
  if (contactName) patch.contactName = contactName;
  if (phone) patch.phone = phone;
  return patch;
}

/**
 * Extended PA onboarding fields for GET /clients/:id enrichment.
 */
function mapPaOnboardingToApiProfile(metaJson) {
  const practice = readPractice(metaJson);
  const declaration = readDeclaration(metaJson);
  const address = readAddress(metaJson);

  return {
    form_type: cleanOnboardingValue(metaJson.form_type) || 'pa_onboarding',
    practice_details: {
      practice_name: cleanOnboardingValue(practice.practice_name),
      registration_number: cleanOnboardingValue(practice.registration_number),
      main_business_contact: cleanOnboardingValue(practice.main_business_contact),
      full_address: {
        street: cleanOnboardingValue(address.street),
        line2: cleanOnboardingValue(address.line2),
        city: cleanOnboardingValue(address.city),
        state: cleanOnboardingValue(address.state),
        zip: cleanOnboardingValue(address.zip),
        country: cleanOnboardingValue(address.country),
      },
      phone: cleanOnboardingValue(practice.phone),
      email: cleanOnboardingValue(practice.email),
      fax: cleanOnboardingValue(practice.fax),
      number_of_employees: cleanOnboardingValue(practice.number_of_employees),
      years_in_business: cleanOnboardingValue(practice.years_in_business),
      professional_body: cleanOnboardingValue(practice.professional_body),
    },
    declaration: {
      signature: cleanOnboardingValue(declaration.signature),
      date: cleanOnboardingValue(declaration.date),
      print_name: cleanOnboardingValue(declaration.print_name),
      firm: cleanOnboardingValue(declaration.firm),
      position_in_company: cleanOnboardingValue(declaration.position_in_company),
    },
  };
}

function hasPaOnboardingShape(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return false;
  if (String(metaJson.form_type || '').trim().toLowerCase() === 'pa_onboarding') return true;
  return Boolean(metaJson.practice_details && typeof metaJson.practice_details === 'object');
}

function formatPaClientTypeLabel(clientType) {
  const t = String(clientType || '').trim();
  if (t === 'PA Client') return 'Professional Advisor';
  return t || null;
}

function formatActiveStatusLabel(isActive) {
  return isActive === true ? 'Active' : 'Inactive';
}

function formatRelianceLetterYesNo(isRelianceLetter) {
  return isRelianceLetter === true ? 'Yes' : 'No';
}

function readCommunicationPreference(metaJson, practice, { crmEmail, crmPhone, businessEmail, businessPhone }) {
  if (!metaJson || typeof metaJson !== 'object') metaJson = {};
  const candidates = [
    metaJson.communication_preference,
    metaJson.preferred_communication,
    practice?.communication_preference,
    practice?.preferred_communication,
    metaJson.client_preferences?.communication_preference,
    metaJson.client_preferences?.preferred_communication,
  ];
  for (const c of candidates) {
    const v = cleanOnboardingValue(c);
    if (v) return v;
  }
  const hasEmail = Boolean(businessEmail || crmEmail);
  const hasPhone = Boolean(businessPhone || crmPhone);
  if (hasEmail && hasPhone) return 'Email / Phone';
  if (hasEmail) return 'Email';
  if (hasPhone) return 'Phone';
  return null;
}

function pickClientSinceDate(metaJson, clientCreatedAt) {
  const declaration = readDeclaration(metaJson);
  const fromDeclaration = cleanOnboardingValue(declaration.date);
  if (fromDeclaration) return fromDeclaration;
  if (clientCreatedAt) return clientCreatedAt;
  return null;
}

/**
 * CRM client profile sections when `has_pa_client_portal` is true (Professional Advisor UI).
 * Values prefer PA onboarding submission; CRM fields are used as fallbacks.
 */
function mapPaOnboardingToClientPortalView(metaJson, context = {}) {
  const practice = readPractice(metaJson);
  const declaration = readDeclaration(metaJson);
  const address = readAddress(metaJson);

  const clientFirmName =
    cleanOnboardingValue(practice.practice_name) ||
    cleanOnboardingValue(declaration.firm) ||
    context.companyName ||
    null;
  const contactPersonName =
    cleanOnboardingValue(practice.main_business_contact) ||
    cleanOnboardingValue(declaration.print_name) ||
    context.contactName ||
    null;
  const businessEmail = cleanOnboardingValue(practice.email);
  const businessPhone = cleanOnboardingValue(practice.phone);
  const fax = cleanOnboardingValue(practice.fax);
  const crmEmail = context.crmEmail ?? null;
  const crmPhone = context.crmPhone ?? null;
  const clientTypeLabel = formatPaClientTypeLabel(context.clientType);
  const statusLabel = formatActiveStatusLabel(context.isActive);
  const relianceLetterLabel = formatRelianceLetterYesNo(context.isRelianceLetter);
  const companiesCount = context.companiesCount ?? 0;
  const totalOrders = context.totalOrders ?? 0;
  const onboardingDate = context.onboardingSubmittedAt ?? null;
  const clientSince = pickClientSinceDate(metaJson, context.clientCreatedAt);
  const registrationNumber = cleanOnboardingValue(practice.registration_number);
  const communicationPreference = readCommunicationPreference(metaJson, practice, {
    crmEmail,
    crmPhone,
    businessEmail,
    businessPhone,
  });

  const addressLine1 =
    cleanOnboardingValue(address.street) || context.crmAddress?.address_line_1 || null;
  const addressLine2 =
    cleanOnboardingValue(address.line2) || context.crmAddress?.address_line_2 || null;
  const city = cleanOnboardingValue(address.city) || context.crmAddress?.city || null;
  const state = cleanOnboardingValue(address.state) || context.crmAddress?.state || null;
  const postalCode = cleanOnboardingValue(address.zip) || context.crmAddress?.postal_code || null;
  const country = cleanOnboardingValue(address.country) || context.crmAddress?.country || null;
  const countryOfOperation =
    cleanOnboardingValue(practice.country_of_operation) ||
    cleanOnboardingValue(metaJson?.country_of_operation) ||
    country;

  return {
    sidebar: {
      client_code: context.clientCode ?? null,
      client_firm_name: clientFirmName,
      client_type: clientTypeLabel,
      primary_email: crmEmail,
      primary_phone: crmPhone || businessPhone,
      client_status: statusLabel,
      onboarding_date: onboardingDate,
      companies_count: companiesCount,
      reliance_letter: relianceLetterLabel,
      reliance_letter_status: context.relianceLetterStatus ?? null,
      onboarding_form_status: context.onboardingFormStatus ?? null,
      total_orders: totalOrders,
    },
    client_information: {
      client_name: contactPersonName,
      client_type: clientTypeLabel,
      business_email: businessEmail,
      business_phone: businessPhone,
      registration_license_number: registrationNumber,
      fax,
      industry: context.industry ?? cleanOnboardingValue(practice.industry) ?? null,
      reliance_letter: relianceLetterLabel,
      total_companies_linked: companiesCount,
      client_status: statusLabel,
      communication_preference: communicationPreference,
      client_since: clientSince,
    },
    registered_address: {
      address_line_1: addressLine1,
      address_line_2: addressLine2,
      city,
      state,
      postal_code: postalCode,
      country,
      country_of_operation: countryOfOperation,
    },
  };
}

function bodyHas(body, ...keys) {
  if (!body || typeof body !== 'object') return false;
  return keys.some((k) => Object.prototype.hasOwnProperty.call(body, k));
}

function trimOrNull(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const s = String(value).trim();
  return s || null;
}

function parsePaClientStatus(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'active') return true;
  if (s === 'inactive') return false;
  return null;
}

/**
 * Detect PA Client Profile edit payload (CRM Professional Advisor UI).
 */
function isPaClientProfilePayloadShape(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.profile_view === 'pa_client' || b.profileView === 'pa_client' || b.pa_client_profile === true) {
    return true;
  }
  if (b.profile_view === 'standard' || b.profileView === 'standard') return false;
  const paKeys = [
    'client_name',
    'clientName',
    'registration_license_number',
    'registrationLicenseNumber',
    'communication_preference',
    'communicationPreference',
    'country_of_operation',
    'countryOfOperation',
    'fax',
    'client_status',
    'clientStatus',
  ];
  if (paKeys.some((k) => bodyHas(b, k))) return true;
  const ra = b.registered_address;
  return Boolean(ra && typeof ra === 'object' && bodyHas(ra, 'country_of_operation', 'countryOfOperation'));
}

function shouldUsePaClientProfileUpdate(existingClient, paClient, body) {
  if (String(existingClient?.clientType || '').trim() !== 'PA Client') return false;
  if (!paClient) return false;
  if (body?.profile_view === 'standard' || body?.profileView === 'standard') return false;
  return isPaClientProfilePayloadShape(body);
}

/**
 * Merge PA Client Profile PATCH body into onboarding meta_json.
 */
function applyPaClientProfileBodyToMetaJson(metaJson, body) {
  const b = body && typeof body === 'object' ? body : {};
  const ra =
    b.registered_address && typeof b.registered_address === 'object' ? b.registered_address : b;
  const next =
    metaJson && typeof metaJson === 'object'
      ? JSON.parse(JSON.stringify(metaJson))
      : { form_type: 'pa_onboarding' };

  if (!next.practice_details || typeof next.practice_details !== 'object') {
    next.practice_details = {};
  }
  if (!next.practice_details.full_address || typeof next.practice_details.full_address !== 'object') {
    next.practice_details.full_address = {};
  }
  if (!next.declaration || typeof next.declaration !== 'object') {
    next.declaration = {};
  }

  const pd = next.practice_details;
  const addr = pd.full_address;

  if (bodyHas(b, 'client_name', 'clientName')) {
    const v = trimOrNull(b.client_name ?? b.clientName);
    pd.main_business_contact = v;
    next.declaration.print_name = v;
  }
  if (bodyHas(b, 'business_phone', 'businessPhone', 'phone')) {
    pd.phone = trimOrNull(b.business_phone ?? b.businessPhone ?? b.phone);
  }
  if (bodyHas(b, 'registration_license_number', 'registrationLicenseNumber', 'registration_number', 'registrationNumber')) {
    pd.registration_number = trimOrNull(
      b.registration_license_number ??
        b.registrationLicenseNumber ??
        b.registration_number ??
        b.registrationNumber
    );
  }
  if (bodyHas(b, 'fax')) pd.fax = trimOrNull(b.fax);
  if (bodyHas(b, 'industry')) pd.industry = trimOrNull(b.industry);
  if (bodyHas(b, 'communication_preference', 'communicationPreference')) {
    next.communication_preference = trimOrNull(
      b.communication_preference ?? b.communicationPreference
    );
  }
  if (bodyHas(ra, 'country_of_operation', 'countryOfOperation') || bodyHas(b, 'country_of_operation', 'countryOfOperation')) {
    const v = trimOrNull(
      ra.country_of_operation ?? ra.countryOfOperation ?? b.country_of_operation ?? b.countryOfOperation
    );
    pd.country_of_operation = v;
    next.country_of_operation = v;
  }

  const addressMap = [
    ['address_line_1', 'addressLine1', 'street'],
    ['address_line_2', 'addressLine2', 'line2'],
    ['city', 'city', 'city'],
    ['state', 'state', 'state'],
    ['postal_code', 'postalCode', 'zip'],
    ['country', 'country', 'country'],
  ];
  for (const [flatKey, camelKey, metaKey] of addressMap) {
    if (bodyHas(ra, flatKey, camelKey) || bodyHas(b, flatKey, camelKey)) {
      addr[metaKey] = trimOrNull(ra[flatKey] ?? ra[camelKey] ?? b[flatKey] ?? b[camelKey]);
    }
  }

  return next;
}

/**
 * Map PA Client Profile PATCH → CRM client / PA portal / meta_json patches.
 */
function mapPaClientProfilePayloadToPatches(body) {
  const b = body && typeof body === 'object' ? body : {};
  const ra =
    b.registered_address && typeof b.registered_address === 'object' ? b.registered_address : b;
  const client = {};
  const paClient = {};
  let hasClient = false;
  let hasPaClient = false;

  const markClient = (key, val) => {
    client[key] = val;
    hasClient = true;
  };
  const markPa = (key, val) => {
    paClient[key] = val;
    hasPaClient = true;
  };

  if (bodyHas(b, 'client_name', 'clientName')) {
    const v = trimOrNull(b.client_name ?? b.clientName);
    markClient('contactName', v);
    markClient('primaryContactName', v);
    markPa('contactName', v);
  }
  if (bodyHas(b, 'business_phone', 'businessPhone', 'phone')) {
    const v = trimOrNull(b.business_phone ?? b.businessPhone ?? b.phone);
    markClient('phone', v);
    markPa('phone', v);
  }
  if (bodyHas(b, 'industry')) markClient('industry', trimOrNull(b.industry));
  if (bodyHas(b, 'client_status', 'clientStatus', 'is_active', 'isActive')) {
    const active = parsePaClientStatus(
      b.client_status ?? b.clientStatus ?? b.is_active ?? b.isActive
    );
    if (active !== null && active !== undefined) markClient('isActive', active);
  }

  const addressFields = [
    ['addressLine1', 'address_line_1', 'addressLine1'],
    ['addressLine2', 'address_line_2', 'addressLine2'],
    ['city', 'city', 'city'],
    ['state', 'state', 'state'],
    ['postalCode', 'postal_code', 'postalCode'],
    ['country', 'country', 'country'],
  ];
  for (const [repoKey, flatKey, camelKey] of addressFields) {
    if (bodyHas(ra, flatKey, camelKey) || bodyHas(b, flatKey, camelKey)) {
      markClient(repoKey, trimOrNull(ra[flatKey] ?? ra[camelKey] ?? b[flatKey] ?? b[camelKey]));
    }
  }

  return { client, paClient, hasClient, hasPaClient };
}

module.exports = {
  cleanOnboardingValue,
  mapPaOnboardingToCrmClientPatch,
  mapPaOnboardingToPaClientPatch,
  mapPaOnboardingToApiProfile,
  mapPaOnboardingToClientPortalView,
  hasPaOnboardingShape,
  isPaClientProfilePayloadShape,
  shouldUsePaClientProfileUpdate,
  applyPaClientProfileBodyToMetaJson,
  mapPaClientProfilePayloadToPatches,
};
