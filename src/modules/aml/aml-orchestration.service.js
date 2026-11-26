const {
  normalizeId,
  normalizeIds,
  normalizeAmlHqNumericId,
  parseOptionalId,
  parseRouteId,
  requireId,
  idKey,
  isValidId,
  isPresentId,
  sameId,
  sameAmlHqNumericId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const amlService = require('../../integrations/aml/aml.service');
const clientRepo = require('../../database/repositories/client.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const orderFormRevisionHistoryRepo = require('../../database/repositories/order-form-revision-history.repository');
const amlProfileRepo = require('../../database/repositories/aml-profile.repository');
const amlPartyRepo = require('../../database/repositories/aml-party.repository');
const amlIdvSessionRepo = require('../../database/repositories/aml-idv-session.repository');
const amlAssessmentRepo = require('../../database/repositories/aml-assessment.repository');
const amlJurisdictionMapRepo = require('../../database/repositories/aml-jurisdiction-map.repository');
const formationCompanyDataRepo = require('../../database/repositories/formation-company-data.repository');
const brochureFileRepo = require('../../database/repositories/brochure-file.repository');
const emailMailBodyRepo = require('../../database/repositories/email-mail-body.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const amlOnboardingReminderService = require('./aml-onboarding-reminder.service');
const tokenVault = require('./aml-token-vault');
const { withAmlRetry } = require('./aml-api-retry');
const {
  isAmlWorkerExplicitlyDisabled,
  isAmlRemoteWorkerEnabled,
  shouldEnqueueAmlJobs,
} = require('../../config/aml-worker.env');
const {
  hasAmlHqCredentials,
  getAmlHqCredentials,
  isAmlAutomaticSyncEnabled,
  getClientQuestionnaireAssessmentConfig,
  getClientQuestionnaireAssessmentConfigForEngagement,
  isClientQuestionnaireTemplateConfigured,
  resolveClientQuestionnaireTemplateId,
} = require('../../config/aml-hq-credentials');
const {
  mapRemoteIdvStatusToLocal,
  pickPartyIdvSessionStatus,
  pickPartyIdvSessionResult,
  pickPartyIdvSessionId,
} = require('./aml-idv-status-map');
const { normalizeOrderFormMetaJson } = require('../order-form-requests/order-form-meta.normalize');
const { extractCompanyTypeAbbrevFromLabel } = require('../order-form-requests/order-form-company-type-abbrev');
const {
  collectPartyArraysFromOrderFormMeta,
  collectPartyArraysFromAmlExtracted,
  mergeOrderFormMetaPreservingPartyArrays,
  pickFirstNonEmptyPartyArray,
} = require('../order-form-requests/order-form-party-array.util');
const { sendOutlookMailAndPersistClientThread } = require('../threads/services/persist-outlook-client-email.service');
const {
  buildFormationOnboardingPlainBody,
  buildFormationOnboardingEmailBodies,
  resolveVifServiceVariant,
  formatDirectorsNeedingIpnNames,
  resolveCorporateShareholderIrelandRegion,
  anyDirectorNeedsPpsIpnRboStep,
  hasCorporateShareholderOver25Percent,
} = require('./aml-formation-onboarding-email.builder');
const { isOrderFormPaAmlRelianceForCompliance, buildMetaJsonForOrderAml, isOrderAmlNotRequired, buildAmlNotRequiredUiSummary } = require('../orders/order-aml-compliance.helper');
const { orderActiveServicesRequireAmlProfile } = require('../orders/order-aml-requires-profile.util');
const {
  maybeProvisionComplianceFeeForHighRiskClient,
} = require('../orders/order-compliance-fee-provision.service');
const {
  buildPaRelianceQuestionnaireSubmitBody,
  buildPaRelianceQuestionnaireAnswersBody,
  resolveAmlPepFromOrderFormMeta,
} = require('./aml-pa-reliance-questionnaire.helper');

const DEFAULT_AML_JURISDICTION = (process.env.AML_DEFAULT_JURISDICTION || 'IE').trim();
const WEBHOOK_BASE = (
  process.env.AML_WEBHOOK_PUBLIC_URL ||
  process.env.APP_PUBLIC_URL ||
  ''
).replace(/\/+$/, '');

/** AML HQ web UI client details, e.g. https://web.amlhq.com/client/details/1004636 */
function buildAmlClientDetailsRedirectUrl(amlClientId) {
  const id = normalizeAmlHqNumericId(amlClientId);
  if (id == null) return null;
  const webUrl = getAmlHqCredentials().webUrl.replace(/\/+$/, '');
  return `${webUrl}/client/details/${id}`;
}

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function amlAssignee() {
  const fromEnv = str(process.env.AML_ASSIGNEE);
  if (fromEnv) return fromEnv;
  const c = getAmlHqCredentials();
  return c.username || '';
}

function amlNextReviewMs() {
  const days = Math.max(1, parseInt(process.env.AML_NEXT_REVIEW_DAYS || '90', 10));
  return days * 24 * 60 * 60 * 1000;
}

function buildCommaAddress(...parts) {
  return parts
    .map((p) => str(p))
    .filter(Boolean)
    .join(', ');
}

function buildClientAddressString(clientRow) {
  const a = clientRow?.address;
  if (!a || typeof a !== 'object') return '';
  return buildCommaAddress(
    a.addressLine1,
    a.addressLine2,
    a.city,
    a.state,
    a.postalCode,
    a.country
  );
}

function buildPartyAddressFromSource(src) {
  if (!src || typeof src !== 'object') return '';
  const flat = buildCommaAddress(
    src.address_line_1,
    src.address_line_2,
    src.address_city,
    src.address_state,
    src.address_zip,
    src.address_country
  );
  if (flat) return flat;
  const ra = src.residential_address;
  if (ra && typeof ra === 'object') {
    return buildCommaAddress(ra.street, ra.line2, ra.city, ra.state, ra.zip, ra.country);
  }
  const ad = src.address;
  if (ad && typeof ad === 'object') {
    return buildCommaAddress(ad.street, ad.line2, ad.city, ad.state, ad.zip, ad.country);
  }
  return '';
}

function partyNationality(src) {
  if (!src || typeof src !== 'object') return undefined;
  const n =
    str(src.nationality) ||
    str(src.nationality_code) ||
    str(src.nationalityCode) ||
    str(src.nationality_iso) ||
    str(src.country_code) ||
    str(src.countryCode) ||
    str(src.country);
  return n || undefined;
}

function partyDateOfBirth(src) {
  const d = src?.date_of_birth ?? src?.dateOfBirth ?? src?.dob;
  if (!d) return undefined;
  const s = String(d).trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return s;
}

/** Only an email present on the person — AML HQ often rejects duplicate party emails on one client. */
function partyEmailFromSourceOnly(src) {
  return str(src?.email) || undefined;
}

/**
 * AML HQ NewClientPartyModel: nationality maxLength 10, ISO preferred.
 * Unknown long strings are omitted to avoid 400.
 */
function nationalityForAmlParty(src) {
  const raw = partyNationality(src);
  if (!raw) return undefined;
  const n = String(raw).trim();
  if (!n) return undefined;
  if (/^[A-Za-z]{2}$/.test(n)) return n.toUpperCase();
  const key = n.toLowerCase();
  const map = new Map([
    ['irish', 'IE'],
    ['ireland', 'IE'],
    ['british', 'GB'],
    ['english', 'GB'],
    ['welsh', 'GB'],
    ['scottish', 'GB'],
    ['united kingdom', 'GB'],
    ['uk', 'GB'],
    ['northern irish', 'GB'],
    ['american', 'US'],
    ['united states', 'US'],
    ['usa', 'US'],
    ['french', 'FR'],
    ['france', 'FR'],
    ['german', 'DE'],
    ['germany', 'DE'],
    ['polish', 'PL'],
    ['poland', 'PL'],
    ['spanish', 'ES'],
    ['spain', 'ES'],
    ['italian', 'IT'],
    ['italy', 'IT'],
    ['dutch', 'NL'],
    ['netherlands', 'NL'],
    ['belgian', 'BE'],
    ['belgium', 'BE'],
    ['portuguese', 'PT'],
    ['portugal', 'PT'],
    ['swedish', 'SE'],
    ['sweden', 'SE'],
    ['danish', 'DK'],
    ['denmark', 'DK'],
    ['norwegian', 'NO'],
    ['norway', 'NO'],
    ['finnish', 'FI'],
    ['finland', 'FI'],
    ['austrian', 'AT'],
    ['austria', 'AT'],
    ['swiss', 'CH'],
    ['switzerland', 'CH'],
    ['czech', 'CZ'],
    ['romanian', 'RO'],
    ['romania', 'RO'],
    ['hungarian', 'HU'],
    ['hungary', 'HU'],
    ['croatian', 'HR'],
    ['croatia', 'HR'],
    ['australian', 'AU'],
    ['australia', 'AU'],
    ['canadian', 'CA'],
    ['canada', 'CA'],
    ['new zealand', 'NZ'],
    ['indian', 'IN'],
    ['india', 'IN'],
    ['chinese', 'CN'],
    ['china', 'CN'],
    ['japanese', 'JP'],
    ['japan', 'JP'],
    ['south african', 'ZA'],
    ['south africa', 'ZA'],
    ['nigerian', 'NG'],
    ['nigeria', 'NG'],
    ['brazilian', 'BR'],
    ['brazil', 'BR'],
    ['mexican', 'MX'],
    ['mexico', 'MX'],
  ]);
  if (map.has(key)) return map.get(key);
  if (n.length <= 10) return n;
  return undefined;
}

/**
 * AML HQ `externalId` on a party (e.g. Irish PPS number). Prefer explicit external id fields; else known PPS keys from order forms.
 */
function externalIdForAmlParty(src) {
  if (!src || typeof src !== 'object') return undefined;
  const explicit = str(src.external_id ?? src.externalId ?? src.externalID);
  if (explicit) return explicit.slice(0, 64);
  const pps = str(
    src.ppsn ?? src.pps_number ?? src.ppsn_number ?? src.pps ?? src.tax_id ?? src.taxId
  );
  if (pps) return pps.slice(0, 64);
  return undefined;
}

/**
 * AML HQ client `legalForm` (e.g. LTD, DAC). Mirrors order-form `company_type_abbrev`, else derives from company type labels / formation `companyType`.
 */
function resolveLegalFormForAmlClient(extracted, metaJson) {
  const ex = extracted && typeof extracted === 'object' ? extracted : {};
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const nc = meta.new_company && typeof meta.new_company === 'object' ? meta.new_company : null;

  const direct =
    str(meta.company_type_abbrev) ||
    str(nc && nc.company_type_abbrev) ||
    str(ex.companyTypeAbbrev);
  if (direct) return direct.slice(0, 32);

  const fromLabel =
    extractCompanyTypeAbbrevFromLabel(meta.company_type) ||
    extractCompanyTypeAbbrevFromLabel(nc && nc.company_type) ||
    extractCompanyTypeAbbrevFromLabel(ex.companyType);
  if (fromLabel) return fromLabel.slice(0, 32);

  return undefined;
}

function deriveEngagementType(clientType) {
  const ct = String(clientType || '').toLowerCase();
  if (ct.includes('ongoing')) return 'business_relationship';
  return 'occasional_transaction';
}

function guessCorporateShareholder(sh) {
  if (sh == null || typeof sh !== 'object') return false;
  if (sh.is_corporate === true || sh.isCorporate === true) return true;
  const typeStr = String(sh.type || '')
    .trim()
    .toLowerCase();
  if (typeStr && typeStr !== 'individual' && typeStr !== 'natural person') return true;
  const n = String(sh.name || sh.full_name || sh.corporate_signing_person || '').toLowerCase();
  return /\b(ltd|limited|plc|llp|inc\.?|corp|company|corporate body)\b/i.test(n);
}

function beneficialOwnerDisplayName(bo) {
  if (!bo || typeof bo !== 'object') return 'Beneficial owner';
  return (
    String(bo.full_name || bo.name || bo.corporate_signing_person || 'Beneficial owner').trim() ||
    'Beneficial owner'
  );
}

function directorDisplayName(d) {
  if (!d || typeof d !== 'object') return 'Director';
  const parts = [d.forename, d.surname].filter(Boolean);
  if (parts.length) return parts.join(' ').trim();
  return String(d.full_name || d.name || 'Director').trim() || 'Director';
}

function shareholderDisplayName(s) {
  if (!s || typeof s !== 'object') return 'Shareholder';
  if (guessCorporateShareholder(s)) {
    return (
      String(s.corporate_signing_person || s.company_name || s.full_name || s.name || 'Shareholder').trim() ||
      'Shareholder'
    );
  }
  return String(s.full_name || s.name || 'Shareholder').trim() || 'Shareholder';
}

async function resolveJurisdictionCode(dbClient, ctx) {
  const hint = String(
    ctx?.extracted?.companyTypeAbbrev ||
      ctx?.metaJson?.company_type_abbrev ||
      ctx?.extracted?.formationSubtype ||
      ctx?.formationSubtype ||
      ctx?.metaJson?.formation_subtype ||
      ctx?.metaJson?.company_type ||
      ''
  ).toLowerCase();
  let crm = DEFAULT_AML_JURISDICTION;
  if (hint.includes('uk') || hint.includes('united kingdom')) crm = 'GB';
  else if (hint.includes('ireland') || hint.includes('irish')) crm = 'IE';

  const mapped = await amlJurisdictionMapRepo.resolveAmlCode(dbClient, crm);
  return mapped || crm;
}

function effectiveHasRelianceLetter(clientRow, extracted) {
  if (clientRow?.clientAmlIdentityLocked === true) {
    return clientRow.isRelianceLetter === true;
  }
  const fromForm = extracted?.hasRelianceLetter === true;
  const fromClient = clientRow?.isRelianceLetter === true;
  return fromForm || fromClient;
}

function parseStoredMetaJson(raw) {
  if (raw == null) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const o = JSON.parse(raw);
      return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
    } catch {
      return null;
    }
  }
  return null;
}

function coerceFormationBooleanPpsn(v) {
  if (v === true || v === false) return v;
  if (v == null || v === '') return undefined;
  const s = String(v).trim().toLowerCase();
  if (['yes', 'true', '1', 'y'].includes(s)) return true;
  if (['no', 'false', '0', 'n'].includes(s)) return false;
  return undefined;
}

function applyOrderFormMetaPpsnFallback(extracted, normalizedMeta) {
  if (!normalizedMeta || typeof normalizedMeta !== 'object') return;
  const dirs = Array.isArray(extracted.directors) ? extracted.directors : [];
  if (dirs.length > 0) return;
  const pps = normalizedMeta.ppsn_provided;
  if (pps == null || pps === '') return;
  const coerced = coerceFormationBooleanPpsn(pps);
  if (coerced !== undefined) extracted.ppsnProvided = coerced;
}

async function computeHasOneOffOrderServicesForLead(dbClient, leadId) {
  if (leadId == null) return false;
  try {
    const order = await orderRepo.findLatestByLeadId(dbClient, leadId);
    if (!order?.id) return false;
    const lines = await orderServiceRepo.listByOrderId(dbClient, order.id);
    return lines.some((s) => String(s.serviceType || '').toLowerCase() === 'one_off');
  } catch (e) {
    logger.warn('computeHasOneOffOrderServicesForLead failed', { leadId, err: e?.message });
    return false;
  }
}

async function computeHasOngoingOrderServicesForLead(dbClient, leadId) {
  if (leadId == null) return false;
  try {
    const order = await orderRepo.findLatestByLeadId(dbClient, leadId);
    if (!order?.id) return false;
    const lines = await orderServiceRepo.listByOrderId(dbClient, order.id);
    return lines.some((s) => {
      const t = String(s.serviceType || '').toLowerCase();
      return t === 'ongoing' || t === 'recurring';
    });
  } catch (e) {
    logger.warn('computeHasOngoingOrderServicesForLead failed', { leadId, err: e?.message });
    return false;
  }
}

async function loadStoredContextForClient(dbClient, clientId) {
  const cid = normalizeId(clientId);
  if (!cid || !isValidId(cid)) {
    return {
      clientRow: null,
      extracted: null,
      metaJson: {},
      leadId: null,
      contactEmail: null,
      hasOngoingOrderServices: false,
      hasOneOffOrderServices: false,
    };
  }
  const clientRow = await clientRepo.findById(dbClient, cid);
  if (!clientRow?.enquiryId) {
    return {
      clientRow,
      extracted: null,
      metaJson: {},
      leadId: null,
      contactEmail: clientRow?.email,
      hasOngoingOrderServices: false,
      hasOneOffOrderServices: false,
    };
  }
  const lead = await leadRepo.findByEnquiryId(dbClient, clientRow.enquiryId);
  if (!lead?.id) {
    return {
      clientRow,
      extracted: null,
      metaJson: {},
      leadId: null,
      contactEmail: clientRow?.email,
      hasOngoingOrderServices: false,
      hasOneOffOrderServices: false,
    };
  }
  const formation = await formationCompanyDataRepo.findLatestByLead(dbClient, lead.id);
  const formationPps = formation ? coerceFormationBooleanPpsn(formation.ppsnProvided) : undefined;
  const baseExtracted = formation
    ? {
        directors: Array.isArray(formation.directors) ? formation.directors : [],
        shareholders: Array.isArray(formation.shareholders) ? formation.shareholders : [],
        beneficialOwners: Array.isArray(formation.beneficialOwners)
          ? formation.beneficialOwners
          : [],
        hasRelianceLetter: formation.hasRelianceLetter === true,
        clientType: formation.clientType,
        formationSubtype: formation.formationSubtype ?? null,
        ...(formation.companyType ? { companyType: formation.companyType } : {}),
        ...(formation.hasCorporateShareholder === true ? { hasCorporateShareholder: true } : {}),
        ...(formationPps !== undefined ? { ppsnProvided: formationPps } : {}),
      }
    : {
        directors: [],
        shareholders: [],
        beneficialOwners: [],
        hasRelianceLetter: false,
        clientType: null,
        formationSubtype: null,
      };

  let metaJson = {};
  let submissionNormalized = null;
  const submission =
    (await orderFormSubmissionRepo.findLatestByLead(dbClient, lead.id, 'company')) ||
    (await orderFormSubmissionRepo.findLatestByLead(dbClient, lead.id));
  const parsedMeta = parseStoredMetaJson(submission?.metaJson);
  if (parsedMeta) {
    submissionNormalized = normalizeOrderFormMetaJson(parsedMeta);
    if (submissionNormalized && typeof submissionNormalized === 'object') {
      metaJson = { ...submissionNormalized };
    }
  }

  const extracted = {
    ...baseExtracted,
  };
  if (submissionNormalized && typeof submissionNormalized === 'object') {
    const submissionParties = collectPartyArraysFromOrderFormMeta(submissionNormalized);
    if (submissionParties.directors.length > 0) extracted.directors = submissionParties.directors;
    if (submissionParties.shareholders.length > 0) {
      extracted.shareholders = submissionParties.shareholders;
    }
    if (submissionParties.beneficialOwners.length > 0) {
      extracted.beneficialOwners = submissionParties.beneficialOwners;
    }
    applyOrderFormMetaPpsnFallback(extracted, submissionNormalized);
    if (submissionNormalized.has_corporate_shareholder === true) {
      extracted.hasCorporateShareholder = true;
    }
  }

  extracted.hasRelianceLetter = effectiveHasRelianceLetter(clientRow, extracted);

  const hasOngoingOrderServices = await computeHasOngoingOrderServicesForLead(dbClient, lead.id);
  const hasOneOffOrderServices = await computeHasOneOffOrderServicesForLead(dbClient, lead.id);

  return {
    clientRow,
    extracted,
    metaJson,
    leadId: lead.id,
    contactEmail: clientRow.email,
    hasOngoingOrderServices,
    hasOneOffOrderServices,
  };
}

/**
 * AML context scoped to a single order (revision snapshot + order.pa_aml_snapshot_json).
 */
async function loadStoredContextForOrder(dbClient, orderId) {
  const oid = normalizeId(orderId);
  if (!oid || !isValidId(oid)) {
    return {
      orderRow: null,
      clientRow: null,
      extracted: null,
      metaJson: {},
      leadId: null,
      contactEmail: null,
      hasOngoingOrderServices: false,
      hasOneOffOrderServices: false,
    };
  }

  const orderRow = await orderRepo.findById(dbClient, oid);
  if (!orderRow?.clientId) {
    return {
      orderRow,
      clientRow: null,
      extracted: null,
      metaJson: {},
      leadId: orderRow?.leadId ?? null,
      contactEmail: null,
      hasOngoingOrderServices: false,
      hasOneOffOrderServices: false,
    };
  }

  const clientStored = await loadStoredContextForClient(dbClient, orderRow.clientId);
  const revision = await orderFormRevisionHistoryRepo.findLatestByOrderId(dbClient, oid);
  let revisionMeta = revision?.metaJsonSnapshot ?? null;
  if (!revisionMeta && orderRow.leadId) {
    const submission = await orderFormSubmissionRepo.findLatestByLead(dbClient, orderRow.leadId);
    revisionMeta = submission?.metaJson ?? null;
  }
  const metaJson = buildMetaJsonForOrderAml(revisionMeta, orderRow.paAmlSnapshotJson);

  const lines = await orderServiceRepo.listByOrderId(dbClient, oid);
  const active = (lines || []).filter(
    (line) => line && line.isActive !== false && String(line.status || '').toLowerCase() !== 'cancelled'
  );
  const hasOngoingOrderServices = active.some((line) =>
    ['ongoing', 'recurring'].includes(String(line.serviceType || '').toLowerCase())
  );
  const hasOneOffOrderServices = active.some(
    (line) => String(line.serviceType || '').toLowerCase() === 'one_off'
  );

  const extracted = { ...(clientStored.extracted || {}) };
  if (metaJson && typeof metaJson === 'object') {
    const submissionParties = collectPartyArraysFromOrderFormMeta(metaJson);
    if (submissionParties.directors.length > 0) extracted.directors = submissionParties.directors;
    if (submissionParties.shareholders.length > 0) {
      extracted.shareholders = submissionParties.shareholders;
    }
    if (submissionParties.beneficialOwners.length > 0) {
      extracted.beneficialOwners = submissionParties.beneficialOwners;
    }
    applyOrderFormMetaPpsnFallback(extracted, metaJson);
    if (metaJson.has_corporate_shareholder === true) {
      extracted.hasCorporateShareholder = true;
    }
  }
  extracted.hasRelianceLetter = effectiveHasRelianceLetter(clientStored.clientRow, extracted);

  return {
    orderRow,
    clientRow: clientStored.clientRow,
    extracted,
    metaJson,
    leadId: orderRow.leadId ?? clientStored.leadId ?? null,
    contactEmail: clientStored.contactEmail,
    hasOngoingOrderServices,
    hasOneOffOrderServices,
  };
}

async function getAmlSummaryForOrder(orderId, options = {}) {
  const oid = normalizeId(orderId);
  if (!oid || !isValidId(oid)) {
    const err = new Error('Invalid order id');
    err.statusCode = 400;
    throw err;
  }
  const dbClient = await pool.connect();
  try {
    const orderCtx = await loadStoredContextForOrder(dbClient, oid);
    if (!orderCtx.orderRow) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }

    const servicesRequireAml = await orderActiveServicesRequireAmlProfile(dbClient, oid);
    const amlNotRequired = isOrderAmlNotRequired(orderCtx.orderRow, servicesRequireAml);
    const orderContextBase = {
      servicesRequireAml,
      amlNotRequired,
      amlComplianceRequired: orderCtx.orderRow.amlComplianceRequired ?? null,
      amlSyncedAfterFirstOrderFormRevision:
        orderCtx.orderRow.amlSyncedAfterFirstOrderFormRevision === true,
      deferAmlUntilFirstOrderFormEdit: orderCtx.orderRow.deferAmlUntilFirstOrderFormEdit === true,
      paAmlSnapshot: orderCtx.orderRow.paAmlSnapshotJson ?? null,
    };

    if (amlNotRequired) {
      const notRequiredUi = buildAmlNotRequiredUiSummary();
      return {
        orderId: oid,
        clientId: orderCtx.clientRow?.id ? normalizeId(orderCtx.clientRow.id) : null,
        status: null,
        parties: [],
        idvSessions: [],
        assessment: null,
        ui: notRequiredUi,
        orderContext: {
          ...orderContextBase,
          metaJson: orderCtx.metaJson,
        },
      };
    }

    if (!orderCtx.clientRow?.id) {
      return {
        orderId: oid,
        clientId: null,
        status: null,
        parties: [],
        idvSessions: [],
        assessment: null,
        ui: buildAmlUiSummary({ profile: null, idvSessions: [], assessment: null }),
        orderContext: orderContextBase,
      };
    }
    const summary = await getAmlSummaryForClient(orderCtx.clientRow.id, options);
    return {
      ...summary,
      orderId: oid,
      clientId: normalizeId(orderCtx.clientRow.id),
      orderContext: {
        ...orderContextBase,
        metaJson: orderCtx.metaJson,
      },
    };
  } finally {
    dbClient.release();
  }
}

