const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const clientRepo = require('../../database/repositories/client.repository');
const formationCompanyDataRepo = require('../../database/repositories/formation-company-data.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const { generateClientCode } = require('../leads/client-code.generator');
const logger = require('../../infrastructure/logger/logger');
const { scheduleEnsureAmlProfile } = require('../../queues/aml.queue');
const { isAmlAutomaticSyncEnabled } = require('../../config/aml-hq-credentials');
const clientActivityService = require('./services/client-activity.service');
const { mapFormationToOfficers } = require('./services/client-officers.mapper');
const { mapFormationAddresses } = require('./services/client-formation-details.mapper');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const {
  mapPaOnboardingToApiProfile,
  mapPaOnboardingToClientPortalView,
  isPaClientProfilePayloadShape,
  shouldUsePaClientProfileUpdate,
} = require('../pa-clients/pa-onboarding-client.mapper');
const paOnboardingProfileService = require('../pa-clients/pa-onboarding-profile.service');
const { mapRelianceLetterStatusLabel, mapOnboardingFormStatusLabel } = require('../pa-clients/pa-reliance-letter-status.helper');
const { normalizeOrderFormMetaJson } = require('../order-form-requests/order-form-meta.normalize');
const leadService = require('../leads/lead.service');
const recurringServiceRepo = require('../../database/repositories/recurring-service.repository');
const { parseRecurringServicesListQuery } = require('../recurring-services/recurring-services.query');

function trimOrNull(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s || null;
}

function bodyHas(body, ...keys) {
  if (!body || typeof body !== 'object') return false;
  return keys.some((k) => Object.prototype.hasOwnProperty.call(body, k));
}

function parseClientDateOnly(val) {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = String(ddmmyy[1]).padStart(2, '0');
    const month = String(ddmmyy[2]).padStart(2, '0');
    return `${ddmmyy[3]}-${month}-${day}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Map API body → client repository patch.
 * When `partial` is true (PATCH), only fields present in the body are included.
 */
function mapPayloadToRepoData(body, options = {}) {
  const partial = options.partial === true;
  const b = body && typeof body === 'object' ? body : {};
  const contact = b.contact && typeof b.contact === 'object' ? b.contact : {};
  const address =
    b.registered_address && typeof b.registered_address === 'object'
      ? b.registered_address
      : b.address && typeof b.address === 'object'
        ? b.address
        : {};
  const marketing = b.marketing_preferences && typeof b.marketing_preferences === 'object' ? b.marketing_preferences : {};
  const out = {};

  const include = (present, apply) => {
    if (partial ? present : true) apply();
  };

  include(bodyHas(b, 'company_name', 'companyName'), () => {
    out.companyName = trimOrNull(b.company_name ?? b.companyName);
  });

  include(bodyHas(b, 'company_type', 'companyType'), () => {
    out.companyType = trimOrNull(b.company_type ?? b.companyType);
  });

  include(bodyHas(b, 'industry'), () => {
    out.industry =
      b.industry == null || String(b.industry).trim() === ''
        ? null
        : String(b.industry).trim().slice(0, 255);
  });

  include(bodyHas(b, 'client_type', 'clientType'), () => {
    out.clientType = trimOrNull(b.client_type ?? b.clientType);
  });

  include(bodyHas(b, 'client_source', 'clientSource'), () => {
    out.clientSource = trimOrNull(b.client_source ?? b.clientSource);
  });

  include(bodyHas(b, 'source_website', 'sourceWebsite'), () => {
    out.sourceWebsite = trimOrNull(b.source_website ?? b.sourceWebsite);
  });

  include(
    bodyHas(
      b,
      'company_number',
      'companyNumber',
      'company_no',
      'companyNo',
      'incorporation_number',
      'incorporationNumber'
    ),
    () => {
      out.companyNo = trimOrNull(
        b.company_number ??
          b.companyNumber ??
          b.company_no ??
          b.companyNo ??
          b.incorporation_number ??
          b.incorporationNumber
      );
    }
  );

  include(
    bodyHas(b, 'incorporation_date', 'incorporationDate', 'date_of_incorporation', 'dateOfIncorporation'),
    () => {
      out.dateOfIncorporation = parseClientDateOnly(
        b.incorporation_date ??
          b.incorporationDate ??
          b.date_of_incorporation ??
          b.dateOfIncorporation
      );
    }
  );

  include(bodyHas(b, 'contact_name', 'contactName') || bodyHas(contact, 'name'), () => {
    out.contactName = trimOrNull(contact.name ?? b.contact_name ?? b.contactName);
    out.primaryContactName = out.contactName;
  });

  include(
    bodyHas(b, 'business_email', 'businessEmail', 'email') || bodyHas(contact, 'email'),
    () => {
      out.email = trimOrNull(b.business_email ?? b.businessEmail ?? contact.email ?? b.email);
    }
  );

  include(
    bodyHas(b, 'business_phone', 'businessPhone', 'phone') || bodyHas(contact, 'phone'),
    () => {
      out.phone = trimOrNull(b.business_phone ?? b.businessPhone ?? contact.phone ?? b.phone);
    }
  );

  const addressFromBody =
    bodyHas(b, 'address_line_1', 'addressLine1') ||
    bodyHas(address, 'address_line_1', 'addressLine1');
  const addressFromBody2 =
    bodyHas(b, 'address_line_2', 'addressLine2') ||
    bodyHas(address, 'address_line_2', 'addressLine2');
  const cityFromBody = bodyHas(b, 'city') || bodyHas(address, 'city');
  const postalFromBody = bodyHas(b, 'postal_code', 'postalCode') || bodyHas(address, 'postal_code', 'postalCode');
  const stateFromBody = bodyHas(b, 'state') || bodyHas(address, 'state');
  const countryFromBody = bodyHas(b, 'country') || bodyHas(address, 'country');

  include(addressFromBody, () => {
    out.addressLine1 = trimOrNull(address.address_line_1 ?? address.addressLine1 ?? b.address_line_1 ?? b.addressLine1);
  });
  include(addressFromBody2, () => {
    out.addressLine2 = trimOrNull(address.address_line_2 ?? address.addressLine2 ?? b.address_line_2 ?? b.addressLine2);
  });
  include(cityFromBody, () => {
    out.city = trimOrNull(address.city ?? b.city);
  });
  include(postalFromBody, () => {
    out.postalCode = trimOrNull(address.postal_code ?? address.postalCode ?? b.postal_code ?? b.postalCode);
  });
  include(stateFromBody, () => {
    out.state = trimOrNull(address.state ?? b.state);
  });
  include(countryFromBody, () => {
    out.country = trimOrNull(address.country ?? b.country);
  });

  include(
    bodyHas(marketing, 'consent') || bodyHas(b, 'marketing_consent', 'marketingConsent'),
    () => {
      const raw = marketing.consent ?? b.marketing_consent ?? b.marketingConsent;
      out.marketingConsent = raw === undefined || raw === null ? null : raw === true;
    }
  );

  include(
    bodyHas(marketing, 'opt_out', 'optOut') || bodyHas(b, 'marketing_opt_out', 'marketingOptOut'),
    () => {
      const raw = marketing.opt_out ?? marketing.optOut ?? b.marketing_opt_out ?? b.marketingOptOut;
      out.marketingOptOut = raw === undefined || raw === null ? null : raw === true;
    }
  );

  if (bodyHas(b, 'is_reliance_letter', 'isRelianceLetter')) {
    out.isRelianceLetter = b.is_reliance_letter === true || b.isRelianceLetter === true;
  }

  return out;
}

/** True when CRM client is linked to a `pa_clients` portal account (send-client-login). */
async function enrichClientResponseWithPaPortal(dbClient, base) {
  if (!base) return base;
  const clientId = normalizeId(base.id);
  if (!isValidId(clientId)) {
    return { ...base, has_pa_client_portal: false };
  }
  try {
    const paClient = await paClientRepo.findByClientId(dbClient, clientId);
    return { ...base, has_pa_client_portal: Boolean(paClient) };
  } catch (e) {
    logger.warn('Client PA portal flag enrich failed', { clientId: base.id, err: e?.message });
    return { ...base, has_pa_client_portal: false };
  }
}

/** Same AML snippet as GET /clients/:id (no IDV remote sync). */
async function enrichClientResponseWithPaReliance(dbClient, base, row) {
  if (!base || String(base.client_type || '').trim() !== 'PA Client') {
    return { ...base, relianceLetterStatus: null, onboardingFormStatus: null };
  }

  const clientId = normalizeId(base.id);
  if (!isValidId(clientId)) {
    return { ...base, relianceLetterStatus: null, onboardingFormStatus: null };
  }

  try {
    const paClient = await paClientRepo.findByClientId(dbClient, clientId);
    let relianceDoc = null;
    let onboardingDoc = null;
    if (paClient) {
      relianceDoc = await paClientDocumentRepo.findByPaClientAndType(
        dbClient,
        paClient.id,
        'reliance_letter'
      );
      onboardingDoc = await paClientDocumentRepo.findByPaClientAndType(
        dbClient,
        paClient.id,
        'onboarding_form'
      );
    }

    let enquiryReliance = false;
    const enquiryId = row?.enquiryId ?? row?.enquiry_id ?? null;
    if (enquiryId != null) {
      const enquiry = await enquiryRepo.findById(dbClient, enquiryId);
      enquiryReliance = enquiry?.isRelianceLetter === true;
    }

    const isRelianceLetter = Boolean(relianceDoc) || enquiryReliance;
    const relianceLetterStatus = relianceDoc
      ? mapRelianceLetterStatusLabel(relianceDoc.status)
      : null;
    const onboardingFormStatus = onboardingDoc
      ? mapOnboardingFormStatusLabel(onboardingDoc.status)
      : null;

    return {
      ...base,
      is_reliance_letter: isRelianceLetter,
      relianceLetterStatus,
      onboardingFormStatus,
    };
  } catch (e) {
    logger.warn('Client PA reliance enrich failed', { clientId: base.id, err: e?.message });
    return { ...base, relianceLetterStatus: null, onboardingFormStatus: null };
  }
}

/** PA portal client profile sections (sidebar, client info, address) from onboarding submission. */
async function enrichClientResponseWithPaPortalProfile(dbClient, base) {
  if (!base?.has_pa_client_portal) return base;

  const clientId = normalizeId(base.id);
  if (!isValidId(clientId)) return base;

  try {
    const paClient = await paClientRepo.findByClientId(dbClient, clientId);
    if (!paClient) return base;

    let submission = null;
    if (paClient.leadId) {
      submission = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(
        dbClient,
        paClient.leadId
      );
    }

    const metaJson =
      submission?.metaJson && typeof submission.metaJson === 'object' ? submission.metaJson : {};
    const companiesCount = await paManagedClientRepo.countByPaClientId(dbClient, paClient.id);

    const paOnboarding =
      submission?.metaJson && typeof submission.metaJson === 'object'
        ? mapPaOnboardingToApiProfile(submission.metaJson)
        : null;

    const paClientPortalView = mapPaOnboardingToClientPortalView(metaJson, {
      clientCode: base.client_code,
      companyName: base.company_name,
      contactName: base.contact?.name ?? null,
      clientType: base.client_type,
      industry: base.industry ?? null,
      crmEmail: base.contact?.email ?? null,
      crmPhone: base.contact?.phone ?? null,
      crmAddress: base.address ?? null,
      isActive: base.isActive,
      totalOrders: base.total_orders ?? 0,
      companiesCount,
      isRelianceLetter: base.is_reliance_letter,
      relianceLetterStatus: base.relianceLetterStatus ?? null,
      onboardingFormStatus: base.onboardingFormStatus ?? null,
      onboardingSubmittedAt: submission?.createdAt ?? null,
      clientCreatedAt: base.created_at ?? null,
    });

    return {
      ...base,
      ...(paOnboarding ? { pa_onboarding: paOnboarding } : {}),
      pa_client_portal_view: paClientPortalView,
    };
  } catch (e) {
    logger.warn('Client PA portal profile enrich failed', { clientId: base.id, err: e?.message });
    return base;
  }
}

async function enrichClientResponseWithPaOnboarding(dbClient, base, row) {
  if (!base || !row) return base;
  if (base.has_pa_client_portal) return base;
  if (String(base.client_type || '').trim() !== 'PA Client') return base;

  const clientId = normalizeId(base.id);
  if (!isValidId(clientId)) return base;

  try {
    const paClient = await paClientRepo.findByClientId(dbClient, clientId);
    if (!paClient?.leadId) return base;

    const submission = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(
      dbClient,
      paClient.leadId
    );
    if (!submission?.metaJson || typeof submission.metaJson !== 'object') return base;

    return {
      ...base,
      pa_onboarding: mapPaOnboardingToApiProfile(submission.metaJson),
    };
  } catch (e) {
    logger.warn('Client PA onboarding enrich failed', { clientId: base.id, err: e?.message });
    return base;
  }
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

async function enrichClientResponseWithFormation(dbClient, base, row) {
  if (!base || !row) return base;
  const rawId = base.id;
  const clientId = normalizeId(rawId);
  const emptyOfficers = { directors: [], shareholders: [], beneficial_owners: [] };
  if (!isValidId(clientId)) {
    return { ...base, ...emptyOfficers, ...formationAddressDefaults(base) };
  }
  try {
    const formation = await formationCompanyDataRepo.findLatestForCrmClient(
      dbClient,
      clientId,
      row.enquiryId ?? null
    );
    if (!formation) {
      return { ...base, ...emptyOfficers, ...formationAddressDefaults(base) };
    }

    const officers = mapFormationToOfficers(formation);
    let derivedFlags =
      formation.derivedFlags && typeof formation.derivedFlags === 'object'
        ? formation.derivedFlags
        : {};

    const needsAddressFallback =
      !derivedFlags.trading_address &&
      !derivedFlags.central_admin_address &&
      !derivedFlags.registered_office;
    if (needsAddressFallback && formation.leadId) {
      const submission =
        (await orderFormSubmissionRepo.findLatestByLead(dbClient, formation.leadId, 'company')) ||
        (await orderFormSubmissionRepo.findLatestByLead(dbClient, formation.leadId));
      if (submission?.metaJson && typeof submission.metaJson === 'object') {
        const normalized = normalizeOrderFormMetaJson(submission.metaJson);
        derivedFlags = {
          ...derivedFlags,
          registered_office: normalized.registered_office ?? derivedFlags.registered_office,
          trading_address: normalized.trading_address ?? derivedFlags.trading_address,
          central_admin_address:
            normalized.central_admin_address ?? derivedFlags.central_admin_address,
        };
      }
    }

    const formationDetails = mapFormationAddresses(
      { ...formation, derivedFlags },
      base.address
    );

    const registeredAddress = formationDetails.registered_address;
    const hasRegisteredFromFormation = Boolean(
      registeredAddress &&
        (registeredAddress.address_line_1 ||
          registeredAddress.city ||
          registeredAddress.country)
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
  } catch (e) {
    logger.warn('Client formation enrich failed', { clientId, err: e?.message });
    return { ...base, ...emptyOfficers, ...formationAddressDefaults(base) };
  }
}

function mapClientToResponse(client) {
  if (!client) return null;
  return {
    id: client.id,
    client_code: client.clientCode,
    company_name: client.companyName,
    company_type: client.companyType,
    industry: client.industry ?? null,
    client_type: client.clientType,
    client_source: client.clientSource,
    source_website: client.sourceWebsite ?? null,
    is_reliance_letter: client.isRelianceLetter === true,
    client_aml_identity_locked: client.clientAmlIdentityLocked === true,
    registered_company_name_locked: client.registeredCompanyNameLocked === true,
    contact: {
      name: client.contactName,
      email: client.email,
      phone: client.phone,
    },
    address: {
      address_line_1: client.address?.addressLine1 ?? null,
      address_line_2: client.address?.addressLine2 ?? null,
      city: client.address?.city ?? null,
      postal_code: client.address?.postalCode ?? null,
      state: client.address?.state ?? null,
      country: client.address?.country ?? null,
    },
    marketing_preferences: {
      consent: client.marketingPreferences?.consent ?? null,
      opt_out: client.marketingPreferences?.optOut ?? null,
    },
    total_orders: client.totalOrders ?? 0,
    company_no: client.companyNo ?? null,
    date_of_incorporation: client.dateOfIncorporation ?? null,
    isActive: client.isActive === true,
    created_at: client.createdAt,
    updated_at: client.updatedAt,
  };
}

async function enrichClientResponseWithIncorporation(dbClient, base, row) {
  if (!base || !row) return base;
  const clientId = normalizeId(row.id);
  if (!clientId || !isValidId(clientId)) return base;
  try {
    const hasStoredNo = base.company_no != null && String(base.company_no).trim() !== '';
    const hasStoredDate = base.date_of_incorporation != null && String(base.date_of_incorporation).trim() !== '';
    if (hasStoredNo && hasStoredDate) return base;

    const inc = await orderServiceRepo.findLatestIncorporationByClientId(dbClient, clientId);
    return {
      ...base,
      company_no: hasStoredNo ? base.company_no : inc?.companyNo ?? null,
      date_of_incorporation: hasStoredDate ? base.date_of_incorporation : inc?.dateOfIncorporation ?? null,
    };
  } catch (e) {
    logger.warn('Client incorporation enrich failed', { clientId, err: e?.message });
    return base;
  }
}

async function enrichClientResponseWithSourceWebsite(dbClient, base, row) {
  if (!base || !row) return base;
  if (base.source_website != null && String(base.source_website).trim() !== '') return base;
  const enquiryId = row.enquiryId ?? row.enquiry_id ?? null;
  if (enquiryId == null) return base;
  try {
    const enquiry = await enquiryRepo.findById(dbClient, enquiryId);
    return {
      ...base,
      source_website: enquiry?.sourceWebsite ?? null,
    };
  } catch (e) {
    logger.warn('Client source website enrich failed', { clientId: base.id, err: e?.message });
    return base;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + 'T00:00:00.000Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
function resolveKpiDateRange(period, startDateParam, endDateParam) {
  const now = new Date();
  let startDate;
  let endDate;
  if (period === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (period === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (period === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      return {
        error: 'start_date and end_date are required for custom_date (YYYY-MM-DD)',
      };
    }
    if (startDate > endDate) return { error: 'start_date must be before or equal to end_date' };
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return { error: 'period must be this_month, this_year, or custom_date' };
  }
  return { startDate, endDate };
}

async function createManual(body, options = {}) {
  const performedBy = options.performedByUserId ?? options.performed_by_user_id ?? null;
  const client = await pool.connect();
  try {
    const clientCode = await generateClientCode(client);
    const saved = await clientRepo.create(client, {
      clientCode,
      ...mapPayloadToRepoData(body),
    });
    await clientActivityService.logClientActivity(
      saved.id,
      {
        activityType: 'client_created',
        itemKind: 'system',
        referenceCode: saved.clientCode || 'System',
        title: 'Client created',
        description: saved.companyName || saved.primaryContactName || saved.clientCode || null,
        performedBy: performedBy ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        metadata: {
          clientCode: saved.clientCode ?? null,
          source: 'manual',
        },
      },
      client
    );
    const response = mapClientToResponse(saved);
    if (isAmlAutomaticSyncEnabled()) {
      scheduleEnsureAmlProfile(saved.id, {}, logger);
    }
    return response;
  } finally {
    client.release();
  }
}

async function getById(id) {
  const client = await pool.connect();
  try {
    const row = await clientRepo.findById(client, id);
    const base = mapClientToResponse(row);
    if (!base) return null;
    const withPaPortal = await enrichClientResponseWithPaPortal(client, base);
    const withSourceWebsite = await enrichClientResponseWithSourceWebsite(client, withPaPortal, row);
    const withIncorporation = await enrichClientResponseWithIncorporation(client, withSourceWebsite, row);
    const withFormation = await enrichClientResponseWithFormation(client, withIncorporation, row);
    const withPaReliance = await enrichClientResponseWithPaReliance(client, withFormation, row);
    const withPaPortalProfile = await enrichClientResponseWithPaPortalProfile(client, withPaReliance);
    const withPaOnboarding = await enrichClientResponseWithPaOnboarding(
      client,
      withPaPortalProfile,
      row
    );
    return withPaOnboarding;
  } finally {
    client.release();
  }
}

async function list(pagination = {}) {
  const client = await pool.connect();
  try {
    const result = await clientRepo.list(client, pagination);
    const mapped = result.rows.map(mapClientToResponse);
    return {
      clients: mapped,
      meta: {
        total: result.total,
        page: pagination.page || 1,
        limit: pagination.limit || 20,
        total_pages: Math.ceil(result.total / (pagination.limit || 20)),
      },
    };
  } finally {
    client.release();
  }
}

async function search(searchTerm, filters = {}, pagination = {}) {
  const client = await pool.connect();
  try {
    const result = await clientRepo.search(client, searchTerm, filters, pagination);
    const clients = await Promise.all(
      result.rows.map(async (row) => {
        const base = mapClientToResponse(row);
        const withPaReliance = await enrichClientResponseWithPaReliance(client, base, row);
        return withPaReliance;
      })
    );
    return {
      clients,
      meta: {
        total: result.total,
        page: pagination.page || 1,
        limit: pagination.limit || 20,
        total_pages: Math.ceil(result.total / (pagination.limit || 20)),
      },
    };
  } finally {
    client.release();
  }
}

function mapClientCompactRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    client_code: row.client_code ?? null,
    company_name: row.company_name ?? null,
    contact: {
      name: row.contact_name ?? row.primary_contact_name ?? null,
      email: row.email ?? null,
    },
  };
}

async function searchCompact(searchTerm, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));

  const client = await pool.connect();
  try {
    const result = await clientRepo.searchCompact(client, searchTerm, { page, limit });
    return {
      clients: result.rows.map(mapClientCompactRow),
      meta: {
        total: result.total,
        page,
        limit,
        total_pages: Math.ceil(result.total / limit) || 0,
      },
    };
  } finally {
    client.release();
  }
}

async function getClientKpi(period, startDateParam, endDateParam) {
  const resolved = resolveKpiDateRange(period, startDateParam, endDateParam);
  if (resolved.error) {
    const err = new Error(resolved.error);
    err.statusCode = 400;
    throw err;
  }
  const { startDate, endDate } = resolved;
  const client = await pool.connect();
  try {
    const counts = await clientRepo.getKpiCounts(client, startDate, endDate);
    const numberOfDays = Math.round((startOfDay(endDate) - startDate) / DAY_MS) + 1;
    return {
      totalClients: counts.totalClients || 0,
      oneOffClients: counts.oneOffClients || 0,
      ongoingClients: counts.ongoingClients || 0,
      paClients: counts.paClients || 0,
      numberOfDays,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
    };
  } finally {
    client.release();
  }
}

async function getActivitiesForSection(clientId) {
  return clientActivityService.getActivitiesForSection(clientId);
}

async function listAssociatedLeads(clientId) {
  return leadService.listAssociatedLeadsForClient(clientId);
}

async function update(clientId, body) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await clientRepo.findById(client, clientId);
    if (!existing) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }

    const paClient = await paClientRepo.findByClientId(client, clientId);
    const usePaProfile = shouldUsePaClientProfileUpdate(existing, paClient, body || {});

    if (usePaProfile) {
      await paOnboardingProfileService.updatePaClientCrmProfile(client, {
        crmClientId: clientId,
        paClient,
        body: body || {},
      });
    } else {
      const patch = mapPayloadToRepoData(body, { partial: true });
      if (Object.keys(patch).length === 0) {
        const err = new Error('No valid fields to update');
        err.statusCode = 400;
        throw err;
      }
      await clientRepo.update(client, clientId, patch);
      if (patch.sourceWebsite !== undefined && existing.enquiryId != null) {
        await client.query(
          `UPDATE enquiries SET source_website = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [existing.enquiryId, patch.sourceWebsite]
        );
      }
    }

    await client.query('COMMIT');
    return getById(clientId);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Sets CRM `clients.company_name`, locks it from order-form / generic client name updates,
 * and syncs `enquiries.company_name` when the client is linked to an enquiry.
 */