function shouldSkipIdv(clientRow, extracted, metaJson) {
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  return isPaClientWithRelianceEffective(clientRow, extracted, meta);
}

function isPaClientWithReliance(clientRow, extracted) {
  const ct = String(clientRow?.clientType || '').toLowerCase();
  const pa = ct.includes('pa client') || ct === 'pa client';
  return pa && effectiveHasRelianceLetter(clientRow, extracted);
}

/** PA + reliance from CRM client row, or order-form PA AML "will provide docs" for AML compliance only. */
function isPaClientWithRelianceEffective(clientRow, extracted, metaJson) {
  if (clientRow && isPaClientWithReliance(clientRow, extracted)) return true;
  const meta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  return isOrderFormPaAmlRelianceForCompliance(meta);
}

/** PA + reliance: auto-submit questionnaire / omit CDD when applicable — any order service mix (one-off, ongoing, recurring). */
function resolvePaRelianceOneOffForQuestionnaire(clientRow, context) {
  if (!context) return false;
  const extracted = context.extracted || {};
  const metaJson = context.metaJson && typeof context.metaJson === 'object' ? context.metaJson : {};
  return isPaClientWithRelianceEffective(clientRow, extracted, metaJson);
}

/** Options for ensureRiskAssessmentIfEligible / ensureClientQuestionnaireAtOnboarding (PA auto-submit). */
function buildPaRelianceEnsureOptions(clientRow, context = {}) {
  const extracted = context.extracted || {};
  const metaJson = context.metaJson && typeof context.metaJson === 'object' ? context.metaJson : {};
  const autoSubmitPaReliance = resolvePaRelianceOneOffForQuestionnaire(clientRow, {
    extracted,
    metaJson,
    hasOngoingOrderServices: context.hasOngoingOrderServices,
    hasOneOffOrderServices: context.hasOneOffOrderServices,
  });
  return {
    hasOngoingOrderServices: context.hasOngoingOrderServices === true,
    metaJson,
    extracted,
    autoSubmitPaRelianceQuestionnaire: autoSubmitPaReliance,
  };
}

function extractRiskLevelFromAssessmentComplete(completeResult) {
  if (!completeResult || typeof completeResult !== 'object') return null;
  const raw =
    completeResult.riskLevel ??
    completeResult.RiskLevel ??
    completeResult.assessment?.riskLevel ??
    completeResult.assessment?.RiskLevel;
  if (raw == null || String(raw).trim() === '') return null;
  return String(raw).trim();
}

function resolveAmlHqClientIdForRiskUpdate(profile, completeResult) {
  return (
    normalizeAmlHqNumericId(profile?.externalClientId) ??
    normalizeAmlHqNumericId(completeResult?.clientId ?? completeResult?.ClientId)
  );
}

/**
 * After POST /assessments/{id}/complete, propagate riskLevel to AML HQ client (PUT /clients/{id}).
 * Uses service credentials — client portal access tokens cannot update client riskLevel.
 */
async function syncAmlHqClientRiskLevelFromCompletedAssessment(dbClient, profileId, completeResult) {
  const riskLevel = extractRiskLevelFromAssessmentComplete(completeResult);
  if (!riskLevel) {
    logger.warn('AML risk sync: assessment complete response has no riskLevel', {
      profileId,
      externalAssessmentId: normalizeAmlHqNumericId(completeResult?.id ?? completeResult?.Id),
    });
    return { synced: false, reason: 'no_risk_level' };
  }

  const profile = await amlProfileRepo.findById(dbClient, profileId);
  let extClientId = resolveAmlHqClientIdForRiskUpdate(profile, completeResult);
  if (
    profile?.id &&
    !normalizeAmlHqNumericId(profile.externalClientId) &&
    extClientId
  ) {
    await amlProfileRepo.updateExternalClient(dbClient, profile.id, {
      externalClientId: extClientId,
    });
  }
  if (!extClientId) {
    logger.warn('AML risk sync: no AML HQ client id on profile or complete response', {
      profileId,
      profileExternalClientId: profile?.externalClientId ?? null,
      completeClientId: completeResult?.clientId ?? completeResult?.ClientId ?? null,
    });
    return { synced: false, reason: 'no_external_client_id', riskLevel };
  }

  const updated = await withAmlRetry(
    () => amlService.updateClient(extClientId, { riskLevel }),
    { label: 'aml_client_risk_level_after_assessment_complete', retries: 2 }
  );

  logger.info('AML risk sync: client riskLevel updated via PUT /clients', {
    profileId,
    externalClientId: extClientId,
    riskLevel,
    remoteRiskLevel: updated?.riskLevel ?? updated?.RiskLevel ?? null,
  });

  return { synced: true, externalClientId: extClientId, riskLevel, remote: updated };
}

async function buildPaRelianceEnsureOptionsForProfile(dbClient, profileId) {
  const profile = await amlProfileRepo.findById(dbClient, profileId);
  if (!profile?.clientId) return {};
  const clientRow = await clientRepo.findById(dbClient, profile.clientId);
  if (!clientRow) return {};
  const stored = await loadStoredContextForClient(dbClient, profile.clientId);
  return buildPaRelianceEnsureOptions(clientRow, {
    metaJson: stored.metaJson || {},
    extracted: {
      ...(stored.extracted || {}),
      hasRelianceLetter: effectiveHasRelianceLetter(clientRow, stored.extracted || {}),
    },
    hasOngoingOrderServices: stored.hasOngoingOrderServices,
    hasOneOffOrderServices: stored.hasOneOffOrderServices,
  });
}

async function autoSubmitPaRelianceClientQuestionnaire(
  dbClient,
  profileId,
  createdBundle,
  metaJson,
  extracted
) {
  const asm = createdBundle?.asm;
  if (!asm?.id || !asm?.accessToken) {
    logger.warn('PA reliance auto-questionnaire: missing assessment id or access token', {
      profileId,
    });
    return { ok: false, reason: 'missing_asm' };
  }
  const assessmentId = normalizeAmlHqNumericId(asm.id);
  if (!assessmentId) {
    logger.warn('PA reliance auto-questionnaire: invalid AML HQ assessment id', {
      profileId,
      asmId: asm.id,
    });
    return { ok: false, reason: 'invalid_assessment_id' };
  }
  const assessmentAccessToken = String(asm.accessToken);
  const safeMeta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const amlPep = resolveAmlPepFromOrderFormMeta(safeMeta, extracted);
  const submitBody = buildPaRelianceQuestionnaireSubmitBody(amlPep);
  const answersBody = buildPaRelianceQuestionnaireAnswersBody(submitBody, amlPep, safeMeta);

  await withAmlRetry(
    () => amlService.submitAssessmentClientStep(assessmentId, assessmentAccessToken, submitBody),
    { label: 'pa_reliance_assessment_submit', retries: 1 }
  );
  await withAmlRetry(() => amlService.putAssessmentAnswers(assessmentId, answersBody), {
    label: 'pa_reliance_assessment_answers',
    retries: 1,
  });
  const completeResult = await withAmlRetry(() => amlService.completeAssessment(assessmentId), {
    label: 'pa_reliance_assessment_complete',
    retries: 1,
  });

  const riskSync = await syncAmlHqClientRiskLevelFromCompletedAssessment(
    dbClient,
    profileId,
    completeResult
  );
  const extClientId = riskSync.externalClientId ?? null;
  const riskLevel = riskSync.riskLevel ?? null;

  if (!riskSync.synced) {
    logger.error('PA reliance: AML HQ client risk not updated — assessment left in progress locally', {
      profileId,
      externalAssessmentId: assessmentId,
      externalClientId: extClientId,
      riskSyncReason: riskSync.reason,
    });
    return { ok: false, reason: riskSync.reason || 'risk_sync_failed', externalAssessmentId: assessmentId };
  }

  const asmRow = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  if (asmRow?.id) {
    await amlAssessmentRepo.updateStatus(dbClient, asmRow.id, 'completed');
  }

  logger.info('PA reliance: client questionnaire auto-submitted via AML HQ API', {
    profileId,
    externalAssessmentId: assessmentId,
    externalClientId: extClientId ?? null,
    riskLevelSynced: riskLevel,
  });

  let remoteAfter = null;
  if (extClientId) {
    try {
      remoteAfter = await withAmlRetry(() => amlService.getClient(extClientId), {
        label: 'pa_reliance_getClient_after_complete',
        retries: 1,
      });
    } catch (e) {
      logger.warn('PA reliance: getClient after questionnaire complete failed', {
        profileId,
        externalClientId: extClientId,
        err: e?.message || e,
      });
    }
  }
  await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId, remoteAfter);

  return { ok: true, externalAssessmentId: assessmentId };
}

/**
 * Idempotent PA + reliance auto-submit when a questionnaire exists but is not completed locally.
 */
async function tryAutoSubmitPaRelianceQuestionnaireIfNeeded(dbClient, profileId, amlOrderContext = {}) {
  if (amlOrderContext.autoSubmitPaRelianceQuestionnaire !== true) {
    return { ok: false, reason: 'not_pa_reliance' };
  }
  const existingAsm = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  if (!existingAsm) {
    return { ok: false, reason: 'no_assessment' };
  }
  const ast = String(existingAsm.status || '').toLowerCase();
  if (ast === 'completed') {
    return { ok: false, reason: 'already_completed' };
  }
  const plain = tokenVault.tryUnseal(existingAsm.accessToken);
  const extAssessmentId = normalizeAmlHqNumericId(existingAsm.externalAssessmentId);
  if (!plain || extAssessmentId == null) {
    return { ok: false, reason: 'missing_token_or_external_id' };
  }
  return autoSubmitPaRelianceClientQuestionnaire(
    dbClient,
    profileId,
    { asm: { id: extAssessmentId, accessToken: plain } },
    amlOrderContext.metaJson || {},
    amlOrderContext.extracted ?? null
  );
}

function directorPpsnAnswer(d) {
  const raw =
    d?.has_ppsn ?? d?.hasPpsn ?? d?.has_ppsn_number ?? d?.ppsn_provided ?? d?.has_pps_ipn_rbo;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const v = raw.trim().toLowerCase();
    if (['yes', 'true', '1', 'y'].includes(v)) return true;
    if (['no', 'false', '0', 'n'].includes(v)) return false;
  }
  return null;
}

function directorIdNumberPresent(d) {
  const n = str(
    d?.ppsn ??
      d?.pps_number ??
      d?.ppsn_number ??
      d?.ipn ??
      d?.ipn_number ??
      d?.rbo ??
      d?.rbo_number
  );
  return Boolean(n && n.trim());
}

/** True when formation / order data implies a VIF is needed (missing director PPSN/IPN/RBO). */
function computeRequiresVifFromExtracted(extracted) {
  return anyDirectorNeedsPpsIpnRboStep(extracted);
}

function shareholderCorporateHoldingPct(sh) {
  const raw =
    sh?.percentage_holding ??
    sh?.percentageHolding ??
    sh?.shareholding_percent ??
    sh?.shareholdingPercent ??
    sh?.extent_of_control_pct ??
    sh?.extent_of_control ??
    sh?.share_percentage ??
    sh?.sharePercentage ??
    sh?.holding_pct ??
    sh?.holding;
  if (raw == null || raw === '') return null;
  const s = String(raw).replace(/%/g, '').trim();
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * AML HQ expects percentageHolding as a string (e.g. "50"). Uses same numeric sources as shareholderCorporateHoldingPct.
 */
function percentageHoldingStringForShareholder(sh) {
  if (!sh || typeof sh !== 'object') return undefined;
  const n = shareholderCorporateHoldingPct(sh);
  if (n != null && Number.isFinite(n)) {
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    const t = String(n);
    return t.length > 16 ? t.slice(0, 16) : t;
  }
  const raw =
    sh.extent_of_control_pct ??
    sh.extent_of_control ??
    sh.percentage_holding ??
    sh.percentageHolding ??
    sh.share_percentage ??
    sh.sharePercentage ??
    sh.holding_pct ??
    sh.holding;
  if (raw == null || raw === '') return undefined;
  const s = String(raw).replace(/%/g, '').trim();
  return s ? s.slice(0, 16) : undefined;
}

/** Corporate shareholder at ≥25% (order-form rule); omit corporate shareholder letter for PA + reliance in email only. */
function computeRequiresCorporateShareholderLetterFromExtracted(extracted) {
  const shs = Array.isArray(extracted?.shareholders) ? extracted.shareholders : [];
  for (const sh of shs) {
    if (!guessCorporateShareholder(sh)) continue;
    const pct = shareholderCorporateHoldingPct(sh);
    if (pct == null) return true;
    if (pct >= 25) return true;
  }
  return false;
}

function unifiedOnboardingEmailEnabled() {
  return (
    String(process.env.AML_UNIFIED_CLIENT_ONBOARDING_EMAIL || 'true').toLowerCase() !== 'false'
  );
}

/**
 * Order-form AML is deferred until the first CRM revision when `defer_aml_until_first_order_form_edit` is set.
 * Same CRM unified onboarding behaviour (AML IDV links in one email, assessment, VIF / lawyer letter per rules)
 * applies to submit and to that first revision — not to later revisions.
 */
function isOrderFormCrmUnifiedOnboardingSource(source) {
  return source === 'order_form_submit' || source === 'order_form_first_revision';
}

function shouldUseCrmUnifiedOnboardingForContext(context) {
  return (
    unifiedOnboardingEmailEnabled() &&
    isOrderFormCrmUnifiedOnboardingSource(context && context.source)
  );
}

/**
 * Whether this ensure run should perform the CRM unified onboarding block (questionnaire + risk + one email).
 * Idempotent: skips if onboarding email was already recorded on the AML profile (queue replay / duplicate job).
 * For {@link order_form_first_revision}, optional {@link context.orderId} must belong to this client or unified is skipped.
 */
async function resolveWillRunOrderFormUnifiedOnboarding(dbClient, clientId, profileId, context) {
  const prof = await amlProfileRepo.findById(dbClient, profileId);
  if (!prof) return false;
  if (prof.onboardingEmailSentAt) return false;

  let eligible = shouldUseCrmUnifiedOnboardingForContext(context);
  if (!eligible) return false;

  if (context && context.source === 'order_form_first_revision' && context.orderId != null) {
    const oid = parseOptionalId(context.orderId);
    if (!oid) {
      logger.warn(
        'order_form_first_revision AML: invalid orderId on context; skipping unified onboarding',
        {
          clientId,
          profileId,
          orderId: context.orderId,
        }
      );
      return false;
    }
    const ord = await orderRepo.findById(dbClient, oid);
    if (!ord || !sameId(ord.clientId, clientId)) {
      logger.warn(
        'order_form_first_revision AML: order missing or client mismatch; skipping unified onboarding',
        {
          clientId,
          profileId,
          orderId: oid,
          orderClientId: ord?.clientId ?? null,
        }
      );
      return false;
    }
  }

  return true;
}

function amlIdvSendEmailViaHq() {
  return String(process.env.AML_IDV_SEND_EMAIL_VIA_HQ || '').toLowerCase() === 'true';
}

function resolveEngagementTypeForEnsure(clientRow, context) {
  if (context?.hasOngoingOrderServices === true) return 'business_relationship';
  return deriveEngagementType(clientRow?.clientType);
}

function resolveOnboardingMailBodyName({
  includeAmlLinks,
  showVif,
  showCorporateShareholder,
  showRelianceLetterTemplate,
}) {
  if (!includeAmlLinks) return 'Send Reliance Letter for PA Onboarding';
  const extras = [];
  if (showVif) extras.push('VIF Form');
  if (showCorporateShareholder) extras.push('Corporate Shareholder Letter');
  if (showRelianceLetterTemplate) extras.push('Reliance Letter');
  if (!extras.length) return 'Send AML Link';
  return `Send AML Link & ${extras.join(' & ')}`;
}

/**
 * Unified onboarding email subject (auto + manual preview). Matches section flags used in the body.
 * assessment_link: omitted or not false → questionnaire block included (formations template).
 */
function resolveUnifiedOnboardingEmailSubject(flags) {
  const aml = flags.aml_ongoing_verification === true;
  const asm = flags.assessment_link !== false;
  const vif = flags.vif_form === true;
  const corp = flags.corporate_shareholder_letter === true;
  const rel = flags.reliance_letter_template === true;

  if (aml && asm && vif && corp) {
    return 'Action Required: Complete AML Verification & Onboarding Requirements';
  }

  if (aml && asm && !vif && !corp && !rel) {
    return 'Action Required: Complete AML Verification and Risk Assessment';
  }
  if (aml && !asm && !vif && !corp && !rel) {
    return 'Action Required: Complete AML Verification';
  }
  if (!aml && asm && !vif && !corp && !rel) {
    return 'Action Required: Complete Client Risk Assessment';
  }
  if (!aml && !asm && vif && !corp && !rel) {
    return 'Action Required: Complete Verification Form';
  }
  if (!aml && !asm && !vif && corp && !rel) {
    return 'Action Required: Corporate Shareholder Letter';
  }
  if (!aml && !asm && !vif && !corp && rel) {
    return 'Action Required: Please Sign the Reliance Letter';
  }

  const parts = [];
  if (aml) parts.push('AML Verification');
  if (asm) parts.push('Client Risk Assessment');
  if (vif) parts.push('Verification Form');
  if (corp) parts.push('Corporate Shareholder Letter');
  if (rel) parts.push('Reliance Letter');

  if (parts.length === 0) {
    return 'Action Required: Complete Onboarding Requirements';
  }

  if (parts.length > 2) {
    return 'Action Required: Complete Onboarding Requirements';
  }

  return `Action Required: Complete ${parts.join(' and ')}`;
}

const ONBOARDING_EMAIL_ADVISORY_LOCK_KEY1 = 886781001;

function parseBoolQuery(val, defaultValue) {
  if (val === undefined || val === null || val === '') return defaultValue;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  return defaultValue;
}

/** Short query keys: aml, asm, vif, corp, rel — or legacy long names. */
function parseOnboardingPreviewQuery(query, suggested) {
  const pick = (shortKey, longKey, def) => {
    const raw =
      query[shortKey] !== undefined && query[shortKey] !== ''
        ? query[shortKey]
        : query[longKey] !== undefined && query[longKey] !== ''
          ? query[longKey]
          : undefined;
    return raw !== undefined ? parseBoolQuery(raw, def) : def;
  };

  const aml_ongoing_verification = pick(
    'aml',
    'aml_ongoing_verification',
    suggested.aml_ongoing_verification
  );
  const assessment_link = pick('asm', 'assessment_link', suggested.assessment_link);
  const vif_form = pick('vif', 'vif_form', suggested.vif_form);
  const corporate_shareholder_letter = pick(
    'corp',
    'corporate_shareholder_letter',
    suggested.corporate_shareholder_letter ?? false
  );
  const reliance_letter_template = pick(
    'rel',
    'reliance_letter_template',
    suggested.reliance_letter_template ?? false
  );

  return {
    aml_ongoing_verification,
    assessment_link,
    vif_form,
    corporate_shareholder_letter,
    reliance_letter_template,
  };
}

function wrapEmailHtmlDocument(innerHtml) {
  const inner = innerHtml || '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="font-family:system-ui,-apple-system,sans-serif;line-height:1.55;font-size:15px;color:#111827;">${inner}</body></html>`;
}

const AML_DOCUMENTS_BROCHURE_FOLDER = 'aml-documents';

/**
 * Public VIF form URL from brochure_files (same source as GET /uploads/aml-documents).
 * Prefers a file whose name contains "vif" (case-insensitive); otherwise uses the newest row in the folder.
 */
async function resolveVifFormUrlFromAmlDocuments(dbClient) {
  try {
    const rows = await brochureFileRepo.listByFolder(dbClient, AML_DOCUMENTS_BROCHURE_FOLDER);
    if (!rows || !rows.length) return '';
    const vifNamed = rows.filter((r) => /\bvif\b/i.test(String(r.fileName || '')));
    const pick = (vifNamed.length ? vifNamed : rows)[0];
    return str(pick?.fileUrl) || '';
  } catch (e) {
    logger.warn('resolveVifFormUrlFromAmlDocuments failed', { err: e?.message || e });
    return '';
  }
}

/**
 * Loads client AML profile state for onboarding email (same links as auto unified send).
 */
async function loadOnboardingEmailAssembly(dbClient, clientId, profileId, context) {
  const clientRow = await clientRepo.findById(dbClient, clientId);
  const emailTo = str(clientRow?.email);
  const baseExtracted = context.extracted || {};
  const extracted = {
    ...baseExtracted,
    hasRelianceLetter: clientRow ? effectiveHasRelianceLetter(clientRow, baseExtracted) : false,
  };
  const metaJson =
    context?.metaJson && typeof context.metaJson === 'object' ? context.metaJson : {};
  const requiresVif = computeRequiresVifFromExtracted(extracted);
  const hasCorporateShareholderOver25 = hasCorporateShareholderOver25Percent(extracted);
  const requiresCorporateShareholderData = computeRequiresCorporateShareholderLetterFromExtracted(extracted);
  const paReliance = clientRow
    ? isPaClientWithRelianceEffective(clientRow, extracted, metaJson)
    : isPaClientWithRelianceEffective(null, extracted, metaJson);
  const skipIdv = clientRow ? shouldSkipIdv(clientRow, extracted, metaJson) : false;
  const skipQuestionnairePaRelianceOneOff = resolvePaRelianceOneOffForQuestionnaire(clientRow, {
    extracted,
    metaJson,
  });
  const vifVariant = resolveVifServiceVariant(metaJson, requiresVif);
  const directorsNeedingIpnDescription = formatDirectorsNeedingIpnNames(extracted);
  const corporateShareholderInIreland = resolveCorporateShareholderIrelandRegion(extracted);

  const showCorporateShareholderInEmailAuto = requiresCorporateShareholderData && !paReliance;
  const showRelianceLetterTemplateAuto =
    paReliance || extracted.hasRelianceLetter === true;
  const showVifAuto = requiresVif;
  const includeAmlLinksAuto = !skipIdv;

  const assessment = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  let questionnaireUrl = '';
  if (assessment?.accessToken && assessment.externalAssessmentId != null) {
    const plain = tokenVault.tryUnseal(assessment.accessToken);
    if (plain) {
      questionnaireUrl = amlService.getAssessmentClientUrl(assessment.externalAssessmentId, plain);
    }
  }

  const vifDemoUrl = await resolveVifFormUrlFromAmlDocuments(dbClient);

  const idvRows = await amlIdvSessionRepo.listByProfileId(dbClient, profileId);
  const parties = await amlPartyRepo.listByProfileId(dbClient, profileId);
  const idvPayload = [];
  const amlLines = [];

  for (const s of idvRows) {
    const party = parties.find((p) => sameId(p.id, s.amlPartyId));
    const tokenPlain = tokenVault.tryUnseal(s.accessToken);
    const url =
      tokenPlain && s.externalSessionId
        ? amlService.getSessionUrl(s.externalSessionId, tokenPlain)
        : null;
    const src = party?.sourceData || {};
    let lineLabel = 'Party';
    if (party?.partyType === 'director') {
      lineLabel = `Director – ${directorDisplayName(src)}`;
    } else if (party?.partyType === 'shareholder') {
      lineLabel = `Shareholder – ${shareholderDisplayName(src)}`;
    }
    idvPayload.push({
      label: lineLabel,
      url,
      externalSessionId: s.externalSessionId,
    });
    if (url && includeAmlLinksAuto) {
      amlLines.push(`- ${lineLabel}`);
      amlLines.push(`  ${url}`);
      amlLines.push(`  IDV Session Id: ${s.externalSessionId}`);
      amlLines.push('');
    }
  }

  const contact = str(clientRow?.contactName || clientRow?.primaryContactName);
  const firstName = contact.split(/\s+/).filter(Boolean)[0] || 'there';

  const amlLinesText = amlLines.length ? amlLines.join('\n').trimEnd() : '';

  return {
    clientRow,
    emailTo,
    firstName,
    profileId,
    requiresVif,
    requiresCorporateShareholderData,
    showCorporateShareholderInEmailAuto,
    showRelianceLetterTemplateAuto,
    showVifAuto,
    includeAmlLinksAuto,
    paReliance,
    skipQuestionnairePaRelianceOneOff,
    hasCorporateShareholderOver25,
    metaJson,
    extracted,
    vifVariant,
    directorsNeedingIpnDescription,
    corporateShareholderInIreland,
    questionnaireUrl,
    vifDemoUrl,
    amlLinesText,
    idvPayload,
    assessmentExternalId: assessment?.externalAssessmentId ?? null,
  };
}

async function composeOnboardingEmailPackage(dbClient, assembly, flags) {
  const showCorporateShareholder = flags.corporate_shareholder_letter === true;
  const showRelianceLetterTemplate = flags.reliance_letter_template === true;
  const mailName = resolveOnboardingMailBodyName({
    includeAmlLinks: flags.aml_ongoing_verification,
    showVif: flags.vif_form,
    showCorporateShareholder,
    showRelianceLetterTemplate,
  });
  let tpl = await emailMailBodyRepo.findByName(dbClient, mailName);
  if (!tpl) {
    tpl = await emailMailBodyRepo.findByName(dbClient, 'Send AML Link');
  }
  if (!tpl) {
    const err = new Error('No email template configured for AML onboarding (email_mail_bodies)');
    err.statusCode = 500;
    throw err;
  }

  const paReliance = assembly.paReliance === true;
  const vifActive = flags.vif_form === true;
  const vifVariantForBody = !vifActive
    ? 'none'
    : assembly.requiresVif && assembly.vifVariant && assembly.vifVariant !== 'none'
      ? assembly.vifVariant
      : resolveVifServiceVariant(assembly.metaJson || {}, true);
  const { text: body, html: bodyHtml } = buildFormationOnboardingEmailBodies({
    firstName: assembly.firstName,
    questionnaireUrl: assembly.questionnaireUrl,
    flags,
    paReliance,
    skipQuestionnairePaRelianceOneOff: assembly.skipQuestionnairePaRelianceOneOff === true,
    extracted: assembly.extracted || {},
    requiresVif: vifActive,
    vifVariant: vifVariantForBody,
    vifFormUrl: assembly.vifDemoUrl,
    directorsNeedingIpnDescription: assembly.directorsNeedingIpnDescription,
    idvPayload: assembly.idvPayload || [],
    corporateSection: showCorporateShareholder && !paReliance,
    relianceLetterSection: showRelianceLetterTemplate,
    corporateShareholderInIreland: assembly.corporateShareholderInIreland,
  });

  const subject = resolveUnifiedOnboardingEmailSubject(flags);
  const html = bodyHtml;

  return {
    subject,
    body,
    html,
    tpl,
    idvPayload: assembly.idvPayload,
    mailBodyName: mailName,
  };
}

function buildWebhookUrl() {
  if (!WEBHOOK_BASE) return null;
  return `${WEBHOOK_BASE}/api/v1/aml/webhooks`;
}

function sanitizeProfileForApi(profile) {
  if (!profile) return null;
  return {
    id: profile.id,
    clientId: profile.clientId,
    status: profile.status,
    externalClientId: profile.externalClientId,
    jurisdiction: profile.jurisdiction,
    engagementType: profile.engagementType,
    dueDiligenceLevel: profile.dueDiligenceLevel,
    lastSyncedAt: profile.lastSyncedAt,
    lastError: profile.lastError,
  };
}

/**
 * Recompute aml_profiles.status from parties, IDV sessions, and assessments.
 * When AML HQ GET /clients reports a final approved client status (`complete`, etc.), that wins
 * over local party / questionnaire / IDV stage rules (see `isAmlHqClientStatusApprovedComplete`).
 */
async function recomputeProfileStatus(dbClient, profileId, remoteClientPayload = null) {
  const profile = await amlProfileRepo.findById(dbClient, profileId);
  if (!profile) return profile;
  if (!profile.externalClientId) return profile;

  if (remoteClientPayload) {
    const hqFields = extractAmlHqClientUiFields(remoteClientPayload);
    if (isAmlHqClientStatusApprovedComplete(hqFields?.clientStatus)) {
      if (String(profile.status || '').toLowerCase() !== 'completed') {
        await amlProfileRepo.updateStatus(dbClient, profileId, 'completed', null);
      }
      return amlProfileRepo.findById(dbClient, profileId);
    }
  }

  const clientRow = profile.clientId ? await clientRepo.findById(dbClient, profile.clientId) : null;
  const stored = clientRow
    ? await loadStoredContextForClient(dbClient, profile.clientId)
    : { extracted: {}, metaJson: {} };
  const baseEx = stored.extracted || {};
  const storedMeta = stored.metaJson && typeof stored.metaJson === 'object' ? stored.metaJson : {};
  const extracted = {
    ...baseEx,
    hasRelianceLetter: clientRow ? effectiveHasRelianceLetter(clientRow, baseEx) : false,
  };
  const idvExempt = clientRow ? shouldSkipIdv(clientRow, extracted, storedMeta) : false;

  const parties = await amlPartyRepo.listByProfileId(dbClient, profileId);
  const naturalParties = parties.filter((p) => !p.isCorporate && p.externalPartyId);
  const idvRows = await amlIdvSessionRepo.listByProfileId(dbClient, profileId);
  const assessment = await amlAssessmentRepo.findByProfileId(dbClient, profileId);

  const noNaturalParties = naturalParties.length === 0;
  let allIdvDone = noNaturalParties || idvExempt;
  if (!noNaturalParties && !idvExempt) {
    const completedForNatural = naturalParties.filter((p) => {
      const sessions = idvRows.filter((s) => sameId(s.amlPartyId, p.id));
      if (sessions.length === 0) return false;
      return sessions.some((s) => s.status === 'completed');
    });
    allIdvDone = completedForNatural.length === naturalParties.length;
  }

  let next = profile.status;
  if (!idvExempt && !noNaturalParties && !allIdvDone) {
    const anyIdv = idvRows.length > 0;
    next = anyIdv ? 'idv_pending' : 'synced';
  } else if (allIdvDone && assessment) {
    const ast = String(assessment.status || '').toLowerCase();
    if (ast === 'completed') next = 'completed';
    else next = isClientQuestionnaireTemplateConfigured() ? 'risk_pending' : 'completed';
  } else if (allIdvDone && isClientQuestionnaireTemplateConfigured() && !assessment) {
    next = 'idv_complete';
  } else if (allIdvDone) {
    next = 'completed';
  }

  if (next !== profile.status) {
    await amlProfileRepo.updateStatus(dbClient, profileId, next, null);
  }
  return amlProfileRepo.findById(dbClient, profileId);
}

/**
 * Pending stage to activate after CRM AML profile is approved (was hardcoded `aml_received`).
 * Templates now use suffixed keys, e.g. `aml_received_company`, `aml_approved_branch_formation`.
 * - `^aml_(received|approved)` — legacy `aml_received`, `aml_received_*`, `aml_approved_*` (not `aml_sent`).
 * - `^documents_aml_received` — older branch seeds (e.g. migration 106) using `documents_aml_received*`.
 */
const AML_POST_APPROVAL_STAGE_SQL = `(
       oss.stage_key ~ '^aml_(received|approved)'
    OR oss.stage_key ~ '^documents_aml_received'
  )`;

/** All pending “AML received / approved” workflow stages for this client → active (idempotent). */
async function activatePendingAmlReceivedStagesForClient(client, clientId) {
  const cid = normalizeId(clientId);
  if (!cid || !isValidId(cid)) return 0;
  const res = await client.query(
    `UPDATE order_service_stages oss
     SET status = 'active',
         started_at = COALESCE(oss.started_at, NOW())
     FROM order_services os
     INNER JOIN orders o ON o.id = os.order_id
     WHERE oss.order_service_id = os.id
       AND o.client_id = $1
       AND ${AML_POST_APPROVAL_STAGE_SQL}
       AND oss.status = 'pending'
       AND (os.is_active IS NULL OR os.is_active = true)
       AND (o.status IS NULL OR LOWER(CAST(o.status AS TEXT)) <> 'cancelled')`,
    [cid]
  );
  return res.rowCount || 0;
}

/**
 * Activate matching order AML stages when CRM profile is `completed` or AML HQ `client.status` is
 * a final approval (`complete`, etc.), and HQ is not still `inprogress`/`pending`.
 * Reuses `remoteClientPayload` when provided.
 */
async function maybeSyncOrderStagesAfterAmlClientApproved(client, profile, remoteClientPayload) {
  try {
    if (!profile?.clientId) return;

    let remote = remoteClientPayload;
    if (!remote && profile.externalClientId) {
      if (String(process.env.AML_UI_SKIP_REMOTE_CLIENT_FETCH || '').toLowerCase() === 'true') {
        await activatePendingAmlReceivedStagesForClient(client, profile.clientId);
        return;
      }
      try {
        remote = await withAmlRetry(() => amlService.getClient(profile.externalClientId), {
          label: 'amlStages_sync_getClient',
          retries: 1,
        });
      } catch (e) {
        logger.warn('maybeSyncOrderStagesAfterAmlClientApproved: getClient failed; skipping stage sync', {
          clientId: profile.clientId,
          err: e?.message,
        });
        return;
      }
    } else if (!remote && !profile.externalClientId) {
      await activatePendingAmlReceivedStagesForClient(client, profile.clientId);
      return;
    }

    const fields = remote ? extractAmlHqClientUiFields(remote) : null;
    const hqApprovedComplete = isAmlHqClientStatusApprovedComplete(fields?.clientStatus);
    const localCompleted = String(profile.status || '').toLowerCase() === 'completed';
    if (!localCompleted && !hqApprovedComplete) return;

    if (fields?.clientStatus) {
      const hqK = canonicalAssessmentStatusKey(fields.clientStatus);
      if (hqK === 'inprogress' || hqK === 'pending') return;
    }

    const n = await activatePendingAmlReceivedStagesForClient(client, profile.clientId);
    if (n > 0) {
      logger.info('Activated AML post-approval order stages after AML approval', {
        clientId: profile.clientId,
        count: n,
      });
    }
  } catch (e) {
    logger.error('maybeSyncOrderStagesAfterAmlClientApproved failed', {
      clientId: profile?.clientId,
      err: e?.message,
    });
  }
}

async function recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId, remoteClientPayload = null) {
  const updated = await recomputeProfileStatus(dbClient, profileId, remoteClientPayload);
  if (updated?.id) {
    await maybeSyncOrderStagesAfterAmlClientApproved(dbClient, updated, remoteClientPayload);
    try {
      await maybeProvisionComplianceFeeForHighRiskClient(dbClient, updated, remoteClientPayload);
    } catch (e) {
      logger.error('maybeProvisionComplianceFeeForHighRiskClient failed', {
        profileId: updated.id,
        clientId: updated.clientId,
        err: e?.message,
      });
    }
  }
  return updated;
}