async function updateRegisteredCompanyName(clientId, body, options = {}) {
  const performedBy = options.performedByUserId ?? options.performed_by_user_id ?? null;
  const b = body && typeof body === 'object' ? body : {};
  const raw =
    b.registered_company_name ??
    b.company_name ??
    b.registeredCompanyName ??
    b.companyName ??
    null;
  const trimmed = raw != null ? String(raw).trim() : '';
  if (!trimmed) {
    const err = new Error('registered_company_name (or company_name) is required');
    err.statusCode = 400;
    throw err;
  }
  const nameForDb = trimmed.slice(0, 255);

  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const existing = await clientRepo.findById(db, clientId);
    if (!existing) {
      await db.query('ROLLBACK');
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const previousName = existing.companyName ?? null;
    await clientRepo.setRegisteredCompanyNameAndLock(db, clientId, nameForDb);
    if (existing.enquiryId != null) {
      await db.query(
        `UPDATE enquiries SET company_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [existing.enquiryId, nameForDb]
      );
    }
    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'registered_company_name',
        itemKind: 'system',
        referenceCode: existing.clientCode || 'Client',
        title: 'Registered company name set',
        description: nameForDb,
        performedBy: performedBy ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        oldValue: previousName,
        newValue: nameForDb,
        metadata: { enquiryId: existing.enquiryId ?? null, source: 'registered_company_name_api' },
      },
      db
    );
    await db.query('COMMIT');
  } catch (e) {
    try {
      await db.query('ROLLBACK');
    } catch (_) {
      /* ignore */
    }
    throw e;
  } finally {
    db.release();
  }

  return getById(clientId);
}

async function listRecurringServices(clientId, query = {}) {
  const id = normalizeId(clientId);
  if (!id || Number.isNaN(id)) {
    const err = new Error('Invalid client_id');
    err.statusCode = 400;
    throw err;
  }
  const parsed = parseRecurringServicesListQuery(query);
  const wantsPagination = query.page != null || query.limit != null;
  const filters = { ...parsed, clientId: id };
  if (!wantsPagination) {
    filters.limit = 0;
  } else if (!filters.limit || filters.limit <= 0) {
    filters.limit = 50;
  }

  const client = await pool.connect();
  try {
    const existing = await clientRepo.findById(client, id);
    if (!existing) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const result = await recurringServiceRepo.listEnriched(client, filters);
    if (!wantsPagination) {
      return { items: result.items };
    }
    const lim = result.limit || 50;
    const totalPages = lim > 0 ? Math.max(1, Math.ceil(result.total / lim)) : 1;
    return {
      items: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages,
    };
  } finally {
    client.release();
  }
}

module.exports = {
  createManual,
  getById,
  list,
  search,
  searchCompact,
  getClientKpi,
  getActivitiesForSection,
  listAssociatedLeads,
  listRecurringServices,
  update,
  updateRegisteredCompanyName,
};