/**
 * True when every natural person party has at least one IDV session with status completed (or IDV skipped / no naturals).
 */
async function allNaturalPartiesHaveCompletedIdv(dbClient, profileId) {
  const profile = await amlProfileRepo.findById(dbClient, profileId);
  if (!profile?.clientId) return false;
  const clientRow = await clientRepo.findById(dbClient, profile.clientId);
  if (!clientRow) return false;
  const stored = await loadStoredContextForClient(dbClient, profile.clientId);
  const baseEx = stored.extracted || {};
  const extracted = {
    ...baseEx,
    hasRelianceLetter: effectiveHasRelianceLetter(clientRow, baseEx),
  };
  if (shouldSkipIdv(clientRow, extracted, stored.metaJson)) return true;

  const parties = await amlPartyRepo.listByProfileId(dbClient, profileId);
  const naturalParties = parties.filter((p) => !p.isCorporate && p.externalPartyId);
  if (naturalParties.length === 0) return true;

  const idvRows = await amlIdvSessionRepo.listByProfileId(dbClient, profileId);
  const requirePass =
    String(process.env.AML_ASSESSMENT_REQUIRE_IDV_PASS || '').toLowerCase() === 'true';

  const completedForNatural = naturalParties.filter((p) => {
    const sessions = idvRows.filter((s) => sameId(s.amlPartyId, p.id));
    if (sessions.length === 0) return false;
    return sessions.some((s) => {
      if (s.status !== 'completed') return false;
      if (!requirePass) return true;
      const r = String(s.result || '').toLowerCase();
      return r === 'pass' || r === '' || r === 'completed';
    });
  });
  return completedForNatural.length === naturalParties.length;
}

/**
 * Create AML HQ external assessment + local row (no email). Returns API `asm` shape (plain token).
 */
async function createClientQuestionnaireAssessmentRecord(dbClient, profileId, orderContext = {}) {
  const profile = await amlProfileRepo.findById(dbClient, profileId);
  if (!profile?.externalClientId || !profile.clientId) return null;
  const clientRow = await clientRepo.findById(dbClient, profile.clientId);
  if (!clientRow) return null;
  const qcConfig = getClientQuestionnaireAssessmentConfigForEngagement(
    profile.engagementType,
    orderContext
  );
  const templateId = Number(qcConfig.templateId);
  if (!templateId || !Number.isFinite(templateId) || templateId <= 0) return null;
  const extClientId = profile.externalClientId;
  const subjectName = String(clientRow.companyName || clientRow.contactName || 'Client').trim();
  const assignToAsm = amlAssignee();
  const asmBody = {
    templateId: qcConfig.templateId,
    assessmentType: qcConfig.assessmentType,
    subject: subjectName,
    reference: `Client#:${extClientId}`,
    clientId: extClientId,
    expiryDate: null,
    notes: `CRM-CLIENT-${clientRow.id} questionnaire`,
    name: qcConfig.name,
  };
  if (assignToAsm) asmBody.assignTo = assignToAsm;

  let asm;
  try {
    asm = await withAmlRetry(() => amlService.createAssignment(asmBody), {
      label: 'createAssignment_auto',
    });
  } catch (e) {
    logger.error('AML createAssignment failed', {
      profileId,
      clientId: profile.clientId,
      templateId: qcConfig.templateId,
      err: e?.message || e,
    });
    return null;
  }

  const asmId = normalizeAmlHqNumericId(asm?.id);
  if (!asm || asmId == null) {
    logger.error('AML createAssignment returned no usable assessment id', {
      profileId,
      keys: asm && typeof asm === 'object' ? Object.keys(asm) : [],
    });
    return null;
  }
  if (!asm.accessToken) {
    logger.warn(
      'AML createAssignment returned assessment without accessToken — questionnaire link cannot be built',
      {
        profileId,
        externalAssessmentId: asmId,
      }
    );
  }

  const asmRow = await amlAssessmentRepo.create(dbClient, {
    amlProfileId: profile.id,
    externalAssessmentId: asmId,
    templateId: qcConfig.templateId,
    status: asm.status || 'inprogress',
    accessToken: tokenVault.seal(asm.accessToken ?? null),
  });

  const autoCompleteEnv =
    String(process.env.AML_AUTO_COMPLETE_ASSESSMENT || '').toLowerCase() === 'true';
  const skipAutoCompleteForPaSubmit = orderContext.autoSubmitPaRelianceQuestionnaire === true;
  if (autoCompleteEnv && !skipAutoCompleteForPaSubmit) {
    await withAmlRetry(() => amlService.completeAssessment(asmId), {
      label: 'completeAssessment_auto',
    });
    await amlAssessmentRepo.updateStatus(dbClient, asmRow.id, 'completed');
  }

  return { asm, asmRow, qcConfig, clientRow, profile };
}

/**
 * Log + optionally email the AML HQ client questionnaire link (external assessment).
 * AML HQ does not email this link; CRM sends it when AML_SEND_CLIENT_QUESTIONNAIRE_EMAIL=true and SES is configured.
 */
async function notifyClientQuestionnaireLink(
  dbClient,
  clientId,
  clientRow,
  asm,
  qcConfig,
  options = {}
) {
  let skipSmtp = options.skipSmtp === true;
  if (!skipSmtp && dbClient) {
    const amlProf = await amlProfileRepo.findByClientId(dbClient, clientId);
    if (amlProf?.onboardingEmailSentAt) {
      skipSmtp = true;
    }
  }
  const plainToken = asm.accessToken != null ? String(asm.accessToken) : '';
  const questionnaireUrl =
    plainToken && asm.id != null ? amlService.getAssessmentClientUrl(asm.id, plainToken) : null;

  let emailed = false;
  const send =
    !skipSmtp &&
    String(process.env.AML_SEND_CLIENT_QUESTIONNAIRE_EMAIL || '').toLowerCase() === 'true';
  const emailTo = str(clientRow.email);
  if (send && emailTo && questionnaireUrl) {
    try {
      const emailService = require('../../infrastructure/email/ses.service');
      const subject =
        str(process.env.AML_CLIENT_QUESTIONNAIRE_EMAIL_SUBJECT) ||
        `Action required: complete your AML questionnaire — ${qcConfig.name}`;
      const text = [
        'Hello,',
        '',
        'Please complete your AML questionnaire using the secure link below:',
        questionnaireUrl,
        '',
        'Thank you,',
        'Company Bureau',
      ].join('\n');
      const html = `<p>Hello,</p><p>Please complete your AML questionnaire using the secure link below:</p><p><a href="${questionnaireUrl}">${questionnaireUrl}</a></p><p>Thank you,<br/>Company Bureau</p>`;
      const r = await emailService.sendMail({ to: emailTo, subject, text, html });
      emailed = !r.skipped;
      if (r.skipped) {
        logger.warn('AML questionnaire email skipped (SES not configured)', { clientId });
      }
    } catch (e) {
      logger.error('AML client questionnaire email failed', { clientId, err: e?.message || e });
    }
  } else if (send && !emailTo) {
    logger.warn('AML questionnaire email requested but client has no email', { clientId });
  }

  await clientActivityService.logClientActivity(
    clientId,
    {
      activityType: 'aml_questionnaire',
      itemKind: 'system',
      referenceCode: 'System',
      title: 'AML client questionnaire link created',
      description: skipSmtp
        ? 'Questionnaire link created — included in CRM onboarding email'
        : emailed
          ? `Questionnaire link emailed to ${emailTo}`
          : questionnaireUrl
            ? 'Questionnaire link created — copy from activity metadata or enable SES + AML_SEND_CLIENT_QUESTIONNAIRE_EMAIL'
            : 'Questionnaire created without link (missing access token)',
      performedByDisplay: 'System',
      activityTag: 'AUTO',
      activityStatus: 'PENDING',
      metadata: {
        externalAssessmentId: asm.id,
        templateId: qcConfig.templateId,
        clientQuestionnaireUrl: questionnaireUrl,
        questionnaireEmailed: emailed,
      },
    },
    dbClient
  );

  return { questionnaireUrl, emailed };
}

/**
 * Create questionnaire immediately after order-form AML setup (before IDV completes).
 */
async function ensureClientQuestionnaireAtOnboarding(dbClient, profileId, amlOrderContext = {}) {
  if (!assessmentTemplateActive()) {
    return { created: false, reason: 'no_template' };
  }
  const existingAsm = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  if (existingAsm) {
    if (amlOrderContext.autoSubmitPaRelianceQuestionnaire === true) {
      try {
        await tryAutoSubmitPaRelianceQuestionnaireIfNeeded(dbClient, profileId, amlOrderContext);
      } catch (e) {
        logger.error('PA reliance: questionnaire auto-submit failed (existing assessment)', {
          profileId,
          err: e?.message || e,
        });
      }
    }
    const plain = tokenVault.tryUnseal(existingAsm.accessToken);
    const questionnaireUrl =
      plain && existingAsm.externalAssessmentId != null
        ? amlService.getAssessmentClientUrl(existingAsm.externalAssessmentId, plain)
        : null;
    return { created: false, reason: 'already_exists', questionnaireUrl };
  }
  const createdBundle = await createClientQuestionnaireAssessmentRecord(
    dbClient,
    profileId,
    amlOrderContext
  );
  if (!createdBundle) {
    return { created: false, reason: 'create_failed' };
  }
  if (amlOrderContext.autoSubmitPaRelianceQuestionnaire === true) {
    try {
      await autoSubmitPaRelianceClientQuestionnaire(
        dbClient,
        profileId,
        createdBundle,
        amlOrderContext.metaJson || {},
        amlOrderContext.extracted ?? null
      );
    } catch (e) {
      logger.error('PA reliance: questionnaire auto-submit failed (onboarding)', {
        profileId,
        err: e?.message || e,
      });
    }
  }
  await notifyClientQuestionnaireLink(
    dbClient,
    createdBundle.profile.clientId,
    createdBundle.clientRow,
    createdBundle.asm,
    createdBundle.qcConfig,
    { skipSmtp: true }
  );
  await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId, null);
  const plain = String(createdBundle.asm.accessToken || '');
  const questionnaireUrl =
    plain && createdBundle.asm.id != null
      ? amlService.getAssessmentClientUrl(createdBundle.asm.id, plain)
      : null;
  return {
    created: true,
    questionnaireUrl,
    externalAssessmentId: createdBundle.asm.id,
  };
}

/**
 * Create AML HQ client questionnaire (external assessment) when template is configured, none exists yet,
 * and all natural parties finished IDV (or IDV exempt). Call after IDV sync / webhooks / ensure.
 * @param {object} [options] - { suppressQuestionnaireSmtp: true } when CRM sends a unified onboarding email instead.
 */
async function ensureRiskAssessmentIfEligible(dbClient, profileId, options = {}) {
  if (!assessmentTemplateActive()) {
    return { triggered: false, reason: 'no_template' };
  }
  const autoSubmitPaReliance = options.autoSubmitPaRelianceQuestionnaire === true;
  const existingAsm = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  if (existingAsm) {
    if (autoSubmitPaReliance) {
      try {
        await tryAutoSubmitPaRelianceQuestionnaireIfNeeded(dbClient, profileId, options);
      } catch (e) {
        logger.error('PA reliance: questionnaire auto-submit failed (post-IDV retry)', {
          profileId,
          err: e?.message || e,
        });
      }
    }
    return { triggered: false, reason: 'already_exists', assessmentId: existingAsm.id };
  }
  const idvGateOk = await allNaturalPartiesHaveCompletedIdv(dbClient, profileId);
  if (!idvGateOk) {
    return { triggered: false, reason: 'idv_not_all_complete' };
  }

  const bundle = await createClientQuestionnaireAssessmentRecord(dbClient, profileId, options);
  if (!bundle) {
    return { triggered: false, reason: 'missing_aml_client' };
  }
  const { asm, qcConfig, clientRow, profile } = bundle;

  if (autoSubmitPaReliance) {
    try {
      await autoSubmitPaRelianceClientQuestionnaire(
        dbClient,
        profileId,
        bundle,
        options.metaJson || {},
        options.extracted ?? null
      );
    } catch (e) {
      logger.error('PA reliance: questionnaire auto-submit failed (post-IDV create)', {
        profileId,
        err: e?.message || e,
      });
    }
  }

  let suppressQuestionnaireSmtp = options.suppressQuestionnaireSmtp === true;
  if (!suppressQuestionnaireSmtp) {
    const profRow = await amlProfileRepo.findById(dbClient, profileId);
    if (profRow?.onboardingEmailSentAt) {
      suppressQuestionnaireSmtp = true;
    }
  }

  const notify = await notifyClientQuestionnaireLink(
    dbClient,
    profile.clientId,
    clientRow,
    asm,
    qcConfig,
    {
      skipSmtp: suppressQuestionnaireSmtp,
    }
  );

  logger.info('AML client questionnaire / assessment created (post-IDV)', {
    profileId,
    clientId: profile.clientId,
    externalAssessmentId: asm.id,
    templateId: qcConfig.templateId,
    emailed: notify.emailed,
  });

  await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profileId, null);
  return {
    triggered: true,
    externalAssessmentId: asm.id,
    localAssessmentRowId: bundle.asmRow.id,
    clientQuestionnaireUrl: notify.questionnaireUrl,
    questionnaireEmailed: notify.emailed,
  };
}

/**
 * One CRM email (SES) after order-form submit: AML IDV links, questionnaire link, optional VIF / lawyer letter text.
 */
async function sendUnifiedAmlClientOnboardingEmail(dbClient, clientId, profileId, context) {
  const prof = await amlProfileRepo.findById(dbClient, profileId);
  if (!prof) return { skipped: 'no_profile' };
  if (prof.onboardingEmailSentAt) {
    return { skipped: 'already_sent' };
  }

  const lockKey2 = advisoryLockKeyFromId(profileId);
  await dbClient.query('SELECT pg_advisory_lock($1::integer, $2::integer)', [
    ONBOARDING_EMAIL_ADVISORY_LOCK_KEY1,
    lockKey2,
  ]);
  try {
    const profLocked = await amlProfileRepo.findById(dbClient, profileId);
    if (!profLocked || profLocked.onboardingEmailSentAt) {
      return { skipped: 'already_sent' };
    }

    const assembly = await loadOnboardingEmailAssembly(dbClient, clientId, profileId, context);
    const emailTo = assembly.emailTo;
    if (!emailTo) {
      logger.warn('Unified AML onboarding email skipped: client has no email', { clientId });
      return { skipped: 'no_email' };
    }

    await amlProfileRepo.updateOnboardingCompliance(dbClient, profileId, {
      requiresVif: assembly.requiresVif,
      requiresCorporateShareholderLetter: assembly.requiresCorporateShareholderData,
    });

    const autoFlags = {
      aml_ongoing_verification: assembly.includeAmlLinksAuto,
      assessment_link: !assembly.paReliance && !assembly.skipQuestionnairePaRelianceOneOff,
      vif_form: assembly.requiresVif,
      corporate_shareholder_letter: assembly.showCorporateShareholderInEmailAuto,
      reliance_letter_template: assembly.showRelianceLetterTemplateAuto,
    };

    let composed;
    try {
      composed = await composeOnboardingEmailPackage(dbClient, assembly, autoFlags);
    } catch (e) {
      if (e.statusCode === 500) {
        logger.error('Unified AML onboarding: no email_mail_bodies template', { err: e.message });
        return { skipped: 'no_template' };
      }
      throw e;
    }

    const { body, subject, html, tpl, idvPayload } = composed;
    const { questionnaireUrl, vifDemoUrl } = assembly;
    const requiresVif = assembly.requiresVif;
    const requiresCorporateShareholderData = assembly.requiresCorporateShareholderData;

    const claimed = await amlProfileRepo.claimOnboardingEmailSentIfUnset(dbClient, profileId);
    if (!claimed) {
      logger.info('Unified AML onboarding email skipped: send already claimed or completed', {
        clientId,
        profileId,
      });
      return { skipped: 'already_sent' };
    }

    try {
      const emailService = require('../../infrastructure/email/ses.service');
      const r = await emailService.sendMail({ to: emailTo, subject, text: body, html });
      if (r.skipped) {
        await amlProfileRepo.updateOnboardingCompliance(dbClient, profileId, {
          onboardingEmailSentAt: null,
        });
        logger.warn('Unified AML onboarding email skipped (SES not configured)', { clientId });
        return { skipped: 'email_not_configured' };
      }
    } catch (e) {
      await amlProfileRepo.updateOnboardingCompliance(dbClient, profileId, {
        onboardingEmailSentAt: null,
      });
      logger.error('Unified AML onboarding email failed', { clientId, err: e?.message || e });
      return { skipped: 'send_error', error: e?.message };
    }

    try {
      await amlProfileRepo.updateOnboardingCompliance(dbClient, profileId, {
        onboardingEmailMailBodyId: tpl.id,
        lastOnboardingIdvPayload: idvPayload,
        lastOnboardingAssessmentUrl: questionnaireUrl || null,
        lastOnboardingVifUrl:
          requiresVif && assembly.vifVariant !== 'pps_only' ? vifDemoUrl || null : null,
      });

      await clientActivityService.logClientActivity(
        clientId,
        {
          activityType: 'aml_onboarding_package',
          itemKind: 'system',
          referenceCode: 'System',
          title: 'AML onboarding email sent (CRM)',
          description: `Onboarding package emailed to ${emailTo} (template: ${tpl.name})`,
          performedByDisplay: 'System',
          activityTag: 'AUTO',
          activityStatus: 'COMPLETED',
          metadata: {
            amlProfileId: profileId,
            mailBodyId: tpl.id,
            mailBodyName: tpl.name,
            requiresVif,
            requiresCorporateShareholderLetter: requiresCorporateShareholderData,
            questionnaireUrl,
            idvCount: idvPayload.length,
          },
        },
        dbClient
      );
    } catch (metaErr) {
      logger.error('Unified AML onboarding: email sent but metadata/activity persist failed', {
        clientId,
        profileId,
        err: metaErr?.message || metaErr,
      });
    }

    return { sent: true, mailBodyId: tpl.id };
  } finally {
    await dbClient.query('SELECT pg_advisory_unlock($1::integer, $2::integer)', [
      ONBOARDING_EMAIL_ADVISORY_LOCK_KEY1,
      lockKey2,
    ]);
  }
}

/**
 * Pull IDV session status/result from AML HQ GET /clients/{id} (party idvSession*) and optional GET /idvsessions/{id}.
 * Updates aml_idv_sessions and recomputes profile status (e.g. idv_pending → idv_complete when all parties completed).
 */
async function syncIdvSessionsFromAmlHq(dbClient, profileId) {
  const profile = await amlProfileRepo.findById(dbClient, profileId);
  if (!profile?.externalClientId) {
    return { ok: true, updated: 0, skipped: 'no_external_client', remoteClient: null };
  }

  let remote;
  try {
    remote = await withAmlRetry(() => amlService.getClient(profile.externalClientId), {
      label: 'syncIdv_getClient',
      retries: 2,
    });
  } catch (e) {
    logger.warn('AML IDV sync getClient failed', { profileId, err: e?.message });
    return { ok: false, updated: 0, error: e?.message || String(e), remoteClient: null };
  }

  const parties = remote?.parties || remote?.Parties;
  if (!Array.isArray(parties)) {
    return { ok: true, updated: 0, skipped: 'no_parties_array', remoteClient: remote };
  }

  const localParties = await amlPartyRepo.listByProfileId(dbClient, profileId);
  const idvRows = await amlIdvSessionRepo.listByProfileId(dbClient, profileId);
  let updated = 0;

  for (const lp of localParties) {
    if (!lp.externalPartyId || lp.isCorporate) continue;
    const rp = parties.find((p) => sameAmlHqNumericId(p.id ?? p.Id, lp.externalPartyId));
    if (!rp) continue;
    const sid = pickPartyIdvSessionId(rp);
    if (sid == null) continue;
    const row = idvRows.find(
      (s) =>
        sameId(s.amlPartyId, lp.id) &&
        sameAmlHqNumericId(s.externalSessionId, sid)
    );
    if (!row) continue;

    let finalStatus = mapRemoteIdvStatusToLocal(pickPartyIdvSessionStatus(rp));
    let finalResult = pickPartyIdvSessionResult(rp);

    if ((finalStatus === 'completed' || finalStatus === 'awaiting_review') && !finalResult) {
      try {
        const detail = await withAmlRetry(() => amlService.getIdvSession(sid), {
          label: 'syncIdv_getIdvSession',
          retries: 1,
        });
        const inner = detail?.idvSession || detail?.IdvSession || detail;
        if (inner?.result != null && inner.result !== '') finalResult = String(inner.result);
        const innerSt = inner?.status ?? inner?.Status;
        if (innerSt) finalStatus = mapRemoteIdvStatusToLocal(innerSt);
      } catch (pollErr) {
        logger.warn('AML IDV getIdvSession during sync failed', { sid, err: pollErr?.message });
      }
    }

    const resultNorm = finalResult ?? null;
    if (finalStatus === row.status && (resultNorm || null) === (row.result || null)) continue;

    await amlIdvSessionRepo.updateStatus(dbClient, row.id, {
      status: finalStatus,
      result: resultNorm,
      webhookLastEventAt: null,
    });
    updated += 1;
  }

  await amlProfileRepo.touchLastSyncedAt(dbClient, profile.id);
  await syncLocalAssessmentStatusFromRemoteClient(dbClient, profileId, remote);
  await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profile.id, remote);

  let assessmentAuto = { triggered: false, reason: 'not_attempted' };
  try {
    const paOpts = await buildPaRelianceEnsureOptionsForProfile(dbClient, profileId);
    assessmentAuto = await ensureRiskAssessmentIfEligible(dbClient, profileId, paOpts);
  } catch (e) {
    logger.error('AML auto risk assessment after IDV sync failed', {
      profileId,
      err: e?.message || e,
    });
    assessmentAuto = { triggered: false, reason: 'error', error: e?.message || String(e) };
  }

  return { ok: true, updated, assessmentAuto, remoteClient: remote };
}

function resolveSyncIdvFromRemote(querySyncIdv, profileStatus) {
  if (querySyncIdv === '0' || querySyncIdv === 'false') return false;
  if (querySyncIdv === '1' || querySyncIdv === 'true') return true;
  if (String(process.env.AML_SYNC_IDV_ON_SUMMARY || 'true').toLowerCase() === 'false') return false;
  return ['idv_pending', 'idv_complete'].includes(profileStatus);
}

function assessmentTemplateActive() {
  return isClientQuestionnaireTemplateConfigured();
}

function truncateDiagnosticsPayload(data, max = 2000) {
  if (data == null) return undefined;
  try {
    if (typeof data === 'string') {
      return data.length <= max ? data : { _truncated: true, preview: data.slice(0, max) };
    }
    const s = JSON.stringify(data);
    if (s.length <= max) return JSON.parse(s);
    return { _truncated: true, preview: s.slice(0, max) };
  } catch {
    return { _nonSerializable: true };
  }
}

function serializeAmlErrorForDiagnostics(err) {
  return {
    code: err?.code || 'AML_ORCHESTRATION_FAILED',
    message: err?.message || String(err),
    statusCode: err?.statusCode || err?.status || null,
    amlOperationLabel: err?.amlOperationLabel || null,
    responseBody: truncateDiagnosticsPayload(err?.data),
  };
}

/**
 * Environment and connectivity checks (runs authenticate when credentials exist).
 */
async function collectAmlPipelinePreflight() {
  const creds = getAmlHqCredentials();
  const tokenStorageBlocker = tokenVault.getAmlTokenStorageBlocker();
  const out = {
    amlApiUrl: creds.apiUrl,
    credentialsConfigured: hasAmlHqCredentials(),
    credentialsSharedForAutoAndManual: true,
    credentialsEnvHint:
      'Set AML_USERNAME and AML_PASSWORD. Same values are used for post-submit auto sync and for POST .../aml/sync.',
    assessmentTemplateId: assessmentTemplateActive()
      ? resolveClientQuestionnaireTemplateId()
      : null,
    assessmentTemplateConfigured: assessmentTemplateActive(),
    webhookPublicBaseConfigured: Boolean(WEBHOOK_BASE),
    assigneeConfigured: Boolean(amlAssignee()),
    amlWorkerExplicitlyDisabled: isAmlWorkerExplicitlyDisabled(),
    amlRemoteWorker: isAmlRemoteWorkerEnabled(),
    postSubmitUsesBullQueue: shouldEnqueueAmlJobs(),
    amlQueueFallbackUnlessDisabled:
      String(process.env.AML_QUEUE_FALLBACK_INLINE || 'true').toLowerCase() !== 'false',
    amlAutomaticPostSubmitEnabled: isAmlAutomaticSyncEnabled(),
    tokenStorageBlocker,
    tokenStorageReady: !tokenStorageBlocker,
    note: 'When postSubmitUsesBullQueue is true, jobs need a BullMQ worker (same process unless ENABLE_AML_WORKER=false, then set AML_REMOTE_WORKER=true and run a worker elsewhere). Otherwise post-submit AML runs inline in the API, like POST .../aml/sync.',
  };
  out.authenticateOk = false;
  out.authenticateError = null;
  if (!out.credentialsConfigured) {
    return out;
  }
  try {
    await amlService.authenticate();
    out.authenticateOk = true;
  } catch (e) {
    out.authenticateError = e?.message || String(e);
    if (e?.statusCode) out.authenticateError = `${out.authenticateError} (HTTP ${e.statusCode})`;
  }
  return out;
}

function computeAmlBreakpoints(contextSnapshot, preflight) {
  const items = [];
  if (preflight.tokenStorageBlocker) {
    items.push({
      id: 'aml_token_storage',
      severity: 'error',
      detail: preflight.tokenStorageBlocker,
    });
  }
  if (!preflight.amlAutomaticPostSubmitEnabled) {
    items.push({
      id: 'aml_auto_submit_disabled',
      severity: 'info',
      detail:
        'AML_POST_SUBMIT_SYNC_ENABLED is false: order-form / manual client create will not trigger auto AML. Use POST .../aml/sync or .../aml/manual-process to run AML.',
    });
  }
  if (!preflight.postSubmitUsesBullQueue) {
    items.push({
      id: 'aml_post_submit_inline',
      severity: 'info',
      detail:
        'Post-submit AML runs inline in the API (worker disabled and AML_REMOTE_WORKER not set). No BullMQ consumer required on this host.',
    });
  } else if (preflight.amlWorkerExplicitlyDisabled && preflight.amlRemoteWorker) {
    items.push({
      id: 'aml_remote_worker_required',
      severity: 'info',
      detail:
        'API enqueues AML jobs to Redis; a separate process must run the AML worker against the same Redis (ENABLE_AML_WORKER=true there).',
    });
  }
  if (!contextSnapshot.clientRow.enquiryId) {
    items.push({
      id: 'missing_enquiry_link',
      severity: 'warn',
      detail:
        'Client has no enquiryId; formation directors/shareholders are not loaded (orchestration uses an empty party list).',
    });
  } else if (!contextSnapshot.leadId) {
    items.push({
      id: 'enquiry_without_lead',
      severity: 'warn',
      detail: 'No lead for this enquiry; formation company data cannot be resolved.',
    });
  }
  if ((contextSnapshot.directorsCount || 0) + (contextSnapshot.shareholdersCount || 0) === 0) {
    items.push({
      id: 'no_parties_from_formation',
      severity: 'info',
      detail:
        'Zero directors and shareholders in stored context; AML HQ client may sync without parties or IDV until formation data exists.',
    });
  }
  if (!preflight.assessmentTemplateConfigured) {
    items.push({
      id: 'no_assessment_template',
      severity: 'info',
      detail:
        'AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID (or legacy AML_ASSESSMENT_TEMPLATE_ID) is unset; post-IDV questionnaire createAssignment is skipped.',
    });
  }
  if (contextSnapshot.skipIdv) {
    items.push({
      id: 'idv_skipped_by_rule',
      severity: 'info',
      detail: 'IDV is skipped for this client (PA + reliance letter from CRM or order form).',
    });
  }
  return items;
}

async function buildAmlContextSnapshot(dbClient, clientId) {
  const cid = normalizeId(clientId);
  const clientRow = cid && isValidId(cid) ? await clientRepo.findById(dbClient, cid) : null;
  if (!clientRow) {
    return { clientRow: null };
  }
  const stored = await loadStoredContextForClient(dbClient, cid);
  const baseExtracted = stored.extracted || {
    directors: [],
    shareholders: [],
    hasRelianceLetter: false,
    clientType: null,
    formationSubtype: null,
  };
  const extracted = {
    ...baseExtracted,
    hasRelianceLetter: effectiveHasRelianceLetter(clientRow, baseExtracted),
  };
  const jurisdiction = await resolveJurisdictionCode(dbClient, {
    extracted,
    metaJson: stored.metaJson || {},
  });
  const skipIdv = shouldSkipIdv(clientRow, extracted, stored.metaJson);
  const directors = Array.isArray(extracted.directors) ? extracted.directors : [];
  const shareholders = Array.isArray(extracted.shareholders) ? extracted.shareholders : [];
  return {
    clientRow: {
      id: clientRow.id,
      companyName: clientRow.companyName,
      enquiryId: clientRow.enquiryId,
      clientType: clientRow.clientType,
      email: clientRow.email,
    },
    leadId: stored.leadId,
    directorsCount: directors.length,
    shareholdersCount: shareholders.length,
    hasRelianceLetter: extracted.hasRelianceLetter === true,
    formationSubtype: extracted.formationSubtype,
    resolvedJurisdiction: jurisdiction,
    skipIdv,
  };
}

async function fetchSanitizedProfileForClient(clientId) {
  const dbClient = await pool.connect();
  try {
    const p = await amlProfileRepo.findByClientId(dbClient, clientId);
    return sanitizeProfileForApi(p);
  } finally {
    dbClient.release();
  }
}

/**
 * Same AML pipeline as ensureAmlProfileForClient, with preflight, context snapshot, and structured errors for debugging.
 * Does not change queue or order-form behaviour.
 */
async function manualProcessAmlForClient(clientId, ctx = {}) {
  const preflight = await collectAmlPipelinePreflight();
  const dbClient = await pool.connect();
  let contextSnapshot;
  try {
    contextSnapshot = await buildAmlContextSnapshot(dbClient, clientId);
  } finally {
    dbClient.release();
  }

  if (!contextSnapshot.clientRow) {
    return {
      success: false,
      preflight,
      contextSnapshot: null,
      breakpoints: [],
      error: { code: 'CLIENT_NOT_FOUND', message: `No client with id ${clientId}` },
    };
  }

  const breakpoints = computeAmlBreakpoints(contextSnapshot, preflight);

  if (preflight.tokenStorageBlocker) {
    return {
      success: false,
      preflight,
      contextSnapshot,
      breakpoints,
      error: {
        code: 'AML_TOKEN_STORAGE_NOT_CONFIGURED',
        message: preflight.tokenStorageBlocker,
      },
    };
  }

  if (!preflight.credentialsConfigured) {
    return {
      success: false,
      preflight,
      contextSnapshot,
      breakpoints,
      error: {
        code: 'AML_CREDENTIALS_MISSING',
        message:
          'Set AML_USERNAME and AML_PASSWORD. These credentials are shared by automatic post-submit sync and manual POST .../aml/sync.',
      },
    };
  }

  if (!preflight.authenticateOk) {
    return {
      success: false,
      preflight,
      contextSnapshot,
      breakpoints,
      error: {
        code: 'AML_AUTHENTICATION_FAILED',
        message: preflight.authenticateError || 'AML HQ authentication failed.',
      },
    };
  }

  try {
    const result = await ensureAmlProfileForClient(clientId, ctx);
    return {
      success: true,
      preflight,
      contextSnapshot,
      breakpoints,
      ok: result.ok,
      profile: result.profile,
    };
  } catch (apiErr) {
    const profile = await fetchSanitizedProfileForClient(clientId);
    return {
      success: false,
      preflight,
      contextSnapshot,
      breakpoints,
      error: serializeAmlErrorForDiagnostics(apiErr),
      profile,
    };
  }
}

/**
 * Merge stored + incoming AML extracted payloads without letting empty party arrays
 * from a sparse revision overwrite directors/shareholders from the normalized submission.
 */
function mergeAmlExtractedContext(storedExtracted, incomingExtracted) {
  const stored = storedExtracted && typeof storedExtracted === 'object' ? storedExtracted : {};
  const incoming = incomingExtracted && typeof incomingExtracted === 'object' ? incomingExtracted : {};
  const merged = {
    hasRelianceLetter: false,
    clientType: null,
    formationSubtype: null,
    ...stored,
    ...incoming,
  };

  const preferStoredNonEmptyPartyArray = (camelKey, snakeKey) => {
    const incCamel = Array.isArray(incoming[camelKey]) ? incoming[camelKey] : null;
    const incSnake = snakeKey && Array.isArray(incoming[snakeKey]) ? incoming[snakeKey] : null;
    const storedCamel = Array.isArray(stored[camelKey]) ? stored[camelKey] : null;
    const storedSnake = snakeKey && Array.isArray(stored[snakeKey]) ? stored[snakeKey] : null;
    const incomingHas =
      (incCamel && incCamel.length > 0) || (incSnake && incSnake.length > 0);
    const storedHas =
      (storedCamel && storedCamel.length > 0) || (storedSnake && storedSnake.length > 0);
    if (!incomingHas && storedHas) {
      merged[camelKey] =
        storedCamel && storedCamel.length > 0
          ? storedCamel
          : storedSnake && storedSnake.length > 0
            ? storedSnake
            : [];
      if (snakeKey) delete merged[snakeKey];
    }
  };

  preferStoredNonEmptyPartyArray('directors');
  preferStoredNonEmptyPartyArray('shareholders');
  preferStoredNonEmptyPartyArray('beneficialOwners', 'beneficial_owners');

  if (!Array.isArray(merged.beneficialOwners) || merged.beneficialOwners.length === 0) {
    if (Array.isArray(merged.beneficial_owners) && merged.beneficial_owners.length > 0) {
      merged.beneficialOwners = merged.beneficial_owners;
    }
  }

  return merged;
}

function synthesizeAmlDirectorFromOrderFormMeta(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return null;
  const cod =
    metaJson.company_details && typeof metaJson.company_details === 'object'
      ? metaJson.company_details
      : {};
  const cd =
    metaJson.client_details && typeof metaJson.client_details === 'object'
      ? metaJson.client_details
      : {};
  const cust =
    metaJson.customer_details && typeof metaJson.customer_details === 'object'
      ? metaJson.customer_details
      : {};
  const yd =
    metaJson.your_details && typeof metaJson.your_details === 'object' ? metaJson.your_details : {};
  const name =
    str(cod.contact_name) ||
    str(cod.director_name) ||
    str(cod.signatory_name) ||
    str(cust.name) ||
    str(cust.contact_name) ||
    str(yd.name) ||
    str(metaJson.contact_name) ||
    str(metaJson.name) ||
    str(cd.name);
  const email =
    str(cod.email) ||
    str(cd.email) ||
    str(cust.email) ||
    str(yd.email) ||
    str(metaJson.email);
  if (!name && !email) return null;
  return {
    full_name: name || email,
    name: name || email,
    email: email || undefined,
  };
}

/** Resolve directors/shareholders/UBOs for AML HQ from revision extracted + any normalized meta shape. */
function collectAmlExtractedPartiesForEnsure(context) {
  const fromExtracted = collectPartyArraysFromAmlExtracted(context?.extracted);
  const fromMeta = collectPartyArraysFromOrderFormMeta(context?.metaJson);

  let directors = pickFirstNonEmptyPartyArray(fromExtracted.directors, fromMeta.directors);
  let shareholders = pickFirstNonEmptyPartyArray(
    fromExtracted.shareholders,
    fromMeta.shareholders
  );
  let beneficialOwners = pickFirstNonEmptyPartyArray(
    fromExtracted.beneficialOwners,
    fromMeta.beneficialOwners
  );

  if (!directors.length && !shareholders.length && !beneficialOwners.length) {
    const synth = synthesizeAmlDirectorFromOrderFormMeta(context?.metaJson);
    if (synth) directors = [synth];
  }

  return { directors, shareholders, beneficialOwners };
}

function amlPartyPersonKey(row) {
  if (!row || typeof row !== 'object') return null;
  const ext = externalIdForAmlParty(row);
  if (ext) return `id:${ext.toLowerCase()}`;
  const name = str(row.full_name || row.name).toLowerCase();
  return name ? `name:${name}` : null;
}

function isPlaceholderAmlPartyName(name, fallbackLabel) {
  const n = str(name).toLowerCase();
  const f = str(fallbackLabel).toLowerCase();
  return !n || n === f;
}

/** AML HQ reference data codes (GET /referencedata/clientpartytypes) — not CRM `aml_parties.party_type`. */
function amlHqClientPartyTypeForCreate(localPartyType) {
  const t = String(localPartyType || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (t === 'ubo' || t === 'beneficial_owner' || t === 'beneficialowner') return 'beneficial_owner';
  if (t === 'director') return 'director';
  if (t === 'shareholder') return 'shareholder';
  return t || 'other';
}

function amlPartyIdFromCreateResponse(amlParty) {
  return normalizeAmlHqNumericId(amlParty?.id ?? amlParty?.Id);
}

function amlApiErrorMessage(err) {
  const data = err?.data ?? err?.body;
  if (data && typeof data === 'object') {
    return String(data.Message || data.message || err?.message || '');
  }
  return String(err?.message || err || '');
}

async function resolveLocalAmlPartyForEnsure(dbClient, userRef) {
  const existing = await amlPartyRepo.findByUserRef(dbClient, userRef);
  if (!existing) return null;
  if (!normalizeAmlHqNumericId(existing.externalPartyId)) {
    await amlPartyRepo.deleteById(dbClient, existing.id);
    return null;
  }
  return existing;
}

/**
 * Create AML HQ parties + local aml_parties from extracted directors/shareholders when missing.
 * Idempotent via user_ref. Uses AML HQ numeric party ids for external_party_id, UUIDs for local row ids.
 */
async function ensureAmlPartiesFromExtracted(dbClient, clientId, profile, context) {
  const extClientId = profile?.externalClientId;
  if (!extClientId) return;

  const { directors, shareholders, beneficialOwners } = collectAmlExtractedPartiesForEnsure(context);
  if (!directors.length && !shareholders.length && !beneficialOwners.length) return;

  logger.info('AML ensure parties from extracted', {
    clientId,
    extClientId,
    directors: directors.length,
    shareholders: shareholders.length,
    beneficialOwners: beneficialOwners.length,
  });

  const seenPersonKeys = new Set();
  const trackPerson = (row) => {
    const k = amlPartyPersonKey(row);
    if (k) seenPersonKeys.add(k);
  };

  const createClientPartyWithExternalIdFallback = async (partyBody, label) => {
    try {
      return await withAmlRetry(() => amlService.createClientParty(extClientId, partyBody), {
        label,
      });
    } catch (err) {
      const msg = amlApiErrorMessage(err).toLowerCase();
      const duplicateExternalId =
        !!partyBody?.externalId &&
        (msg.includes('externalid') ||
          msg.includes('external id') ||
          (msg.includes('duplicate') && msg.includes('external')) ||
          (msg.includes('already exists') && msg.includes('external')));
      if (!duplicateExternalId) throw err;

      const retryBody = { ...partyBody };
      delete retryBody.externalId;
      logger.warn('AML party create retrying without externalId due to duplicate validation', {
        clientId,
        userRef: partyBody.userRef,
        clientPartyType: partyBody.clientPartyType,
      });
      return withAmlRetry(() => amlService.createClientParty(extClientId, retryBody), {
        label: `${label}_without_external_id`,
      });
    }
  };

  for (let i = 0; i < directors.length; i += 1) {
    const d = directors[i];
    const userRef = `CRM-${clientId}-director-${i}`;
    let party = await resolveLocalAmlPartyForEnsure(dbClient, userRef);
    if (!party) {
      const name = directorDisplayName(d);
      if (
        isPlaceholderAmlPartyName(name, 'Director') &&
        !externalIdForAmlParty(d) &&
        !partyEmailFromSourceOnly(d)
      ) {
        continue;
      }
      const directorBody = {
        clientPartyType: amlHqClientPartyTypeForCreate('director'),
        isCorporate: false,
        name,
        userRef,
      };
      const pAddr = buildPartyAddressFromSource(d);
      if (pAddr) directorBody.address = pAddr;
      const nat = nationalityForAmlParty(d);
      if (nat) directorBody.nationality = nat;
      const dob = partyDateOfBirth(d);
      if (dob) directorBody.dateofBirth = dob;
      const pem = partyEmailFromSourceOnly(d);
      if (pem) directorBody.email = pem;
      const dExt = externalIdForAmlParty(d);
      if (dExt) directorBody.externalId = dExt;

      const amlParty = await createClientPartyWithExternalIdFallback(
        directorBody,
        'createClientParty_director'
      );
      await amlPartyRepo.create(dbClient, {
        amlProfileId: profile.id,
        externalPartyId: amlPartyIdFromCreateResponse(amlParty),
        partyType: 'director',
        isCorporate: false,
        userRef,
        sourceData: d,
      });
      trackPerson(d);
    }
  }

  for (let i = 0; i < shareholders.length; i += 1) {
    const s = shareholders[i];
    const userRef = `CRM-${clientId}-shareholder-${i}`;
    let party = await resolveLocalAmlPartyForEnsure(dbClient, userRef);
    if (!party) {
      const isCorp = guessCorporateShareholder(s);
      const name = shareholderDisplayName(s);
      if (
        !isCorp &&
        isPlaceholderAmlPartyName(name, 'Shareholder') &&
        !externalIdForAmlParty(s) &&
        !partyEmailFromSourceOnly(s)
      ) {
        continue;
      }
      const shBody = {
        clientPartyType: amlHqClientPartyTypeForCreate('shareholder'),
        isCorporate: isCorp,
        name,
        userRef,
      };
      if (!isCorp) {
        const sAddr = buildPartyAddressFromSource(s);
        if (sAddr) shBody.address = sAddr;
        const snat = nationalityForAmlParty(s);
        if (snat) shBody.nationality = snat;
        const sdob = partyDateOfBirth(s);
        if (sdob) shBody.dateofBirth = sdob;
        const sem = partyEmailFromSourceOnly(s);
        if (sem) shBody.email = sem;
        const pctStr = percentageHoldingStringForShareholder(s);
        if (pctStr) shBody.percentageHolding = pctStr;
        const sExt = externalIdForAmlParty(s);
        if (sExt) shBody.externalId = sExt;
      } else {
        const cAddr = buildPartyAddressFromSource(s);
        if (cAddr) shBody.address = cAddr;
        const pctCorp = percentageHoldingStringForShareholder(s);
        if (pctCorp) shBody.percentageHolding = pctCorp;
      }

      const amlParty = await createClientPartyWithExternalIdFallback(
        shBody,
        'createClientParty_shareholder'
      );
      await amlPartyRepo.create(dbClient, {
        amlProfileId: profile.id,
        externalPartyId: amlPartyIdFromCreateResponse(amlParty),
        partyType: 'shareholder',
        isCorporate: isCorp,
        userRef,
        sourceData: s,
      });
      if (!isCorp) trackPerson(s);
    }
  }

  for (let i = 0; i < beneficialOwners.length; i += 1) {
    const bo = beneficialOwners[i];
    const name = beneficialOwnerDisplayName(bo);
    if (!name || name === 'Beneficial owner') continue;
    const personKey = amlPartyPersonKey(bo);
    if (personKey && seenPersonKeys.has(personKey)) continue;
    const userRef = `CRM-${clientId}-ubo-${i}`;
    let party = await resolveLocalAmlPartyForEnsure(dbClient, userRef);
    if (!party) {
      const isCorp = guessCorporateShareholder(bo);
      const uboBody = {
        clientPartyType: amlHqClientPartyTypeForCreate('ubo'),
        isCorporate: isCorp,
        name,
        userRef,
      };
      if (!isCorp) {
        const uAddr = buildPartyAddressFromSource(bo);
        if (uAddr) uboBody.address = uAddr;
        const unat = nationalityForAmlParty(bo);
        if (unat) uboBody.nationality = unat;
        const udob = partyDateOfBirth(bo);
        if (udob) uboBody.dateofBirth = udob;
        const pct = percentageHoldingStringForShareholder(bo);
        if (pct) uboBody.percentageHolding = pct;
        const uExt = externalIdForAmlParty(bo);
        if (uExt) uboBody.externalId = uExt;
      } else {
        const cAddr = buildPartyAddressFromSource(bo);
        if (cAddr) uboBody.address = cAddr;
        const pctCorp = percentageHoldingStringForShareholder(bo);
        if (pctCorp) uboBody.percentageHolding = pctCorp;
      }

      const amlParty = await createClientPartyWithExternalIdFallback(
        uboBody,
        'createClientParty_ubo'
      );
      await amlPartyRepo.create(dbClient, {
        amlProfileId: profile.id,
        externalPartyId: amlPartyIdFromCreateResponse(amlParty),
        partyType: 'ubo',
        isCorporate: isCorp,
        userRef,
        sourceData: bo,
      });
      if (!isCorp) trackPerson(bo);
    }
  }
}

async function ensureOrCreateProfile(dbClient, clientId, jurisdiction, engagementType, dueLevel) {
  let profile = await amlProfileRepo.findByClientId(dbClient, clientId);
  if (profile) return profile;
  try {
    return await amlProfileRepo.create(dbClient, {
      clientId,
      status: 'pending_sync',
      jurisdiction,
      engagementType,
      dueDiligenceLevel: dueLevel,
    });
  } catch (e) {
    if (e && e.code === '23505') {
      return amlProfileRepo.findByClientId(dbClient, clientId);
    }
    throw e;
  }
}

/**
 * Idempotent AML HQ sync for one CRM client (one aml_profile per client).
 * @param {number} clientId
 * @param {object} [ctx] - optional { metaJson, extracted, leadId, orderId, contactEmail, source, hasOngoingOrderServices, hasOneOffOrderServices } (orderId required for order_form_first_revision unified onboarding validation when enqueued from CRM revision)
 */
async function ensureAmlProfileForClient(clientId, ctx = {}) {
  const cid = normalizeId(clientId);
  if (!cid || !isValidId(cid)) {
    const err = new Error('Invalid client id');
    err.statusCode = 400;
    throw err;
  }
  const dbClient = await pool.connect();
  const context = { ...ctx };
  try {
    const clientRow = await clientRepo.findById(dbClient, cid);
    if (!clientRow) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }

    const tokenBlocker = tokenVault.getAmlTokenStorageBlocker();
    if (tokenBlocker) {
      const err = new Error(tokenBlocker);
      err.statusCode = 422;
      err.code = 'AML_TOKEN_STORAGE_NOT_CONFIGURED';
      throw err;
    }

    const stored = context.orderId
      ? await loadStoredContextForOrder(dbClient, context.orderId)
      : await loadStoredContextForClient(dbClient, cid);
    context.extracted = mergeAmlExtractedContext(stored.extracted, context.extracted);
    context.extracted.hasRelianceLetter = effectiveHasRelianceLetter(clientRow, context.extracted);
    context.metaJson = mergeOrderFormMetaPreservingPartyArrays(stored.metaJson, context.metaJson);
    context.contactEmail = context.contactEmail || stored.contactEmail || clientRow.email;
    if (context.hasOngoingOrderServices === undefined) {
      context.hasOngoingOrderServices = stored.hasOngoingOrderServices;
    }
    if (context.hasOneOffOrderServices === undefined) {
      context.hasOneOffOrderServices = stored.hasOneOffOrderServices;
    }

    const legalFormResolved = resolveLegalFormForAmlClient(context.extracted, context.metaJson);

    const jurisdiction = await resolveJurisdictionCode(dbClient, {
      extracted: context.extracted,
      metaJson: context.metaJson,
    });
    const engagementType = resolveEngagementTypeForEnsure(clientRow, context);
    const dueLevel = 'standard';

    let profile = await ensureOrCreateProfile(
      dbClient,
      cid,
      jurisdiction,
      engagementType,
      dueLevel
    );

    const skipIdv = shouldSkipIdv(clientRow, context.extracted, context.metaJson);

    if (profile.externalClientId) {
      await ensureAmlPartiesFromExtracted(dbClient, cid, profile, context);
      profile = await amlProfileRepo.findById(dbClient, profile.id);
      const syncOnEnsure =
        String(process.env.AML_SYNC_IDV_ON_ENSURE || 'true').toLowerCase() !== 'false';
      if (syncOnEnsure && profile.status === 'idv_pending') {
        await syncIdvSessionsFromAmlHq(dbClient, profile.id);
        profile = await amlProfileRepo.findById(dbClient, profile.id);
      }
    }

    let createdAmlClientThisEnsure = false;
    try {
      if (!profile.externalClientId) {
        await amlProfileRepo.updateStatus(dbClient, profile.id, 'pending_sync', null);
        const clientDisplayName = String(
          clientRow.companyName || clientRow.contactName || 'Client'
        ).trim();
        const companyNumber =
          str(clientRow.companyNumber || clientRow.companyRegistrationNumber) || undefined;
        try {
          const dupCheck = await withAmlRetry(
            () =>
              amlService.checkForDuplicateClient({
                jurisdiction,
                name: clientDisplayName,
                number: companyNumber,
              }),
            { label: 'checkDuplicateClient', retries: 1 }
          );
          logger.info('AML duplicate client check', {
            clientId: cid,
            jurisdiction,
            snippet:
              typeof dupCheck === 'string'
                ? dupCheck.slice(0, 400)
                : JSON.stringify(dupCheck).slice(0, 800),
          });
        } catch (dupErr) {
          logger.warn('AML duplicate client check failed, continuing with create', {
            clientId: cid,
            message: dupErr?.message,
          });
        }

        const assignTo = amlAssignee();
        const addrLine = buildClientAddressString(clientRow);
        const onboardDate = new Date().toISOString();
        const nextReviewDate = new Date(Date.now() + amlNextReviewMs()).toISOString();
        const createBody = {
          isCorporate: true,
          name: clientDisplayName,
          jurisdiction,
          skipCompanyLookup: true,
          userRef: `CRM-CLIENT-${cid}`,
          engagementType,
          dueDiligenceLevel: dueLevel,
          clientStatus: 'inprogress',
          businessActivity: str(process.env.AML_CLIENT_BUSINESS_ACTIVITY),
          servicesProvided: str(process.env.AML_CLIENT_SERVICES_PROVIDED),
          sector: str(process.env.AML_CLIENT_SECTOR),
          partner: str(process.env.AML_CLIENT_PARTNER),
          manager: str(process.env.AML_CLIENT_MANAGER),
          onboardDate,
          nextReviewDate,
        };
        if (addrLine) createBody.address = addrLine;
        if (assignTo) createBody.assignTo = assignTo;
        if (legalFormResolved) createBody.legalForm = legalFormResolved;

        const amlClient = await withAmlRetry(() => amlService.createClient(createBody), {
          label: 'createClient',
        });
        const hqClientId = normalizeAmlHqNumericId(amlClient?.id ?? amlClient?.Id);
        if (!hqClientId) {
          throw new Error('AML createClient returned no usable numeric client id');
        }
        await amlProfileRepo.updateExternalClient(dbClient, profile.id, {
          externalClientId: hqClientId,
          externalClientAccessToken: tokenVault.seal(amlClient.accessToken ?? null),
          jurisdiction,
        });
        await amlProfileRepo.updateStatus(dbClient, profile.id, 'synced', null);
        profile = await amlProfileRepo.findById(dbClient, profile.id);
        createdAmlClientThisEnsure = true;
      }

      if (
        legalFormResolved &&
        profile.externalClientId &&
        !createdAmlClientThisEnsure &&
        String(process.env.AML_UPDATE_CLIENT_LEGAL_FORM || 'true').toLowerCase() !== 'false'
      ) {
        const userToken = tokenVault.tryUnseal(profile.externalClientAccessToken);
        if (userToken) {
          try {
            await withAmlRetry(
              () =>
                amlService.updateClient(
                  profile.externalClientId,
                  { legalForm: legalFormResolved },
                  userToken
                ),
              { label: 'updateClient_legalForm', retries: 1 }
            );
          } catch (e) {
            logger.warn('AML updateClient legalForm failed', {
              clientId: cid,
              message: e?.message,
            });
          }
        }
      }

      const extClientId = profile.externalClientId;
      if (!extClientId) {
        throw new Error('AML external client id missing after create');
      }

      if (createdAmlClientThisEnsure) {
        await amlPartyRepo.deleteByProfileId(dbClient, profile.id);
      }

      await ensureAmlPartiesFromExtracted(dbClient, cid, profile, context);

      const willUnified = await resolveWillRunOrderFormUnifiedOnboarding(
        dbClient,
        cid,
        profile.id,
        context
      );

      if (!skipIdv) {
        const parties = await amlPartyRepo.listByProfileId(dbClient, profile.id);
        const webhookUrl = buildWebhookUrl();
        const suppressHqIdvEmail = willUnified;
        let idvLinksSent = 0;
        for (const party of parties) {
          if (party.isCorporate) continue;
          const hqPartyId = normalizeAmlHqNumericId(party.externalPartyId);
          if (!hqPartyId) continue;
          const existingOpen = await amlIdvSessionRepo.findOpenSessionForParty(dbClient, party.id);
          if (existingOpen) continue;
          const done = await amlIdvSessionRepo.listByProfileId(dbClient, profile.id);
          const partyHasCompleted = done.some(
            (row) => sameId(row.amlPartyId, party.id) && row.status === 'completed'
          );
          if (partyHasCompleted) continue;

          const src = party.sourceData || {};
          const nm =
            party.partyType === 'director' ? directorDisplayName(src) : shareholderDisplayName(src);
          const idvBody = {
            name: nm || `Party ${party.userRef}`,
            email: context.contactEmail,
            clientPartyId: hqPartyId,
            sendEmailLink: amlIdvSendEmailViaHq() && !suppressHqIdvEmail,
          };
          const idvDob = partyDateOfBirth(src);
          if (idvDob) idvBody.dateofBirth = idvDob;
          if (webhookUrl) idvBody.webhookUrl = webhookUrl;

          const session = await withAmlRetry(() => amlService.createIdvSession(idvBody), {
            label: 'createIdvSession',
          });
          await amlIdvSessionRepo.create(dbClient, {
            amlPartyId: party.id,
            externalSessionId: normalizeAmlHqNumericId(session.id) ?? session.id,
            accessToken: tokenVault.seal(session.accessToken),
            status: session.status === 'inprogress' ? 'in_progress' : 'pending',
            sessionUrl: null,
          });
          idvLinksSent += 1;
        }
        if (idvLinksSent > 0) {
          await clientActivityService.logClientActivity(
            cid,
            {
              activityType: 'aml_idv_link',
              itemKind: 'system',
              referenceCode: 'System',
              title: 'AML IDV sessions created',
              description:
                idvLinksSent === 1
                  ? 'Identity verification session created (links sent via CRM onboarding email where configured)'
                  : `Identity verification sessions created (${idvLinksSent}) (links sent via CRM onboarding email where configured)`,
              performedByDisplay: 'System',
              activityTag: 'AUTO',
              activityStatus: 'PENDING',
              metadata: {
                idvSessionsCreated: idvLinksSent,
                amlProfileId: profile.id,
              },
            },
            dbClient
          );
        }
        await amlProfileRepo.updateStatus(dbClient, profile.id, 'idv_pending', null);
      }

      const paQuestionnaireCtx = buildPaRelianceEnsureOptions(clientRow, context);
      const autoSubmitPaReliance = paQuestionnaireCtx.autoSubmitPaRelianceQuestionnaire === true;

      if (assessmentTemplateActive() && (willUnified || autoSubmitPaReliance)) {
        await ensureClientQuestionnaireAtOnboarding(dbClient, profile.id, paQuestionnaireCtx);
      }

      await ensureRiskAssessmentIfEligible(dbClient, profile.id, {
        suppressQuestionnaireSmtp: willUnified,
        ...paQuestionnaireCtx,
      });

      if (willUnified) {
        await sendUnifiedAmlClientOnboardingEmail(dbClient, cid, profile.id, context);
      }

      await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profile.id, null);
      profile = await amlProfileRepo.findById(dbClient, profile.id);
      return { ok: true, profile: sanitizeProfileForApi(profile) };
    } catch (apiErr) {
      logger.error('AML orchestration API error', {
        clientId: cid,
        amlOperation: apiErr?.amlOperationLabel || null,
        message: apiErr?.message || String(apiErr),
        code: apiErr?.code,
        statusCode: apiErr?.statusCode || apiErr?.status,
      });
      const lastErrText = (() => {
        const base = String(apiErr?.message || apiErr);
        const st = apiErr?.statusCode ?? apiErr?.status;
        const d = apiErr?.data;
        if (d != null && typeof d === 'object' && st != null && base === `HTTP ${st}`) {
          try {
            const extra = JSON.stringify(d);
            if (extra && extra !== '{}') return `${base}: ${extra}`.slice(0, 2000);
          } catch {
            /* ignore */
          }
        }
        return base.slice(0, 2000);
      })();
      await amlProfileRepo.updateStatus(dbClient, profile.id, 'failed', lastErrText);
      throw apiErr;
    }
  } finally {
    dbClient.release();
  }
}

function normalizeAssessmentStatusForUi(status) {
  return String(status || '')
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function hasAmlHqClientStatusValue(rawStatus) {
  return rawStatus != null && String(rawStatus).trim() !== '';
}

/** AML HQ terminal approval statuses (`client.status` on GET /clients). */
function isAmlHqClientStatusApprovedComplete(rawStatus) {
  if (!hasAmlHqClientStatusValue(rawStatus)) return false;
  const k = canonicalAssessmentStatusKey(rawStatus);
  return k === 'completed' || k === 'approved' || k === 'complete';
}

/**
 * Map AML HQ GET /clients `client.status` to CRM AML UI label/category.
 */
function mapFallbackUiFromAmlHqClientStatus(rawStatus) {
  const k = canonicalAssessmentStatusKey(rawStatus);
  if (!k) return null;
  if (k === 'completed' || k === 'approved' || k === 'complete') {
    return { label: 'Approved', category: 'approved', variant: 'success' };
  }
  if (k === 'failed' || k === 'rejected' || k === 'declined') {
    return { label: 'Failed', category: 'failed', variant: 'error' };
  }
  if (k === 'inprogress' || k === 'pending') {
    return { label: 'In progress', category: 'hq_in_progress', variant: 'info' };
  }
  if (k === 'pendingreview' || k === 'onhold' || k === 'on_hold') {
    return { label: 'Pending review', category: 'pending_review', variant: 'warning' };
  }
  if (k === 'cancelled' || k === 'canceled') {
    return { label: 'Cancelled', category: 'cancelled', variant: 'neutral' };
  }
  const raw = String(rawStatus).trim();
  if (!raw) return null;
  return {
    label: raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, ' '),
    category: 'hq_client_status',
    variant: 'info',
  };
}

function mapProfileToUiStatus(profile, assessment, amlHqClientFields) {
  const ps = String(profile?.status || '').toLowerCase();
  const ast = normalizeAssessmentStatusForUi(assessment?.status);
  if (ps === 'failed') {
    return { label: 'Failed', category: 'failed', variant: 'error' };
  }

  if (hasAmlHqClientStatusValue(amlHqClientFields?.clientStatus)) {
    const fromHqClient = mapFallbackUiFromAmlHqClientStatus(amlHqClientFields.clientStatus);
    if (fromHqClient) return fromHqClient;
  }

  if (ps === 'completed') {
    return { label: 'Approved', category: 'approved', variant: 'success' };
  }
  if (ast === 'pending_review') {
    return { label: 'Pending review', category: 'pending_review', variant: 'warning' };
  }
  if (ps === 'risk_pending') {
    return { label: 'Questionnaire pending', category: 'risk_pending', variant: 'warning' };
  }
  if (ps === 'idv_complete') {
    return { label: 'Identity verification complete', category: 'idv_complete', variant: 'info' };
  }
  if (ps === 'idv_pending') {
    return { label: 'Verification in progress', category: 'idv_pending', variant: 'info' };
  }
  if (ps === 'synced') {
    return { label: 'Ready for verification', category: 'synced', variant: 'info' };
  }
  if (ps === 'pending_sync') {
    return { label: 'Syncing', category: 'pending_sync', variant: 'info' };
  }
  return { label: 'In progress', category: 'unknown', variant: 'info' };
}

function tsOrNull(d) {
  if (!d) return null;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** risk / next review + AML HQ `client.status` (first priority for CRM AML UI when present). */
function extractAmlHqClientUiFields(remote) {
  if (!remote || typeof remote !== 'object') return null;
  const nested = remote.client ?? remote.Client;
  const c =
    nested && typeof nested === 'object'
      ? nested
      : normalizeAmlHqNumericId(remote.id ?? remote.Id) != null ||
          remote.riskLevel != null ||
          remote.RiskLevel != null ||
          remote.status != null ||
          remote.Status != null
        ? remote
        : null;
  if (!c || typeof c !== 'object') return null;
  const riskLevelRaw = c.riskLevel ?? c.RiskLevel;
  const riskScoreRaw = c.riskScore ?? c.RiskScore;
  const nextReviewRaw = c.nextReviewDate ?? c.NextReviewDate;
  const statusRaw = c.status ?? c.Status;
  const statusDateRaw = c.statusDate ?? c.StatusDate;
  let riskScore = null;
  if (riskScoreRaw != null && riskScoreRaw !== '') {
    const n = Number(riskScoreRaw);
    if (Number.isFinite(n)) riskScore = n;
  }
  const clientStatus =
    statusRaw != null && String(statusRaw).trim() !== '' ? String(statusRaw).trim() : null;
  return {
    riskLevel:
      riskLevelRaw != null && String(riskLevelRaw).trim() !== ''
        ? String(riskLevelRaw).trim()
        : null,
    riskScore,
    nextReviewDate: nextReviewRaw ? tsOrNull(nextReviewRaw) : null,
    clientStatus,
    clientStatusDate: statusDateRaw ? tsOrNull(statusDateRaw) : null,
  };
}

/** Compare AML HQ / local assessment status strings without false negatives on spacing. */
function canonicalAssessmentStatusKey(status) {
  return String(status || '')
    .toLowerCase()
    .replace(/[\s_\-]/g, '');
}

/** Map remote GET /clients `assessments[].status` to values stored in `aml_assessments.status`. */
function mapRemoteAssessmentStatusToLocal(remoteStatus) {
  const key = canonicalAssessmentStatusKey(remoteStatus);
  const table = {
    completed: 'completed',
    inprogress: 'inprogress',
    pendingreview: 'pending_review',
    cancelled: 'cancelled',
    canceled: 'cancelled',
  };
  if (key && table[key]) return table[key];
  const raw = String(remoteStatus || '').trim();
  if (!raw) return null;
  return raw.toLowerCase().replace(/\s+/g, '_');
}

function pickRemoteAssessmentStatusFromClientPayload(remote, externalAssessmentId) {
  if (!remote || typeof remote !== 'object' || externalAssessmentId == null) return null;
  const list = remote.assessments ?? remote.Assessments;
  if (!Array.isArray(list) || !list.length) return null;
  const want = normalizeAmlHqNumericId(externalAssessmentId);
  if (want == null) return null;
  const row = list.find((a) => {
    const aid = a?.id ?? a?.Id;
    return sameAmlHqNumericId(aid, want);
  });
  if (!row || typeof row !== 'object') return null;
  const st = row.status ?? row.Status;
  return st != null && String(st).trim() !== '' ? String(st).trim() : null;
}

/**
 * Align local `aml_assessments.status` with AML HQ GET /clients `assessments` (same payload as IDV sync).
 * Does not create rows; only updates when the linked external assessment reports a different status.
 */
async function syncLocalAssessmentStatusFromRemoteClient(dbClient, profileId, remote) {
  if (!remote || String(process.env.AML_SKIP_REMOTE_ASSESSMENT_STATUS_SYNC || '').toLowerCase() === 'true') {
    return;
  }
  const assessment = await amlAssessmentRepo.findByProfileId(dbClient, profileId);
  if (!assessment?.externalAssessmentId) return;
  const remoteRaw = pickRemoteAssessmentStatusFromClientPayload(remote, assessment.externalAssessmentId);
  if (!remoteRaw) return;
  const nextLocal = mapRemoteAssessmentStatusToLocal(remoteRaw);
  if (!nextLocal) return;
  const curKey = canonicalAssessmentStatusKey(assessment.status);
  const nextKey = canonicalAssessmentStatusKey(nextLocal);
  if (curKey === nextKey) return;
  await amlAssessmentRepo.updateStatus(dbClient, assessment.id, nextLocal);
}

/**
 * Full GET /clients payload for summary: UI fields + optional reuse of IDV sync snapshot (single HTTP when possible).
 */
async function fetchAmlHqClientRemoteForSummary(externalClientId, remoteSnapshot) {
  if (remoteSnapshot && typeof remoteSnapshot === 'object') {
    return { fields: extractAmlHqClientUiFields(remoteSnapshot), remote: remoteSnapshot };
  }
  if (externalClientId == null) return { fields: null, remote: null };
  if (String(process.env.AML_UI_SKIP_REMOTE_CLIENT_FETCH || '').toLowerCase() === 'true') {
    return { fields: null, remote: null };
  }
  try {
    const remote = await withAmlRetry(() => amlService.getClient(externalClientId), {
      label: 'amlSummary_getClient',
      retries: 1,
    });
    return { fields: extractAmlHqClientUiFields(remote), remote };
  } catch (e) {
    logger.warn('AML summary getClient failed', {
      externalClientId,
      err: e?.message,
    });
    return { fields: null, remote: null };
  }
}

function computeVerifiedOnFromIdv(idvSessions) {
  const rows = idvSessions || [];
  if (!rows.length) return null;
  const allCompleted = rows.every((s) => String(s.status || '').toLowerCase() === 'completed');
  if (!allCompleted) return null;
  let maxTs = 0;
  for (const s of rows) {
    const iso = s.webhookLastEventAt || s.updatedAt || s.createdAt;
    const t = iso ? new Date(iso).getTime() : 0;
    if (t > maxTs) maxTs = t;
  }
  return maxTs ? new Date(maxTs).toISOString() : null;
}

function computeApprovedAtForUi(profile, assessment, amlHqClientFields) {
  const hqApproved = isAmlHqClientStatusApprovedComplete(amlHqClientFields?.clientStatus);
  const ps = String(profile?.status || '').toLowerCase();
  const ast = normalizeAssessmentStatusForUi(assessment?.status);
  if (!hqApproved && ps !== 'completed') return null;
  if (hqApproved && amlHqClientFields?.clientStatusDate) {
    return amlHqClientFields.clientStatusDate;
  }
  if (assessment && ast === 'completed') {
    return tsOrNull(assessment.updatedAt);
  }
  return tsOrNull(profile?.updatedAt);
}

function computeNextReviewAfterApproval(approvedAtIso) {
  if (!approvedAtIso) return null;
  const raw = process.env.AML_UI_NEXT_REVIEW_AFTER_APPROVAL_DAYS;
  const parsed = raw != null && raw !== '' ? parseInt(raw, 10) : 365;
  const days = Number.isFinite(parsed) && parsed > 0 ? parsed : 365;
  const d = new Date(approvedAtIso);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function idvProgressCounts(idvSessions) {
  const rows = idvSessions || [];
  const total = rows.length;
  let completed = 0;
  let failed = 0;
  let inProgress = 0;
  for (const s of rows) {
    const st = String(s.status || '').toLowerCase();
    if (st === 'completed') completed += 1;
    else if (st === 'failed' || st === 'rejected' || st === 'declined') failed += 1;
    else inProgress += 1;
  }
  return { total, completed, failed, inProgress };
}

const ENGAGEMENT_TYPE_UI_LABELS = {
  business_relationship: 'Business Relationship',
  occasional_transaction: 'Occasional Transaction',
};

/** Human-readable label for `ui.engagementType` (DB stores snake_case keys). */
function formatEngagementTypeForUi(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const key = String(raw).trim().toLowerCase();
  if (ENGAGEMENT_TYPE_UI_LABELS[key]) return ENGAGEMENT_TYPE_UI_LABELS[key];
  return key
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/** Dashboard-oriented fields; existing GET …/aml keys stay unchanged. */
function buildAmlUiSummary({ profile, idvSessions, assessment, amlHqClientFields }) {
  const verificationMethod =
    (process.env.AML_UI_VERIFICATION_METHOD_LABEL || '').trim() || 'AML HQ Platform';
  const refPrefix = (process.env.AML_UI_REFERENCE_PREFIX || 'AML-HQ-').trim();
  if (!profile) {
    return {
      amlStatusLabel: 'Not started',
      amlStatusCategory: 'none',
      amlStatusVariant: 'neutral',
      verificationMethod,
      amlReference: null,
      approvedAt: null,
      verifiedOn: null,
      riskLevel: null,
      riskScore: null,
      nextReviewAt: null,
      engagementType: null,
      dueDiligenceLevel: null,
      identityVerificationRequired: null,
      idvProgress: { total: 0, completed: 0, failed: 0, inProgress: 0 },
    };
  }
  const uiStatus = mapProfileToUiStatus(profile, assessment, amlHqClientFields);
  const extId = normalizeAmlHqNumericId(profile.externalClientId);
  const amlReference = extId != null ? `${refPrefix}${extId}` : null;
  const approvedAt = computeApprovedAtForUi(profile, assessment, amlHqClientFields);
  const verifiedOn = computeVerifiedOnFromIdv(idvSessions);
  const computedNext = computeNextReviewAfterApproval(approvedAt);
  const nextReviewAt = amlHqClientFields?.nextReviewDate ?? computedNext;
  const prog = idvProgressCounts(idvSessions);
  const riskLevel = amlHqClientFields?.riskLevel ?? null;
  const riskScore = amlHqClientFields?.riskScore ?? null;

  return {
    amlStatusLabel: uiStatus.label,
    amlStatusCategory: uiStatus.category,
    amlStatusVariant: uiStatus.variant,
    verificationMethod,
    amlReference,
    approvedAt,
    verifiedOn,
    riskLevel,
    riskScore,
    nextReviewAt,
    engagementType: formatEngagementTypeForUi(profile.engagementType),
    dueDiligenceLevel: profile.dueDiligenceLevel ?? null,
    identityVerificationRequired: profile.identityVerificationRequired ?? null,
    idvProgress: prog,
  };
}

async function getAmlSummaryForClient(clientId, options = {}) {
  const cid = normalizeId(clientId);
  if (!cid || !isValidId(cid)) {
    const err = new Error('Invalid client id');
    err.statusCode = 400;
    throw err;
  }
  const dbClient = await pool.connect();
  try {
    let profile = await amlProfileRepo.findByClientId(dbClient, cid);
    if (profile?.status === 'failed' && profile.externalClientId) {
      await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profile.id, null);
      profile = await amlProfileRepo.findByClientId(dbClient, cid);
    }
    let idvRemoteSync = null;
    let remoteClientSnapshot = null;
    if (profile && resolveSyncIdvFromRemote(options.syncIdvQuery, profile.status)) {
      idvRemoteSync = await syncIdvSessionsFromAmlHq(dbClient, profile.id);
      remoteClientSnapshot = idvRemoteSync?.remoteClient ?? null;
      profile = await amlProfileRepo.findByClientId(dbClient, cid);
    }
    if (!profile) {
      return {
        status: null,
        amlClientId: null,
        aml_redirect_link: null,
        parties: [],
        idvSessions: [],
        assessment: null,
        security: {
          tokensEncryptedAtRest: tokenVault.hasActiveEncryption(),
          idvLinksExposed:
            String(process.env.AML_EXPOSE_IDV_LINKS || 'true').toLowerCase() !== 'false',
          assessmentLinkExposed:
            String(process.env.AML_EXPOSE_ASSESSMENT_LINK || 'true').toLowerCase() !== 'false',
        },
        idvRemoteSync,
        ui: buildAmlUiSummary({ profile: null, idvSessions: [], assessment: null }),
      };
    }
    const { fields: amlHqClientFields, remote: remoteForSummary } =
      await fetchAmlHqClientRemoteForSummary(profile.externalClientId, remoteClientSnapshot);
    await syncLocalAssessmentStatusFromRemoteClient(dbClient, profile.id, remoteForSummary);
    profile =
      (await recomputeProfileStatusThenMaybeSyncOrders(dbClient, profile.id, remoteForSummary)) ||
      (await amlProfileRepo.findByClientId(dbClient, cid));
    const parties = await amlPartyRepo.listByProfileId(dbClient, profile.id);
    const idvSessions = await amlIdvSessionRepo.listByProfileId(dbClient, profile.id);
    const assessment = await amlAssessmentRepo.findByProfileId(dbClient, profile.id);
    const exposeIdv = String(process.env.AML_EXPOSE_IDV_LINKS || 'true').toLowerCase() !== 'false';
    const exposeAssessmentLink =
      String(process.env.AML_EXPOSE_ASSESSMENT_LINK || 'true').toLowerCase() !== 'false';
    const assessmentTokenPlain = assessment?.accessToken
      ? tokenVault.tryUnseal(assessment.accessToken)
      : null;
    const clientQuestionnaireUrl =
      exposeAssessmentLink && assessmentTokenPlain && assessment?.externalAssessmentId != null
        ? amlService.getAssessmentClientUrl(assessment.externalAssessmentId, assessmentTokenPlain)
        : null;
    return {
      status: profile.status,
      amlClientId: profile.externalClientId,
      aml_redirect_link: buildAmlClientDetailsRedirectUrl(profile.externalClientId),
      jurisdiction: profile.jurisdiction,
      lastError: profile.lastError,
      lastSyncedAt: profile.lastSyncedAt,
      parties: parties.map((p) => ({
        id: p.id,
        partyType: p.partyType,
        isCorporate: p.isCorporate,
        userRef: p.userRef,
        externalPartyId: p.externalPartyId,
      })),
      idvSessions: idvSessions.map((s) => {
        const tokenPlain = tokenVault.tryUnseal(s.accessToken);
        const sessionUrl =
          exposeIdv && tokenPlain && s.externalSessionId
            ? amlService.getSessionUrl(s.externalSessionId, tokenPlain)
            : null;
        return {
          id: s.id,
          amlPartyId: s.amlPartyId,
          externalSessionId: s.externalSessionId,
          status: s.status,
          result: s.result,
          sessionUrl,
          hasIdvLink: Boolean(tokenPlain && s.externalSessionId),
        };
      }),
      assessment: assessment
        ? {
            id: assessment.id,
            externalAssessmentId: assessment.externalAssessmentId,
            templateId: assessment.templateId,
            status: assessment.status,
            hasAssessmentAccessToken: Boolean(assessment.accessToken),
            clientQuestionnaireUrl,
          }
        : null,
      security: {
        tokensEncryptedAtRest: tokenVault.hasActiveEncryption(),
        idvLinksExposed: exposeIdv,
        assessmentLinkExposed: exposeAssessmentLink,
      },
      idvRemoteSync,
      ui: buildAmlUiSummary({ profile, idvSessions, assessment, amlHqClientFields }),
    };
  } finally {
    dbClient.release();
  }
}

/**
 * Force pull IDV rows from AML HQ then return the same shape as GET .../aml (sync_idv off to avoid loop).
 */
async function refreshAmlIdvFromRemoteAndSummarize(clientId) {
  const dbClient = await pool.connect();
  try {
    const profile = await amlProfileRepo.findByClientId(dbClient, clientId);
    if (!profile) {
      const err = new Error('No AML profile for client');
      err.statusCode = 404;
      throw err;
    }
    const sync = await syncIdvSessionsFromAmlHq(dbClient, profile.id);
    return { sync, summary: await getAmlSummaryForClient(clientId, { syncIdvQuery: 'false' }) };
  } finally {
    dbClient.release();
  }
}

/**
 * GET preview: same links as auto onboarding email.
 * Query (short): aml, asm, vif, corp, rel — or legacy long names (corporate_shareholder_letter, reliance_letter_template).
 * Response message_body is a full HTML document for UI preview.
 */
async function previewManualAmlOnboardingEmail(clientId, query = {}) {
  const dbClient = await pool.connect();
  try {
    const profile = await amlProfileRepo.findByClientId(dbClient, clientId);
    if (!profile) {
      const err = new Error('No AML profile for this client');
      err.statusCode = 404;
      throw err;
    }
    const stored = await loadStoredContextForClient(dbClient, clientId);
    const assembly = await loadOnboardingEmailAssembly(dbClient, clientId, profile.id, {
      extracted: stored.extracted || {},
      metaJson: stored.metaJson || {},
      ...(stored.hasOngoingOrderServices === true ? { hasOngoingOrderServices: true } : {}),
    });

    const suggested = {
      aml_ongoing_verification: assembly.includeAmlLinksAuto,
      assessment_link: !assembly.skipQuestionnairePaRelianceOneOff,
      vif_form: assembly.requiresVif,
      corporate_shareholder_letter: assembly.showCorporateShareholderInEmailAuto,
      reliance_letter_template: assembly.showRelianceLetterTemplateAuto,
    };

    const parsed = parseOnboardingPreviewQuery(query, suggested);
    const effective = {
      aml_ongoing_verification: parsed.aml_ongoing_verification,
      assessment_link: parsed.assessment_link,
      vif_form: parsed.vif_form,
      corporate_shareholder_letter: parsed.corporate_shareholder_letter,
      reliance_letter_template: parsed.reliance_letter_template,
    };

    const composed = await composeOnboardingEmailPackage(dbClient, assembly, effective);
    const messageBodyHtml = wrapEmailHtmlDocument(composed.html);

    return {
      flags: {
        suggested: {
          aml: suggested.aml_ongoing_verification,
          asm: suggested.assessment_link,
          vif: suggested.vif_form,
          corp: suggested.corporate_shareholder_letter,
          rel: suggested.reliance_letter_template,
        },
        active: {
          aml: effective.aml_ongoing_verification,
          asm: effective.assessment_link,
          vif: effective.vif_form,
          corp: effective.corporate_shareholder_letter,
          rel: effective.reliance_letter_template,
        },
      },
      query_hint:
        'Toggle sections via query: aml, asm, vif, corp (Corporate Shareholder Letter), rel (Reliance Letter template) — true/false.',
      links: {
        aml_idv_sessions: assembly.idvPayload.map((p) => ({
          label: p.label,
          url: p.url,
          external_session_id: p.externalSessionId,
        })),
        assessment_url: assembly.questionnaireUrl || null,
        vif_form_url: assembly.vifDemoUrl || null,
      },
      mail_template: {
        id: composed.tpl.id,
        name: composed.tpl.name,
        resolved_name: composed.mailBodyName,
      },
      subject: composed.subject,
      message_body: messageBodyHtml,
      message_text: composed.body,
    };
  } finally {
    dbClient.release();
  }
}

/**
 * POST manual send: Outlook (delegated mailbox) with exact subject + message_body from client (HTML allowed).
 * Body: { subject, message_body, mailbox_id } (camelCase aliases OK). Persists outbound on client email thread.
 * Does not change onboardingEmailSentAt.
 * Optional schedule: schedule_reminder true + order_service_id + reminder_interval_days (days) + flags { aml, asm, vif, corp, rel }.
 */
async function sendManualAmlOnboardingEmail(clientId, body = {}, performedByUserId = null) {
  const dbClient = await pool.connect();
  try {
    const profile = await amlProfileRepo.findByClientId(dbClient, clientId);
    if (!profile) {
      const err = new Error('No AML profile for this client');
      err.statusCode = 404;
      throw err;
    }
    const clientRow = await clientRepo.findById(dbClient, clientId);
    const emailTo = str(clientRow?.email);
    if (!emailTo) {
      const err = new Error('Client has no email address');
      err.statusCode = 400;
      throw err;
    }

    const subject = str(body.subject);
    const messageBodyRaw = body.message_body ?? body.messageBody;
    const messageBody =
      messageBodyRaw !== undefined && messageBodyRaw !== null ? String(messageBodyRaw) : '';
    if (!subject) {
      const err = new Error('subject is required');
      err.statusCode = 400;
      throw err;
    }
    if (!messageBody.trim()) {
      const err = new Error('message_body is required');
      err.statusCode = 400;
      throw err;
    }

    const mailboxIdRaw = body.mailbox_id ?? body.mailboxId;
    const mailboxId =
      mailboxIdRaw !== undefined && mailboxIdRaw !== null && mailboxIdRaw !== ''
        ? normalizeId(mailboxIdRaw)
        : null;
    if (!mailboxId || !isValidId(mailboxId)) {
      const err = new Error('mailbox_id is required (signed-in Outlook mailbox)');
      err.statusCode = 400;
      throw err;
    }
    if (!performedByUserId) {
      const err = new Error('Unauthorized');
      err.statusCode = 401;
      throw err;
    }

    const reminderSchedule = await amlOnboardingReminderService.normalizeScheduleReminderOrNull(
      clientId,
      body
    );

    const emailThread = await sendOutlookMailAndPersistClientThread(dbClient, {
      clientId,
      mailboxId,
      userId: performedByUserId,
      toEmail: emailTo,
      subject,
      body: messageBody,
      isHtml: true,
      attachments: [],
    });

    try {
      await clientActivityService.logClientActivity(
        clientId,
        {
          activityType: 'aml_onboarding_package',
          itemKind: 'system',
          referenceCode: 'MANUAL',
          title: 'AML onboarding email sent (manual)',
          description: `Onboarding package emailed to ${emailTo} (custom subject/body)`,
          performedBy: performedByUserId ?? null,
          activityTag: 'MANUAL',
          activityStatus: 'COMPLETED',
          metadata: {
            amlProfileId: profile.id,
            manualCustomBody: true,
            subject,
          },
        },
        dbClient
      );
    } catch (metaErr) {
      logger.error('Manual AML onboarding email: activity log failed', {
        clientId,
        err: metaErr?.message || metaErr,
      });
    }

    let reminder = null;
    let reminder_persist_warning = null;
    if (reminderSchedule) {
      try {
        reminder = await amlOnboardingReminderService.persistAmlOnboardingReminder(
          clientId,
          reminderSchedule,
          subject,
          messageBody
        );
      } catch (e) {
        reminder_persist_warning = e?.message || String(e);
        logger.error(
          'Manual AML onboarding: reminder schedule persist failed (email already sent)',
          {
            clientId,
            err: reminder_persist_warning,
          }
        );
      }
    }

    return {
      sent: true,
      to: emailTo,
      subject,
      email_thread: emailThread,
      ...(reminder ? { reminder } : {}),
      ...(reminder_persist_warning ? { reminder_persist_warning } : {}),
    };
  } finally {
    dbClient.release();
  }
}

function buildDefaultAmlSecurityFlags() {
  const exposeIdv = String(process.env.AML_EXPOSE_IDV_LINKS || 'true').toLowerCase() !== 'false';
  const exposeAssessmentLink =
    String(process.env.AML_EXPOSE_ASSESSMENT_LINK || 'true').toLowerCase() !== 'false';
  return {
    tokensEncryptedAtRest: tokenVault.hasActiveEncryption(),
    idvLinksExposed: exposeIdv,
    assessmentLinkExposed: exposeAssessmentLink,
  };
}

/** Same top-level shape as GET /clients/:client_id/aml (no orderContext / meta_json). */
function formatAmlSummaryForClientApi(raw, uiOverride = null) {
  const ui =
    uiOverride ??
    raw?.ui ??
    buildAmlUiSummary({ profile: null, idvSessions: [], assessment: null });
  return {
    status: raw?.status ?? null,
    amlClientId: raw?.amlClientId ?? null,
    aml_redirect_link: raw?.aml_redirect_link ?? null,
    parties: Array.isArray(raw?.parties) ? raw.parties : [],
    idvSessions: Array.isArray(raw?.idvSessions) ? raw.idvSessions : [],
    assessment: raw?.assessment ?? null,
    security: raw?.security ?? buildDefaultAmlSecurityFlags(),
    idvRemoteSync: raw?.idvRemoteSync ?? null,
    ui,
  };
}

module.exports = {
  ensureAmlProfileForClient,
  manualProcessAmlForClient,
  getAmlSummaryForClient,
  refreshAmlIdvFromRemoteAndSummarize,
  syncIdvSessionsFromAmlHq,
  buildPaRelianceEnsureOptions,
  buildPaRelianceEnsureOptionsForProfile,
  ensureRiskAssessmentIfEligible,
  allNaturalPartiesHaveCompletedIdv,
  recomputeProfileStatus,
  recomputeProfileStatusThenMaybeSyncOrders,
  loadStoredContextForClient,
  loadStoredContextForOrder,
  getAmlSummaryForOrder,
  formatAmlSummaryForClientApi,
  buildDefaultAmlSecurityFlags,
  sanitizeProfileForApi,
  previewManualAmlOnboardingEmail,
  sendManualAmlOnboardingEmail,
};