const {
  normalizeId,
  normalizeIds,
  parseOptionalId,
  parseRouteId,
  parseMailboxIdParam,
  requireId,
  idKey,
  isValidId,
  isPresentId,
  sameId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util.js');
const crypto = require('crypto');
const { pool } = require('../../config/database');
const leadRepo = require('../../database/repositories/lead.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const enquiryServiceMappingRepo = require('../../database/repositories/enquiry-service-mapping.repository');
const orderFormRepo = require('../../database/repositories/order-form.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceStageEventRepo = require('../../database/repositories/order-service-stage-event.repository');
const orderServiceAssignmentRepo = require('../../database/repositories/order-service-assignment.repository');
const orderSubmissionServiceRepo = require('../../database/repositories/order-submission-service.repository');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const orderFormRequestRepo = require('../../database/repositories/order-form-request.repository');
const orderFormUnlinkedRepo = require('../../database/repositories/order-form-unlinked.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const formationCompanyDataRepo = require('../../database/repositories/formation-company-data.repository');
const formationBranchDataRepo = require('../../database/repositories/formation-branch-data.repository');
const formationReadymadeDataRepo = require('../../database/repositories/formation-readymade-data.repository');
const formationUkDataRepo = require('../../database/repositories/formation-uk-data.repository');
const formationExpressDataRepo = require('../../database/repositories/formation-express-data.repository');
const formationBusinessDataRepo = require('../../database/repositories/formation-business-data.repository');
const orderFormRevisionHistoryRepo = require('../../database/repositories/order-form-revision-history.repository');
const outlookMailboxService = require('../email/outlook-mailbox.service');
const outlookService = require('../../integrations/outlook/outlook.service');
const leadActivityService = require('../leads/services/lead-activity.service');
const clientActivityService = require('../clients/services/client-activity.service');
const dropdownService = require('../dropdowns/dropdown.service');
const { generateClientCode } = require('../leads/client-code.generator');
const logger = require('../../infrastructure/logger/logger');
const { scheduleEnsureAmlProfile } = require('../../queues/aml.queue');
const {
  isAmlAutomaticSyncEnabled,
  hasAmlHqCredentials,
} = require('../../config/aml-hq-credentials');
const amlOrchestration = require('../aml/aml-orchestration.service');
const {
  normalizeOrderFormMetaJson,
  inferFormationTypeFromMetaShape,
  mapBeneficialOwnerRow,
  listFormationBundleVirtualOfficePackages,
  buildFormationBundleVirtualOfficeLinePayload,
} = require('./order-form-meta.normalize');
const { extractCompanyTypeAbbrevFromLabel } = require('./order-form-company-type-abbrev');
const validation = require('./order-form-request.validation');
const { resolveFormationTypeFromUnlinkedBody } = validation;
const {
  resolveServiceKeyFromFormationType,
  normalizeOrderFormFormationType,
  isAllowedOrderFormFormationType,
  ALLOWED_ORDER_FORM_FORMATION_TYPES,
  inferFormationTypeFromOrderServices,
} = require('./formation-type.constants');

/** Do not substitute `company_formation` template when the product has its own workflow. */
const FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS = new Set([
  'branch_formation',
  'readymade_formation',
  'express_formation',
  'uk_formation',
]);

/** Same template resolution as order line creation (incl. company_formation fallback). */
async function resolveActiveStageTemplateForServiceKey(client, serviceKey) {
  const key = String(serviceKey || '').trim();
  if (!key) return null;
  let template = await serviceStageTemplateRepo.findActiveByServiceKey(client, key);
  if (!template && !FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS.has(key)) {
    template = await serviceStageTemplateRepo.findActiveByServiceKey(client, 'company_formation');
  }
  return template;
}

const {
  submissionServicesRequireAmlProfile,
  orderActiveServicesRequireAmlProfile,
} = require('../orders/order-aml-requires-profile.util');
const {
  extractBranchForOrderHeader,
  extractBranchPersistPayload,
} = require('./formation-branch-extract');
const { extractReadymadePersistPayload } = require('./formation-readymade-extract');
const { extractUkPersistPayload } = require('./formation-uk-extract');
const { extractExpressPersistPayload } = require('./formation-express-extract');
const { extractBusinessPersistPayload } = require('./formation-business-extract');
const {
  persistPaAmlSnapshotOnOrder,
  applyAmlComplianceFromRevisionBody,
  shouldTriggerAmlOnFirstRevision,
  triggerAmlEnsureForOrderIfEligible,
  orderHasAmlComplianceProfile,
} = require('../orders/order-aml-compliance.service');
const { extractPaAmlSnapshotFromMeta, resolveOrderAmlListStatus, resolveAmlComplianceRequiredForListDisplay, hasFirstOrderFormRevisionSummary } = require('../orders/order-aml-compliance.helper');
const amlProfileRepo = require('../../database/repositories/aml-profile.repository');
const {
  normalizeEmailForClientDedupe,
  normalizeEmailForOrderFormUnlinkedDedupe,
  deriveClientAmlIdentityFromLeadAndMeta,
} = require('../clients/client-aml-identity.helper');
const {
  applyCompanyFormationStageVisibilityToSteps,
} = require('./company-formation-stage-visibility');
const {
  assertExpressFormationOrderAllowed,
  resolveRegOfficeChoiceService,
  parsePipedSelectionLine,
  collectAdditionalServicePipedLines,
  collectFormationIpnApplicationLines,
  formationIpnIndividualsFromDirectors,
} = require('./company-formation-v3-expand');
const assignmentRuleService = require('../assignment-rules/assignment-rule.service');
const orderServiceCompletionService = require('../orders/order-service-completion.service');
const taskService = require('../tasks/task.service');
const recurringServiceRepo = require('../../database/repositories/recurring-service.repository');
const ongoingServiceFormSnapshotRepo = require('../../database/repositories/ongoing-service-form-snapshot.repository');
const additionalOneOffSnapshotRepo = require('../../database/repositories/additional-one-off-service-snapshot.repository');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const {
  provisionAosPortfoliosAfterCompanyIncorporation,
} = require('../service-portfolios/aos-portfolio-provision.service');
const { isKnownOngoingServiceFormKey } = require('./ongoing-service-keys');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const paOnboardingProfile = require('../pa-clients/pa-onboarding-profile.service');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');
const paNotificationRepo = require('../../database/repositories/pa-notification.repository');
const {
  isPaPortalOrderRequest,
  resolvePaFirmClientRow,
  resolveOrCreateManagedClient,
  linkOrdersToPaPortalContext,
  linkSubmissionToPaPortalContext,
} = require('../pa-portal/pa-portal-pipeline.helper');
const {
  isAdditionalOneOffAosServiceKey,
  shouldCreatePortfolioForAdditionalOneOffAosServiceKey,
  shouldDeferAosPortfolioOnIntake,
  orderIncludesFormationService,
  buildFormationBundledAosPayload,
  mapPipedAdditionalServiceLabelToAosKey,
  getAdditionalOneOffAosDisplayName,
  pickAnnualReturnStatusRaw,
  resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey,
  parseSubtotalAmountIncVat,
  isVoluntaryStrikeOffBundledAnnualReturnAddonServiceKey,
  resolveVoluntaryStrikeOffBundledAnnualReturnServiceCost,
  resolveVoluntaryStrikeOffPrimaryServiceCost,
  resolveTaxRegistrationAosServiceCost,
  resolveIpnApplicationAosServiceCost,
  pickIpnApplicationContactName,
} = require('./additional-one-off-aos.util');
const { collectPartyArraysFromOrderFormMeta } = require('./order-form-party-array.util');
const {
  applyOngoingServiceStageVisibilityToSteps,
  pickInitialActiveOngoingStage,
} = require('./ongoing-service-stage-visibility');
const { applyVoluntaryStrikeOffStageVisibilityToSteps } = require('./voluntary-strike-off-stage-visibility');
const { isOngoingOrderServiceType } = require('../../shared/utils/order-service-type.util');
const { buildOrderFormPrefillFromClient } = require('./order-form-prefill.builder');
const catalogServiceRepo = require('../../database/repositories/catalog-service.repository');
const catalogServiceClientPriceRepo = require('../../database/repositories/catalog-service-client-price.repository');
const {
  resolveServicePrice,
  enrichServicePricingFields,
  resolveDisplayServicePrice,
} = require('../catalog-services/service-pricing.util');

async function resolveOrderServiceTemplateStepsForLine(
  client,
  { template, svc, metaJson, extracted, request, submissionServices, existingOrderServices }
) {
  if (!template?.id) return { steps: [], bundledWithFormation: false };
  let steps = await serviceStageTemplateRepo.listSteps(client, template.id);
  const bundledWithFormation = orderIncludesFormationService(
    submissionServices,
    existingOrderServices ?? null
  );
  if (
    request?.formationType === 'company' &&
    template.serviceKey === 'company_formation' &&
    metaJson &&
    typeof metaJson === 'object' &&
    steps.length > 0
  ) {
    steps = applyCompanyFormationStageVisibilityToSteps(steps, metaJson, extracted);
  }
  if (isOngoingOrderServiceType(svc.serviceType) && steps.length > 0) {
    steps = applyOngoingServiceStageVisibilityToSteps(steps, { bundledWithFormation });
  }
  if (
    String(svc?.serviceKey || '')
      .trim()
      .toLowerCase() === 'voluntary_strike_off_aos' &&
    steps.length > 0
  ) {
    steps = applyVoluntaryStrikeOffStageVisibilityToSteps(steps);
  }
  return { steps, bundledWithFormation };
}

async function activateInitialOrderServiceStages(
  client,
  { orderServiceId, stageInstances, svc, bundledWithFormation, performedByUserId, note, metadata }
) {
  if (!stageInstances?.length) return;

  let activeStage = stageInstances.find((s) => s.status === 'active') || stageInstances[0];
  if (isOngoingOrderServiceType(svc.serviceType)) {
    const picked = pickInitialActiveOngoingStage(stageInstances, bundledWithFormation);
    if (picked) {
      if (activeStage && !sameId(activeStage.id, picked.id) && activeStage.status === 'active') {
        await orderServiceStageRepo.markPending(client, activeStage.id);
      }
      if (picked.status !== 'active') {
        await orderServiceStageRepo.markActive(client, picked.id);
      }
      activeStage = picked;
    }
  }

  if (!activeStage) return;

  await orderServiceRepo.updateCurrentStage(client, orderServiceId, activeStage.id);
  await orderServiceStageEventRepo.create(client, {
    orderServiceId,
    fromStageId: null,
    toStageId: activeStage.id,
    action: 'activate',
    note,
    metadata,
    performedByUserId: performedByUserId ?? null,
  });
}

function schedulePaOnboardingFormReviewTaskAfterSubmit({
  paClientId,
  leadId,
  performedByUserId,
} = {}) {
  const {
    schedulePaClientDocumentReviewTask,
  } = require('../pa-clients/pa-client-document-review-task.service');
  schedulePaClientDocumentReviewTask(
    'onboarding_form',
    {
      paClientId,
      leadId,
      performedByUserId: performedByUserId ?? null,
    },
    'PA-onboarding-submit'
  );
}

function triggerOrderSubmitTaskAutomation(orderId, performedByUserId, logLabel = 'Order-submit') {
  if (!orderId) return;
  const oid = normalizeId(orderId);
  const actor = performedByUserId ?? null;

  const run = (suffix) =>
    taskService
      .createStaticOrderFormSubmitReviewTask(oid, actor)
      .then((r) => {
        if (r.created) {
          logger.info(`${logLabel} static review task created`, { orderId: oid, taskId: r.taskId });
        } else if (r.reason && r.reason !== 'duplicate') {
          logger.warn(`${logLabel} static review task skipped`, { orderId: oid, reason: r.reason });
        }
        return r;
      })
      .catch((e) =>
        logger.error(`${logLabel} static review task failed${suffix ? ` (${suffix})` : ''}`, {
          orderId: oid,
          err: e?.message || e,
        })
      );

  setImmediate(() => {
    void (async () => {
      const first = await run('immediate');
      if (first && first.reason === 'assignee_missing') {
        await new Promise((res) => setTimeout(res, 20_000));
        await run('retry_assignee');
      }
    })();
  });
}

function logUnlinked(level, message, fields) {
  const fn = logger[level] || logger.info;
  fn(`[UNLINKED_ORDER] ${message}`, { tag: 'UNLINKED_ORDER', ...fields });
}

const DEFAULT_FORMATION_TYPE = 'company';

/**
 * CRM lead endpoints: `formation_type` query must be a known workflow code.
 * @param {unknown} formationType
 * @returns {string}
 */
function resolveValidatedFormationTypeForLeadApis(formationType) {
  const ft = normalizeOrderFormFormationType(formationType) || DEFAULT_FORMATION_TYPE;
  if (!isAllowedOrderFormFormationType(ft)) {
    const err = new Error(
      `formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }
  return ft;
}

/**
 * Token-linked submit must honour the submitted payload (and structural branch/readymade cues).
 * Unlinked flows always send formation_type explicitly; links created with a wrong default in
 * order_form_requests previously forced company_formation when Gravity put formation_type only
 * at webhook root or omitted it while branch-shaped meta lived in meta_json.
 */
function resolveEffectiveFormationTypeForTokenSubmit(request, metaJson) {
  const fromMeta = normalizeOrderFormFormationType(metaJson?.formation_type);
  if (isAllowedOrderFormFormationType(fromMeta)) {
    return fromMeta;
  }
  const inferred = inferFormationTypeFromMetaShape(metaJson);
  if (isAllowedOrderFormFormationType(inferred)) {
    return inferred;
  }
  return normalizeOrderFormFormationType(request.formationType) || DEFAULT_FORMATION_TYPE;
}

/** FE: paths that revision API will not change (values stay from first submitted form). */
const ORDER_FORM_IMMUTABLE_FIELD_DESCRIPTORS = [
  { path: 'email', label: 'Contact email' },
  { path: 'client_details.email', label: 'Client details email' },
];

function deepMergeOrderFormMeta(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  }
  const out = base && typeof base === 'object' && !Array.isArray(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    const pb = patch[key];
    const bb = out[key];
    if (
      pb !== null &&
      typeof pb === 'object' &&
      !Array.isArray(pb) &&
      bb !== null &&
      typeof bb === 'object' &&
      !Array.isArray(bb)
    ) {
      out[key] = deepMergeOrderFormMeta(bb, pb);
    } else {
      out[key] = pb;
    }
  }
  return out;
}

/**
 * Restore identity fields from the original submission so revisions cannot change them.
 */
function applyImmutableOrderFormFields(mergedMeta, baseMeta) {
  if (!mergedMeta || typeof mergedMeta !== 'object') return mergedMeta;
  const out = { ...mergedMeta };
  if (baseMeta && typeof baseMeta === 'object') {
    if (baseMeta.email !== undefined) out.email = baseMeta.email;
    if (baseMeta.client_details != null && typeof baseMeta.client_details === 'object') {
      const cd =
        typeof out.client_details === 'object' && out.client_details
          ? { ...out.client_details }
          : {};
      if (baseMeta.client_details.email !== undefined) {
        cd.email = baseMeta.client_details.email;
      }
      out.client_details = cd;
    }
  }
  return out;
}

/**
 * Next stored form_version after a CRM revision (v1 → v2 → v3). Based on latest submission/request label.
 */
function bumpFormVersionAfterRevision(previous) {
  const s = String(previous || 'v1').trim();
  const m = s.match(/^v(\d+)$/i);
  if (m) {
    const n = parseInt(m[1], 10);
    if (!Number.isNaN(n) && n >= 0) return `v${n + 1}`;
  }
  const digits = s.match(/(\d+)/);
  if (digits) {
    const n = parseInt(digits[1], 10);
    if (!Number.isNaN(n)) return `v${n + 1}`;
  }
  return 'v2';
}

function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

function appendTokenToLink(link, token) {
  const raw = String(link || '').trim();
  if (!raw) return raw;
  const sep = raw.includes('?') ? '&' : '?';
  return `${raw}${sep}token=${encodeURIComponent(token)}`;
}

function buildBodyWithSelectedOrderFormLinks(body, forms, token) {
  const parts = [String(body || '').trim()];
  if (!Array.isArray(forms) || forms.length === 0) return parts.join('\n').trim();

  const lines = ['Order forms:'];
  forms.forEach((f) => {
    const label = f.name || 'Form';
    const linkWithToken = appendTokenToLink(f.link, token);
    lines.push(`• ${label}: ${linkWithToken}`);
  });
  parts.push('');
  parts.push('---');
  parts.push(lines.join('\n'));
  return parts.join('\n').trim();
}

function getPathValue(obj, paths) {
  for (const path of paths) {
    const parts = path.split('.');
    let cur = obj;
    let ok = true;
    for (const p of parts) {
      if (cur == null || !Object.prototype.hasOwnProperty.call(cur, p)) {
        ok = false;
        break;
      }
      cur = cur[p];
    }
    if (ok && cur !== undefined) return cur;
  }
  return undefined;
}

/**
 * Gravity / order-form payloads often store the contact on directors[] or client_details, not top-level first_name.
 */
function pickNamesFromOrderFormStructure(metaJson) {
  const cust = metaJson?.customer_details;
  if (cust && typeof cust === 'object') {
    const cn = String(cust.name || '').trim();
    if (cn) {
      const parts = cn.split(/\s+/).filter(Boolean);
      return { first: parts[0] || '', last: parts.slice(1).join(' ') || '' };
    }
  }
  const cd = metaJson?.client_details;
  if (cd && typeof cd === 'object') {
    let fn = String(cd.forename || cd.first_name || cd.firstName || '').trim();
    let ln = String(cd.surname || cd.last_name || cd.lastName || '').trim();
    if (!fn && !ln) {
      const cn = String(cd.name || cd.full_name || '').trim();
      const parts = cn.split(/\s+/).filter(Boolean);
      fn = parts[0] || '';
      ln = parts.slice(1).join(' ') || '';
    }
    if (fn || ln) return { first: fn, last: ln };
  }
  const directors = Array.isArray(metaJson?.directors) ? metaJson.directors : [];
  for (const d of directors) {
    if (!d || typeof d !== 'object') continue;
    let fn = String(d.forename || d.first_name || d.firstName || '').trim();
    let ln = String(d.surname || d.last_name || d.lastName || '').trim();
    if (!fn && !ln) {
      const cn = String(d.name || d.full_name || '').trim();
      const parts = cn.split(/\s+/).filter(Boolean);
      fn = parts[0] || '';
      ln = parts.slice(1).join(' ') || '';
    }
    if (fn || ln) return { first: fn, last: ln };
  }
  const individuals = Array.isArray(metaJson?.individuals) ? metaJson.individuals : [];
  for (const row of individuals) {
    if (!row || typeof row !== 'object') continue;
    let fn = String(row.first_name || row.firstName || '').trim();
    let ln = String(row.last_name || row.lastName || '').trim();
    if (!fn && !ln) {
      const cn = String(row.full_name || row.name || '').trim();
      const parts = cn.split(/\s+/).filter(Boolean);
      fn = parts[0] || '';
      ln = parts.slice(1).join(' ') || '';
    }
    if (fn || ln) return { first: fn, last: ln };
  }
  const shareholders = Array.isArray(metaJson?.shareholders) ? metaJson.shareholders : [];
  for (const s of shareholders) {
    if (!s || typeof s !== 'object' || s.is_corporate === true || s.isCorporate === true) continue;
    let fn = String(s.forename || s.first_name || s.firstName || '').trim();
    let ln = String(s.surname || s.last_name || s.lastName || '').trim();
    if (!fn && !ln) {
      const cn = String(s.full_name || s.name || '').trim();
      const parts = cn.split(/\s+/).filter(Boolean);
      fn = parts[0] || '';
      ln = parts.slice(1).join(' ') || '';
    }
    if (fn || ln) return { first: fn, last: ln };
  }
  const beneficialOwners = Array.isArray(metaJson?.beneficial_owners)
    ? metaJson.beneficial_owners
    : [];
  for (const bo of beneficialOwners) {
    if (!bo || typeof bo !== 'object') continue;
    const cn = String(bo.full_name || bo.name || '').trim();
    if (!cn) continue;
    const parts = cn.split(/\s+/).filter(Boolean);
    if (parts.length) return { first: parts[0], last: parts.slice(1).join(' ') || '' };
  }
  return { first: '', last: '' };
}

function firstNameFromEmailLocalPart(email) {
  if (!email || typeof email !== 'string') return '';
  const local = (email.split('@')[0] || '').split('+')[0].trim();
  return local || '';
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', 'yes', '1', 'y'].includes(v)) return true;
    if (['false', 'no', '0', 'n'].includes(v)) return false;
  }
  return null;
}

function hasAnyNonEmpty(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') return Object.keys(value).length > 0;
  if (typeof value === 'string') return value.trim().length > 0;
  return Boolean(value);
}

function isYesLike(value) {
  const b = toBoolean(value);
  if (b !== null) return b === true;
  return hasAnyNonEmpty(value);
}

function parsePriceFromPipedValue(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('|');
  if (parts.length < 2) return null;
  const n = Number(parts[parts.length - 1]);
  if (Number.isNaN(n) || n <= 0) return null;
  if (Number.isInteger(n) && n >= 1000) return n / 100;
  return n;
}

function collectPipedPrices(input, out = []) {
  if (Array.isArray(input)) {
    input.forEach((x) => collectPipedPrices(x, out));
    return out;
  }
  if (input && typeof input === 'object') {
    Object.values(input).forEach((x) => collectPipedPrices(x, out));
    return out;
  }
  const p = parsePriceFromPipedValue(input);
  if (p != null) out.push(p);
  return out;
}

function collectPipedPricesFromSubmissionServices(submissionServices) {
  const out = [];
  for (const s of submissionServices || []) {
    collectPipedPrices(s?.extractedPayload || {}, out);
  }
  return out;
}

function resolveOrderServiceLineCost(svc, submissionServices) {
  const payload =
    svc?.extractedPayload && typeof svc.extractedPayload === 'object' ? svc.extractedPayload : {};
  const serviceKey = String(svc?.serviceKey || '')
    .trim()
    .toLowerCase();

  if (
    payload.bundled_from_voluntary_strike_off_aos &&
    isVoluntaryStrikeOffBundledAnnualReturnAddonServiceKey(serviceKey)
  ) {
    return resolveVoluntaryStrikeOffBundledAnnualReturnServiceCost(payload);
  }

  if (serviceKey === 'voluntary_strike_off_aos') {
    const vsoCost = resolveVoluntaryStrikeOffPrimaryServiceCost(payload, submissionServices);
    if (vsoCost != null) return vsoCost;
  }

  if (serviceKey === 'tax_registration_aos') {
    const taxCost = resolveTaxRegistrationAosServiceCost(payload);
    if (taxCost != null) return taxCost;
  }

  if (serviceKey === 'ipn_application_aos') {
    const ipnCost = resolveIpnApplicationAosServiceCost(payload);
    if (ipnCost != null) return ipnCost;
  }

  const prices = collectPipedPrices(payload);
  return prices.length ? Number(prices.reduce((a, b) => a + b, 0).toFixed(2)) : null;
}

function resolveOrderTotalInvoiceFromSubmission(metaJson, submissionServices, invoiceSlice) {
  const services =
    Array.isArray(invoiceSlice) && invoiceSlice.length > 0 ? invoiceSlice : submissionServices;
  const vsoSvc = (services || []).find(
    (s) =>
      String(s?.serviceKey || '')
        .trim()
        .toLowerCase() === 'voluntary_strike_off_aos'
  );
  if (vsoSvc) {
    const subtotal = parseSubtotalAmountIncVat(vsoSvc.extractedPayload || metaJson);
    if (subtotal != null) return subtotal;
  }

  const prices =
    Array.isArray(invoiceSlice) && invoiceSlice.length > 0
      ? collectPipedPricesFromSubmissionServices(invoiceSlice)
      : collectPipedPrices(metaJson);
  return prices.length ? Number(prices.reduce((a, b) => a + b, 0).toFixed(2)) : null;
}

function parseLabelFromPipedValue(value) {
  if (typeof value !== 'string') return value ?? null;
  const parts = value.split('|');
  return parts[0] ? parts[0].trim() : value.trim();
}

/** DB: orders.company_type VARCHAR(50), formation_company_data.company_type VARCHAR(100), clients.company_type VARCHAR(100) */
const ORDERS_COMPANY_TYPE_MAX = 50;
const FORMATION_COMPANY_TYPE_MAX = 100;

/**
 * Strip Gravity "|price" suffix and clamp length for VARCHAR columns.
 */
function formatCompanyTypeForDbColumn(raw, maxLen) {
  if (raw == null || raw === '') return null;
  const asString = typeof raw === 'string' ? raw : String(raw);
  const trimmed = asString.trim();
  if (!trimmed) return null;
  const label = trimmed.includes('|') ? parseLabelFromPipedValue(trimmed) : trimmed;
  const base = label != null ? String(label).trim() : '';
  if (!base) return null;
  if (base.length <= maxLen) return base;
  return base.slice(0, maxLen);
}

function clampVarchar(value, maxLen) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/** Order header `order_type`: from line-item service types, not client type. */
function deriveOrderTypeFromSubmissionServices(submissionServices) {
  if (
    !submissionServices ||
    !Array.isArray(submissionServices) ||
    submissionServices.length === 0
  ) {
    return 'One-Off';
  }
  const hasOngoingOrRecurring = submissionServices.some((s) => {
    const t = String(s?.serviceType || '')
      .trim()
      .toLowerCase();
    return t === 'ongoing' || t === 'recurring';
  });
  return hasOngoingOrRecurring ? 'Ongoing' : 'One-Off';
}

function deriveEngagementType(orderType) {
  return orderType === 'Ongoing' ? 'business_relationship' : 'occasional_transaction';
}

/** Must match `ORDER_HEADER_SERVICE_TYPE_SEP` in order.service.js (commas appear inside template names). */
const ORDER_HEADER_SERVICE_TYPE_SEP = '\u001e';

/** Order header `service_type`: delimited display names, same order as `extractServicesFromSubmission`. */
function joinOrderHeaderServiceTypeFromSubmissionServices(submissionServices) {
  const names = (submissionServices || []).map((s) => s.serviceName).filter(Boolean);
  return names.length ? names.join(ORDER_HEADER_SERVICE_TYPE_SEP) : 'Company Formation';
}

function resolveFlatCompanyTypeRaw(metaJson) {
  const ct = metaJson?.company_type;
  if (ct && typeof ct === 'object' && !Array.isArray(ct)) {
    return ct.company_type ?? ct.label ?? null;
  }
  return getPathValue(metaJson, ['company_type', 'company.type', 'companyType']);
}

function buildClientDataFromMeta(metaJson, lead) {
  return {
    companyName:
      getPathValue(metaJson, [
        'company_name',
        'name',
        'company_details.company_name',
        'customer_details.company_name',
        'client_details.company_name',
      ]) ||
      lead?.companyName ||
      null,
    companyType: formatCompanyTypeForDbColumn(
      resolveFlatCompanyTypeRaw(metaJson),
      FORMATION_COMPANY_TYPE_MAX
    ),
    clientType:
      getPathValue(metaJson, ['client_type']) ||
      (lead?.leadType === 'PA Client' ? 'PA Client' : 'One-off Client'),
    clientSource:
      getPathValue(metaJson, ['referral_source', 'client_source']) || lead?.source || 'website',
    contactName:
      getPathValue(metaJson, [
        'contact_name',
        'name',
        'customer_details.name',
        'client_details.name',
      ]) ||
      pickIpnApplicationContactName(metaJson) ||
      [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim() ||
      null,
    email:
      getPathValue(metaJson, [
        'email',
        'client_details.email',
        'customer_details.email',
        'company_details.email',
      ]) ||
      lead?.email ||
      null,
    phone:
      getPathValue(metaJson, ['phone', 'customer_details.phone', 'client_details.phone']) ||
      lead?.phone ||
      null,
    addressLine1: getPathValue(metaJson, ['address_line_1', 'address_street']) || null,
    addressLine2: getPathValue(metaJson, ['address_line_2']) || null,
    city: getPathValue(metaJson, ['address_city']) || null,
    postalCode: getPathValue(metaJson, ['address_zip']) || null,
    state: getPathValue(metaJson, ['address_state']) || null,
    country: getPathValue(metaJson, ['address_country', 'country_of_residence']) || null,
    marketingConsent: null,
    marketingOptOut: null,
    isActive: true,
  };
}

function buildOrderDataFromMeta(
  metaJson,
  lead,
  clientId,
  extractedCompany,
  submissionServices,
  amlIdentity = null,
  assignmentOverride = null,
  buildOpts = null
) {
  const opts = buildOpts && typeof buildOpts === 'object' ? buildOpts : {};
  const headerServices = opts.headerSubmissionServices || submissionServices;
  const invoiceSlice = opts.submissionServicesForInvoice;

  const totalInvoice = resolveOrderTotalInvoiceFromSubmission(
    metaJson,
    submissionServices,
    invoiceSlice
  );
  const orderType = deriveOrderTypeFromSubmissionServices(headerServices);
  const serviceTypeLine = joinOrderHeaderServiceTypeFromSubmissionServices(headerServices);
  const assignedToUserId =
    assignmentOverride?.assignedToUserId != null
      ? assignmentOverride.assignedToUserId
      : (lead?.assignedToUserId ?? null);
  const teamName =
    assignmentOverride?.departmentName != null
      ? assignmentOverride.departmentName
      : (lead?.department ?? null);
  return {
    clientId,
    leadId: lead?.id ?? null,
    orderType,
    companyType: formatCompanyTypeForDbColumn(
      extractedCompany?.companyType ?? resolveFlatCompanyTypeRaw(metaJson),
      ORDERS_COMPANY_TYPE_MAX
    ),
    engagementType: deriveEngagementType(orderType),
    ppsnAvailable: extractedCompany?.ppsnProvided ?? null,
    eeaDirector: extractedCompany?.hasEeaDirector ?? null,
    bondRequired: extractedCompany?.bondRequired ?? null,
    corporateShareholder: extractedCompany?.hasCorporateShareholder ?? null,
    companyObject:
      getPathValue(metaJson, ['company_objects', 'company_objects_clg', 'company_object']) ?? null,
    stage: 'in_progress',
    stageUpdatedAt: new Date(),
    isDigitalPack: null,
    serviceType: clampVarchar(serviceTypeLine, 255),
    teamName,
    assignedToUserId,
    assignedToName: lead?.assignedTo ?? null,
    totalInvoice,
    invoiceStatus: 'not_applicable',
    paymentStatus: 'not_required',
    status: 'not_started',
    orderedOn: new Date(),
    parentOrderId: opts.parentOrderId != null ? normalizeId(opts.parentOrderId) : null,
    orderGroupingMode: opts.orderGroupingMode || 'combined',
  };
}

function nonEmptySelectionArray(value) {
  return Array.isArray(value) && value.some((x) => x != null && String(x).trim() !== '');
}

/** When `service_stage_templates` has no row for a key yet (e.g. rbo_filing). */
function humanizeServiceKeyFallback(serviceKey) {
  const k = String(serviceKey || '').trim();
  if (!k) return 'Service';
  return k
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Resolve `service_name` from DB map (`listActiveServiceKeyLabels`) or a readable fallback.
 * @param {Map<string, string>} labelsByKey
 * @param {string} serviceKey
 */
function resolveServiceTemplateName(labelsByKey, serviceKey) {
  const key = String(serviceKey || '').trim();
  if (!key) return 'Service';
  if (labelsByKey instanceof Map) {
    const n = labelsByKey.get(key);
    if (n != null && String(n).trim() !== '') return String(n).trim();
  }
  const aosDisplay = getAdditionalOneOffAosDisplayName(key);
  if (aosDisplay) return aosDisplay;
  return humanizeServiceKeyFallback(key);
}

/** Portal piped option label (text before `|`) for order line display name. */
function displayNameFromPipedSelectionLines(lines) {
  if (!nonEmptySelectionArray(lines)) return null;
  const parsed = parsePipedSelectionLine(lines[0]);
  const label = parsed?.label != null ? String(parsed.label).trim() : '';
  return label || null;
}

/**
 * Map piped Gravity-style option label to ongoing secretarial / combined service template key.
 */
function mapCosecOptionLabelToServiceKey(optionRaw) {
  const s = String(optionRaw || '')
    .split('|')[0]
    .toLowerCase();
  if (!s.trim()) return 'named_secretary_only';

  if (s.includes('shares in trust')) return 'shares_in_trust';
  if (
    s.includes('company secretarial + ro + named') ||
    s.includes('secretarial + ro + named') ||
    (s.includes('named secretary') && s.includes('ro') && s.includes('secretarial'))
  ) {
    return 'cosec_ro_named_secretary';
  }
  if (
    s.includes('company secretarial & ro') ||
    s.includes('secretarial & ro service') ||
    (s.includes('secretarial') && s.includes(' ro') && !s.includes('named'))
  ) {
    return 'cosec_ro_service';
  }
  if (s.includes('registered office with named secretary')) return 'ro_with_named_secretary';
  if (s.includes('company secretarial with named secretary')) return 'cosec_with_named_secretary';
  if (s.includes('annual registered office only') || /^registered office only\b/i.test(s.trim())) {
    return 'annual_registered_office_only';
  }
  if (s.includes('annual company secretarial')) return 'annual_company_secretarial';
  if (
    s.includes('acting as secretary') ||
    s.includes('secretary only') ||
    s.includes('named secretary only')
  ) {
    return 'named_secretary_only';
  }
  return 'named_secretary_only';
}

function mapAnnualCosecLineToServiceKey(lineRaw) {
  return mapCosecOptionLabelToServiceKey(lineRaw);
}

function formationOrderHasVirtualOfficeLine(byKey) {
  for (const k of byKey.keys()) {
    if (k === 'virtual_office' || String(k).startsWith('virtual_office:')) return true;
  }
  return false;
}

/** Package label for recurring list (standalone + formation bundle). */
function resolveVirtualOfficeRsDisplayName(extractedPayload) {
  const p = extractedPayload && typeof extractedPayload === 'object' ? extractedPayload : {};
  const sd = p.service_details && typeof p.service_details === 'object' ? p.service_details : {};
  const pkg =
    (sd.selected_package != null && String(sd.selected_package).trim()) ||
    (p.selected_package != null && String(p.selected_package).trim()) ||
    '';
  return pkg || null;
}

function buildRecurringUpsertFromOrderServiceLine(svc) {
  const voRsDisplayName =
    svc.serviceKey === 'virtual_office'
      ? resolveVirtualOfficeRsDisplayName(svc.extractedPayload)
      : null;
  return {
    productCode: svc.serviceKey,
    rsDisplayName: voRsDisplayName,
    metadata: {
      service_key: svc.serviceKey,
      service_name: svc.serviceName,
      ...(voRsDisplayName
        ? {
            selected_package: voRsDisplayName,
            package_tier:
              svc.extractedPayload?.package_tier ??
              svc.extractedPayload?.service_details?.package_tier ??
              null,
          }
        : {}),
    },
  };
}

/**
 * Map order-form selections (top-level + additional_services) to workflow service keys.
 * `serviceName` on each row comes from `labelsByKey` (active `service_stage_templates.name`).
 * @param {Map<string, string>} [labelsByKey] - from `serviceStageTemplateRepo.listActiveServiceKeyLabels`
 */
function extractServicesFromSubmission(
  metaJson,
  labelsByKey = new Map(),
  formationType = DEFAULT_FORMATION_TYPE
) {
  const byKey = new Map();
  const push = (
    serviceKey,
    serviceType,
    extractedPayload = {},
    serviceNameOverride = null,
    dedupeKey = null
  ) => {
    const mapKey = dedupeKey || serviceKey;
    if (!serviceKey || byKey.has(mapKey)) return;
    const aosCanonicalName = getAdditionalOneOffAosDisplayName(serviceKey);
    const nameFromPortal =
      serviceNameOverride != null && String(serviceNameOverride).trim()
        ? String(serviceNameOverride).trim()
        : null;
    byKey.set(mapKey, {
      serviceKey,
      serviceName:
        aosCanonicalName || nameFromPortal || resolveServiceTemplateName(labelsByKey, serviceKey),
      serviceType,
      extractedPayload:
        extractedPayload && typeof extractedPayload === 'object' ? extractedPayload : {},
    });
  };

  /** Gravity / portal: single ongoing product in root `service_type` (no formation bundle). */
  const standaloneSvc = String(metaJson?.service_type || '')
    .trim()
    .toLowerCase();
  if (standaloneSvc && isKnownOngoingServiceFormKey(standaloneSvc)) {
    push(standaloneSvc, 'ongoing', {
      ...(metaJson && typeof metaJson === 'object' ? metaJson : {}),
      service_type: standaloneSvc,
    });
    return Array.from(byKey.values());
  }
  if (standaloneSvc && isAdditionalOneOffAosServiceKey(standaloneSvc)) {
    const aosMeta = metaJson && typeof metaJson === 'object' ? metaJson : {};
    push(standaloneSvc, 'one_off', {
      ...aosMeta,
      service_type: standaloneSvc,
    });
    if (standaloneSvc === 'voluntary_strike_off_aos') {
      const arAddonKey = resolveVoluntaryStrikeOffAnnualReturnAddonServiceKey(aosMeta);
      if (arAddonKey) {
        push(
          arAddonKey,
          'one_off',
          buildFormationBundledAosPayload(aosMeta, {
            annual_return_status: pickAnnualReturnStatusRaw(aosMeta),
            bundled_from_voluntary_strike_off_aos: true,
          }),
          null,
          arAddonKey
        );
      }
    }
    return Array.from(byKey.values());
  }

  const addl =
    metaJson.additional_services && typeof metaJson.additional_services === 'object'
      ? metaJson.additional_services
      : {};

  const pickLines = (metaKeys, addlKeys) => {
    for (const k of metaKeys) {
      const v = getPathValue(metaJson, [k]);
      if (nonEmptySelectionArray(v)) return v;
    }
    const ak = addlKeys && addlKeys.length ? addlKeys : metaKeys;
    for (const k of ak) {
      const v = addl[k];
      if (nonEmptySelectionArray(v)) return v;
    }
    return null;
  };

  const primaryFormationKey = resolveServiceKeyFromFormationType(formationType);
  const companyTypeRawForLine = resolveFlatCompanyTypeRaw(metaJson) ?? null;
  const formationServiceParsed = parsePipedSelectionLine(metaJson?.formation_service);
  const companyTypeParsed = parsePipedSelectionLine(companyTypeRawForLine);
  const additionalPipedLines = collectAdditionalServicePipedLines(addl);
  push(primaryFormationKey, 'one_off', {
    company_type: companyTypeRawForLine,
    company_objects: getPathValue(metaJson, ['company_objects']) ?? null,
    ...(formationServiceParsed ? { formation_service: formationServiceParsed.piped } : {}),
    ...(companyTypeParsed ? { company_type_selection: companyTypeParsed.piped } : {}),
    ...(additionalPipedLines.length
      ? { additional_service_lines: additionalPipedLines.map((l) => l.piped) }
      : {}),
  });

  if (normalizeOrderFormFormationType(formationType) === 'company') {
    const paSnap = extractPaAmlSnapshotFromMeta(metaJson);
    const isPaClient =
      paSnap?.is_regulated_for_aml === true || String(metaJson?.lead_type || '').trim() === 'PA Client';
    if (metaJson.reg_office_choice !== undefined && metaJson.reg_office_choice !== null) {
      const regSvc = resolveRegOfficeChoiceService(metaJson.reg_office_choice, { isPaClient });
      if (regSvc) {
        push(regSvc.serviceKey, regSvc.serviceType, {
          reg_office_choice: regSvc.regOfficeChoice,
          selection: regSvc.pipedLabel,
        });
      }
    }
  }

  const sec =
    metaJson.secretary && typeof metaJson.secretary === 'object' ? metaJson.secretary : {};
  const wantSecretary =
    String(getPathValue(metaJson, ['cosec_use_bureau']) || '').toLowerCase() === 'yes' ||
    String(sec.use_cb_secretarial_services || '').toLowerCase() === 'yes' ||
    isYesLike(getPathValue(metaJson, ['cosec_option'])) ||
    isYesLike(sec.cosec_option);
  if (wantSecretary) {
    const opt = getPathValue(metaJson, ['cosec_option']) ?? sec.cosec_option ?? '';
    const sk = mapCosecOptionLabelToServiceKey(opt);
    push(sk, 'ongoing', {
      cosec_option: opt || null,
      secretary: sec,
    });
  }

  const taxLines = pickLines(['tax_registration'], ['tax_registration', 'tax_registration_aos']);
  const vatLines = pickLines(['vat_registration'], ['vat_registration']);
  if (nonEmptySelectionArray(taxLines) || nonEmptySelectionArray(vatLines)) {
    push(
      'tax_registration_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, {
        tax_registration: nonEmptySelectionArray(taxLines) ? taxLines : [],
        vat_registration: nonEmptySelectionArray(vatLines) ? vatLines : [],
      }),
      displayNameFromPipedSelectionLines(taxLines)
    );
  }

  const bank = pickLines(
    ['bank_account'],
    ['bank_account', 'bank_account_setup', 'bank_account_setup_aos']
  );
  if (bank) {
    push(
      'bank_account_setup_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { bank_account: bank }),
      displayNameFromPipedSelectionLines(bank)
    );
  }

  const annual = pickLines(['annual_cosec'], ['annual_cosec', 'annual_cosec_services']);
  if (nonEmptySelectionArray(annual)) {
    const linesByKey = new Map();
    for (const line of annual) {
      if (line == null || String(line).trim() === '') continue;
      const sk = mapAnnualCosecLineToServiceKey(line);
      if (!linesByKey.has(sk)) linesByKey.set(sk, []);
      linesByKey.get(sk).push(line);
    }
    for (const [sk, lines] of linesByKey) {
      push(sk, 'ongoing', {
        annual_cosec: lines,
      });
    }
  }

  const rbo = pickLines([], ['rbo_filing', 'rbo_filing_aos']);
  if (rbo) {
    push(
      'rbo_filing_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { rbo_filing: rbo }),
      displayNameFromPipedSelectionLines(rbo)
    );
  }

  const firstAr = pickLines([], ['first_annual_return', 'first_annual_return_filing_aos']);
  if (firstAr) {
    push(
      'first_annual_return_filing_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { first_annual_return: firstAr }),
      displayNameFromPipedSelectionLines(firstAr)
    );
  }

  const fullAr = pickLines([], ['full_annual_return', 'full_annual_return_filing_aos']);
  if (fullAr) {
    push(
      'full_annual_return_filing_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { full_annual_return: fullAr }),
      displayNameFromPipedSelectionLines(fullAr)
    );
  }

  const strikeOff = pickLines([], ['voluntary_strike_off', 'voluntary_strike_off_aos']);
  if (strikeOff) {
    push(
      'voluntary_strike_off_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { voluntary_strike_off: strikeOff }),
      displayNameFromPipedSelectionLines(strikeOff)
    );
  }

  const ipnLines = collectFormationIpnApplicationLines(metaJson);
  if (ipnLines.length > 0) {
    const ipnIndividuals = formationIpnIndividualsFromDirectors(metaJson, ipnLines);
    push(
      'ipn_application_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, {
        ipn_application: ipnLines,
        ...(ipnIndividuals.length
          ? { individuals: ipnIndividuals, ipn_count: ipnIndividuals.length }
          : {}),
        bundled_from_company_formation: true,
      }),
      displayNameFromPipedSelectionLines(ipnLines)
    );
  }

  const eea = metaJson.eea && typeof metaJson.eea === 'object' ? metaJson.eea : {};
  const wantBond = eea.non_eea_bond_required === true || isYesLike(eea.non_eea_bond_purchase);
  if (wantBond) {
    push(
      'section_137_bond_aos',
      'one_off',
      buildFormationBundledAosPayload(metaJson, { eea }),
      getAdditionalOneOffAosDisplayName('section_137_bond_aos')
    );
  }

  for (const parsed of additionalPipedLines) {
    const pipedLabel = String(parsed.label || parsed.piped || '').toLowerCase();
    if (pipedLabel.includes('virtual office')) continue;
    const aosKey = mapPipedAdditionalServiceLabelToAosKey(parsed.label || parsed.piped);
    if (!aosKey) continue;
    push(
      aosKey,
      'one_off',
      buildFormationBundledAosPayload(metaJson, {
        selection: parsed.piped,
        additional_service_label: parsed.label,
      }),
      parsed.label
    );
  }

  const formationVoPackages = listFormationBundleVirtualOfficePackages(addl);
  const wantVirtualOfficeLegacy =
    isYesLike(getPathValue(metaJson, ['virtual_office_basic'])) ||
    isYesLike(getPathValue(metaJson, ['virtual_office_full']));
  if (formationVoPackages.length > 0) {
    for (const tierDef of formationVoPackages) {
      push(
        'virtual_office',
        'ongoing',
        buildFormationBundleVirtualOfficeLinePayload(metaJson, addl, tierDef),
        null,
        `virtual_office:${tierDef.tier}`
      );
    }
  } else if (wantVirtualOfficeLegacy) {
    push('virtual_office', 'ongoing', {
      virtual_office_basic: getPathValue(metaJson, ['virtual_office_basic']) ?? null,
      virtual_office_full: getPathValue(metaJson, ['virtual_office_full']) ?? null,
    });
  }

  const servicesReq =
    metaJson.services_required && typeof metaJson.services_required === 'object'
      ? metaJson.services_required
      : null;
  if (servicesReq) {
    const wantTax = isYesLike(servicesReq.tax_registration);
    const wantVat = isYesLike(servicesReq.vat_registration);
    if ((wantTax || wantVat) && !byKey.has('tax_registration_aos')) {
      push(
        'tax_registration_aos',
        'one_off',
        buildFormationBundledAosPayload(metaJson, {
          tax_registration: wantTax ? ['Tax registration (branch portal)'] : [],
          vat_registration: wantVat ? ['VAT registration (branch portal)'] : [],
        })
      );
    }
    if (isYesLike(servicesReq.virtual_office) && !formationOrderHasVirtualOfficeLine(byKey)) {
      push('virtual_office', 'ongoing', {
        services_required: servicesReq,
        virtual_office_basic: 'Yes',
      });
    }
  }

  if (normalizeOrderFormFormationType(formationType) === 'uk' && servicesReq) {
    if (isYesLike(servicesReq.online_bank_account) && !byKey.has('bank_account_setup_aos')) {
      push(
        'bank_account_setup_aos',
        'one_off',
        buildFormationBundledAosPayload(metaJson, {
          bank_account: ['UK portal — online bank account'],
          services_required: servicesReq,
        })
      );
    }
    if (
      isYesLike(servicesReq.combined_company_secretarial_compliance) &&
      !byKey.has('annual_company_secretarial')
    ) {
      push('annual_company_secretarial', 'ongoing', { services_required: servicesReq });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Order form meta: `order_grouping_mode` / `orderGroupingMode`.
 * Default `combined` preserves legacy single-order behaviour.
 */
function resolveOrderGroupingModeFromMeta(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return 'combined';
  const raw =
    metaJson.order_grouping_mode ??
    metaJson.orderGroupingMode ??
    metaJson.order_form_grouping_mode ??
    '';
  const s = String(raw).trim().toLowerCase().replace(/-/g, '_');
  if (s === 'split_ongoing_orders' || s === 'splitongoingorders' || s === 'split_by_ongoing') {
    return 'split_ongoing_orders';
  }
  return 'combined';
}

function isOngoingOrRecurringServiceLine(svc) {
  const t = String(svc?.serviceType || '')
    .trim()
    .toLowerCase();
  return t === 'ongoing' || t === 'recurring';
}

/**
 * Map normalised standalone ongoing payloads onto `order_services.company_no` / `date_of_incorporation`
 * for CRM list joins (recurring services).
 */
function buildOngoingStandaloneOrderServiceCompanyPatch(extractedPayload) {
  const p = extractedPayload && typeof extractedPayload === 'object' ? extractedPayload : {};
  const st = String(p.service_type || '')
    .trim()
    .toLowerCase();
  if (!st || !isKnownOngoingServiceFormKey(st)) return null;
  const cod = p.company_details && typeof p.company_details === 'object' ? p.company_details : {};
  const bd = p.branch_details && typeof p.branch_details === 'object' ? p.branch_details : {};
  const norm = (v) => {
    const s = v != null ? String(v).trim() : '';
    if (!s || s.toLowerCase() === 'none') return null;
    return s.slice(0, 64);
  };
  const companyNo =
    norm(p.company_registration_number) ||
    norm(p.registration_number) ||
    norm(p.company_number) ||
    norm(cod.registration_number) ||
    norm(cod.company_number) ||
    norm(bd.registration_number);
  const rawDate =
    (p.effective_date != null && String(p.effective_date).trim()) ||
    (cod.effective_date != null && String(cod.effective_date).trim()) ||
    (p.date_of_changes != null && String(p.date_of_changes).trim()) ||
    (cod.date_of_changes != null && String(cod.date_of_changes).trim()) ||
    (bd.date_of_changes != null && String(bd.date_of_changes).trim()) ||
    '';
  const dateOfIncorporation =
    rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null;
  const patch = {};
  if (companyNo) patch.companyNo = companyNo;
  if (dateOfIncorporation) patch.dateOfIncorporation = dateOfIncorporation;
  return Object.keys(patch).length ? patch : null;
}

/**
 * Normalised JSON for `ongoing_service_form_snapshots`: full standalone ongoing body when present,
 * else service line payload keyed by `service_type` for consistent AML reads.
 */
function buildOngoingSnapshotMetaJson(metaJson, svc) {
  const full = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const fullSt = String(full.service_type || '')
    .trim()
    .toLowerCase();
  if (
    isKnownOngoingServiceFormKey(fullSt) &&
    fullSt === String(svc.serviceKey || '').toLowerCase()
  ) {
    return normalizeOrderFormMetaJson(full);
  }
  const ex =
    svc.extractedPayload && typeof svc.extractedPayload === 'object' ? svc.extractedPayload : {};
  return normalizeOrderFormMetaJson({ ...ex, service_type: svc.serviceKey });
}

function buildAdditionalOneOffSnapshotMetaJson(metaJson, svc) {
  const full = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const fullSt = String(full.service_type || '')
    .trim()
    .toLowerCase();
  if (
    isAdditionalOneOffAosServiceKey(fullSt) &&
    fullSt === String(svc.serviceKey || '').toLowerCase()
  ) {
    return normalizeOrderFormMetaJson(full);
  }
  const ex =
    svc.extractedPayload && typeof svc.extractedPayload === 'object' ? svc.extractedPayload : {};
  return normalizeOrderFormMetaJson({ ...ex, service_type: svc.serviceKey });
}

function isOneOffServiceLine(svc) {
  return (
    String(svc?.serviceType || '')
      .trim()
      .toLowerCase() === 'one_off'
  );
}

/**
 * When mode is split_ongoing_orders: [formation+one-offs], [ongoing1], [ongoing2], …
 * Otherwise a single bucket (unchanged).
 */
function partitionSubmissionServiceBuckets(submissionServices, groupingMode) {
  if (groupingMode !== 'split_ongoing_orders') {
    return [submissionServices];
  }
  const list = submissionServices || [];
  const ongoing = list.filter(isOngoingOrRecurringServiceLine);
  if (ongoing.length === 0) {
    return [submissionServices];
  }
  const oneOffs = list.filter(isOneOffServiceLine);
  const buckets = [];
  if (oneOffs.length) buckets.push(oneOffs);
  for (const o of ongoing) {
    buckets.push([o]);
  }
  return buckets;
}

function evaluateTokenState(requestRow) {
  if (!requestRow) return { valid: false, reason: 'invalid' };
  if (requestRow.status === 'submitted') return { valid: false, reason: 'already_submitted' };
  if (requestRow.status === 'expired') return { valid: false, reason: 'expired' };
  if (requestRow.expiresAt != null) {
    const t = new Date(requestRow.expiresAt).getTime();
    if (!Number.isNaN(t) && t <= Date.now()) return { valid: false, reason: 'expired' };
  }
  return { valid: true };
}

async function resolveCrmClientIdForOrderFormRequest(dbClient, request) {
  if (request?.clientId && isValidId(request.clientId)) {
    return normalizeId(request.clientId);
  }
  if (!request?.leadId) return null;
  const leadFull = await leadRepo.findByIdWithEnquiryAndClient(dbClient, request.leadId);
  if (leadFull?.clientId && isValidId(leadFull.clientId)) {
    return normalizeId(leadFull.clientId);
  }
  if (leadFull?.enquiryId) {
    const crmRow = await clientRepo.findByEnquiryId(dbClient, leadFull.enquiryId);
    if (crmRow?.id && isValidId(crmRow.id)) {
      return normalizeId(crmRow.id);
    }
  }
  return null;
}

async function getOrderFormPrefillByToken(tokenInput) {
  const token = String(tokenInput || '').trim();
  if (!token) {
    const err = new Error('token is required');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const request = await orderFormRequestRepo.findByToken(client, token);
    const state = evaluateTokenState(request);
    if (!state.valid) {
      const err = new Error(
        state.reason === 'expired'
          ? 'Token expired'
          : state.reason === 'already_submitted'
            ? 'Token already submitted'
            : 'Invalid token'
      );
      err.statusCode = 400;
      err.code = state.reason || 'invalid';
      throw err;
    }

    if (request.requestType === 'onboarding_form') {
      return {
        formation_type: request.formationType,
        form_version: request.formVersion,
        prefill_available: false,
      };
    }

    await orderFormRequestRepo.markOpenedIfSent(client, request.id);

    const clientId = await resolveCrmClientIdForOrderFormRequest(client, request);
    if (!clientId) {
      return {
        formation_type: request.formationType,
        form_version: request.formVersion,
        client_id: null,
        prefill_available: false,
      };
    }

    const clientRow = await clientRepo.findById(client, clientId);
    if (!clientRow) {
      return {
        formation_type: request.formationType,
        form_version: request.formVersion,
        client_id: clientId,
        prefill_available: false,
      };
    }

    const prefillBundle = buildOrderFormPrefillFromClient(clientRow);
    return {
      formation_type: request.formationType,
      form_version: request.formVersion,
      prefill_available: true,
      ...prefillBundle,
    };
  } finally {
    client.release();
  }
}

async function getOrderFormPriceByToken(tokenInput, serviceIdInput) {
  const token = String(tokenInput || '').trim();
  if (!token) {
    const err = new Error('token is required');
    err.statusCode = 400;
    throw err;
  }
  const serviceIdRaw = String(serviceIdInput ?? '').trim();
  if (!serviceIdRaw) {
    const err = new Error('service_id is required');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const request = await orderFormRequestRepo.findByToken(client, token);
    const state = evaluateTokenState(request);
    if (!state.valid) {
      const err = new Error(
        state.reason === 'expired'
          ? 'Token expired'
          : state.reason === 'already_submitted'
            ? 'Token already submitted'
            : 'Invalid token'
      );
      err.statusCode = 400;
      err.code = state.reason || 'invalid';
      throw err;
    }

    let catalogService = await catalogServiceRepo.findByServiceId(client, serviceIdRaw);
    if (!catalogService && isValidId(serviceIdRaw)) {
      catalogService = await catalogServiceRepo.findById(client, serviceIdRaw);
    }
    if (!catalogService) {
      const err = new Error('Service not found');
      err.statusCode = 404;
      throw err;
    }

    if (request.requestType !== 'onboarding_form') {
      await orderFormRequestRepo.markOpenedIfSent(client, request.id);
    }

    const clientId = await resolveCrmClientIdForOrderFormRequest(client, request);
    let clientRow = null;
    let clientOverride = null;
    if (clientId) {
      clientRow = await clientRepo.findById(client, clientId);
      if (clientRow) {
        clientOverride = await catalogServiceClientPriceRepo.findByServiceAndClient(
          client,
          catalogService.id,
          clientId
        );
      }
    }

    const service = enrichServicePricingFields(catalogService);
    const pricing = resolveServicePrice({
      service,
      client: clientRow,
      clientOverride,
    });

    return {
      service_price: resolveDisplayServicePrice(service, pricing),
    };
  } finally {
    client.release();
  }
}

function extractCompanyData(metaJson, amlIdentity = null) {
  const rawCompanyType = resolveFlatCompanyTypeRaw(metaJson) ?? null;
  const companyType = formatCompanyTypeForDbColumn(rawCompanyType, FORMATION_COMPANY_TYPE_MAX);
  const abbrevFromMeta =
    metaJson.company_type_abbrev != null && String(metaJson.company_type_abbrev).trim() !== ''
      ? String(metaJson.company_type_abbrev).trim()
      : metaJson.new_company &&
          typeof metaJson.new_company === 'object' &&
          metaJson.new_company.company_type_abbrev != null &&
          String(metaJson.new_company.company_type_abbrev).trim() !== ''
        ? String(metaJson.new_company.company_type_abbrev).trim()
        : null;
  const companyTypeAbbrev =
    abbrevFromMeta || extractCompanyTypeAbbrevFromLabel(rawCompanyType) || null;
  const partyArrays = collectPartyArraysFromOrderFormMeta(metaJson);
  const directors = partyArrays.directors;
  const shareholders = partyArrays.shareholders;
  const beneficialOwnersRaw = partyArrays.beneficialOwners;
  const beneficialOwners = Array.isArray(beneficialOwnersRaw)
    ? beneficialOwnersRaw.map((row) => mapBeneficialOwnerRow(row))
    : [];

  const numBeneficialOwnersRaw = getPathValue(metaJson, ['num_beneficial_owners']);
  const numBeneficialOwners =
    numBeneficialOwnersRaw != null && String(numBeneficialOwnersRaw).trim() !== ''
      ? Number(numBeneficialOwnersRaw)
      : beneficialOwners.length;

  const hasCorporateShareholderVal = getPathValue(metaJson, [
    'has_corporate_shareholder',
    'company.has_corporate_shareholder',
    'company.hasCorporateShareholder',
  ]);
  const hasEeaDirectorVal = getPathValue(metaJson, [
    'has_eea_director',
    'eea.has_eea_resident_director',
    'company.has_eea_director',
    'company.hasEeaDirector',
  ]);

  const ppsnVal = getPathValue(metaJson, ['ppsn', 'ppsn_number', 'ppsn_provided', 'company.ppsn']);
  let ppsnProvided =
    toBoolean(ppsnVal) !== null ? toBoolean(ppsnVal) : hasAnyNonEmpty(ppsnVal) ? true : false;
  if (!ppsnProvided && Array.isArray(directors)) {
    ppsnProvided = directors.some((d) => {
      const id =
        d?.pps_number ??
        d?.ppsn ??
        d?.ppsn_number ??
        d?.ipn ??
        d?.ipn_number ??
        d?.rbo ??
        d?.rbo_number;
      return id != null && String(id).trim() !== '';
    });
  }

  const hasCorporateShareholder =
    toBoolean(hasCorporateShareholderVal) !== null
      ? toBoolean(hasCorporateShareholderVal)
      : Array.isArray(shareholders)
        ? shareholders.some((s) => {
            if (toBoolean(s?.is_corporate ?? s?.isCorporate) === true) return true;
            const typeStr = String(s?.type || '')
              .trim()
              .toLowerCase();
            return typeStr !== '' && typeStr !== 'individual' && typeStr !== 'natural person';
          })
        : false;

  const hasEeaDirector =
    toBoolean(hasEeaDirectorVal) !== null
      ? toBoolean(hasEeaDirectorVal)
      : Array.isArray(directors)
        ? directors.some((d) => toBoolean(d?.is_eea ?? d?.isEea) === true)
        : false;

  const amlFlags = {
    corporateShareholder: hasCorporateShareholder,
    eeaDirector: hasEeaDirector,
    ppsnProvided,
  };

  let clientType =
    amlIdentity?.clientType ??
    getPathValue(metaJson, ['client_type', 'client.type', 'clientType']) ??
    'One-off Client';
  if (!amlIdentity?.clientType && String(clientType).toLowerCase() === 'standard client') {
    clientType = 'One-off Client';
  }

  const hasRelianceLetterRaw = getPathValue(metaJson, [
    'has_reliance_letter',
    'client.has_reliance_letter',
    'client.hasRelianceLetter',
  ]);
  const hasRelianceLetter =
    amlIdentity != null
      ? amlIdentity.isRelianceLetter === true
      : toBoolean(hasRelianceLetterRaw) === true;
  const companyName =
    getPathValue(metaJson, [
      'company_name',
      'company.name',
      'companyName',
      'company_details.company_name',
      'branch_details.branch_name',
      'customer_details.company_name',
      'client_details.company_name',
      'first_choice_name',
      'second_choice_name',
      'first_choice_company_name',
      'second_choice_company_name',
      'new_company.first_choice_name',
      'new_company.second_choice_name',
      'company_details.first_choice_name',
      'company_details.second_choice_name',
      'company_details.first_choice_company_name',
      'company_details.second_choice_company_name',
    ]) ?? null;
  const formationSubtype = formatCompanyTypeForDbColumn(
    getPathValue(metaJson, [
      'formation_subtype',
      'company.formation_subtype',
      'company.formationSubtype',
    ]) ?? resolveFlatCompanyTypeRaw(metaJson),
    FORMATION_COMPANY_TYPE_MAX
  );

  const vifRequired = !ppsnProvided;
  const corporateShareholderLetterRequired = hasCorporateShareholder;
  const bondRequired = !hasEeaDirector;
  const paAml = getPathValue(metaJson, ['pa_aml']);
  const amlPep = getPathValue(metaJson, ['aml_pep']);
  const registeredOffice =
    metaJson.registered_office && typeof metaJson.registered_office === 'object'
      ? metaJson.registered_office
      : null;
  const tradingAddress =
    metaJson.trading_address && typeof metaJson.trading_address === 'object'
      ? metaJson.trading_address
      : null;
  const centralAdminAddress =
    metaJson.central_admin_address && typeof metaJson.central_admin_address === 'object'
      ? metaJson.central_admin_address
      : null;

  const derivedFlags = {
    bond_required: bondRequired,
    vif_required: vifRequired,
    corporate_shareholder_letter_required: corporateShareholderLetterRequired,
    ...(paAml && typeof paAml === 'object' ? { pa_aml: paAml } : {}),
    ...(amlPep && typeof amlPep === 'object' ? { aml_pep: amlPep } : {}),
    ...(registeredOffice ? { registered_office: registeredOffice } : {}),
    ...(tradingAddress ? { trading_address: tradingAddress } : {}),
    ...(centralAdminAddress ? { central_admin_address: centralAdminAddress } : {}),
    ...(metaJson.reg_office_choice !== undefined && metaJson.reg_office_choice !== null
      ? { reg_office_choice: metaJson.reg_office_choice }
      : {}),
    ...(metaJson.formation_service ? { formation_service: metaJson.formation_service } : {}),
    ...(getPathValue(metaJson, ['company_objects', 'new_company.objects'])
      ? {
          company_objects: getPathValue(metaJson, ['company_objects', 'new_company.objects']),
        }
      : {}),
  };

  return {
    companyType,
    companyTypeAbbrev,
    directors: Array.isArray(directors) ? directors : [],
    shareholders: Array.isArray(shareholders) ? shareholders : [],
    beneficialOwners,
    numBeneficialOwners: Number.isFinite(numBeneficialOwners)
      ? numBeneficialOwners
      : beneficialOwners.length,
    hasCorporateShareholder,
    hasEeaDirector,
    ppsnProvided,
    amlFlags,
    clientType,
    hasRelianceLetter,
    bondRequired,
    companyName,
    formationSubtype,
    derivedFlags,
  };
}

function pipedOptionLabel(v) {
  if (v == null || v === '') return '';
  const s = String(v).trim();
  if (!s) return '';
  const i = s.indexOf('|');
  return i >= 0 ? s.slice(0, i).trim() : s;
}

function dropdownList(grouped, catKey) {
  const raw = grouped[catKey];
  if (!Array.isArray(raw)) return [];
  return raw.map((o) => ({ id: normalizeId(o.id), label: String(o.label || '') }));
}

function matchDropdownOptionId(options, tester) {
  for (const o of options) {
    const l = normDropdownLabel(o.label);
    if (tester(l, o)) return o.id;
  }
  return null;
}

const {
  SUB_CATEGORY_TO_ONGOING_SERVICE_ALIASES,
  SERVICE_KEY_TO_SUB_SERVICE,
  normDropdownLabel,
  resolveSubServiceOptionToOrderLine,
} = require('./sub-service-key-map');

function resolveServiceTypeIdByAliases(grouped, categoryKey, aliases) {
  const opts = dropdownList(grouped, categoryKey);
  for (const al of aliases) {
    const want = normDropdownLabel(al);
    const id = matchDropdownOptionId(
      opts,
      (l) => l === want || l.includes(want) || want.includes(l)
    );
    if (id) return id;
  }
  return null;
}

/**
 * Resolve CRM dropdown option ids for enquiry service mappings from normalised order-form meta.
 */
async function resolveEnquiryServiceIdsFromOrderFormMeta(metaJson, formationType) {
  const ft = normalizeOrderFormFormationType(formationType) || DEFAULT_FORMATION_TYPE;
  const primaryFormationServiceKey = resolveServiceKeyFromFormationType(ft);

  const grouped = await dropdownService.getGroupedDropdowns();
  const client = await pool.connect();
  let templateLabelsByKey;
  try {
    templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(client);
  } finally {
    client.release();
  }

  const services = extractServicesFromSubmission(metaJson, templateLabelsByKey, ft);
  const subIds = [];
  const subCategoriesUsed = new Set();
  const unmatchedServiceKeys = [];

  const standaloneOngoingKey = String(metaJson?.service_type || '')
    .trim()
    .toLowerCase();
  const skipFormationSubServiceForLeadMappings =
    (standaloneOngoingKey && isKnownOngoingServiceFormKey(standaloneOngoingKey)) ||
    (standaloneOngoingKey && isAdditionalOneOffAosServiceKey(standaloneOngoingKey));

  const companyTypeRaw =
    getPathValue(metaJson, ['company_type', 'company.type', 'companyType']) ?? null;
  const formationOpts = dropdownList(grouped, 'formation_sub_service');
  let formationSubId = null;
  if (!skipFormationSubServiceForLeadMappings && ft === 'branch') {
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      const nl = normDropdownLabel(l);
      return nl.includes('branch') && (nl.includes('formation') || nl.includes('form'));
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) =>
        normDropdownLabel(l).includes('branch')
      );
    }
  } else if (!skipFormationSubServiceForLeadMappings && ft === 'readymade') {
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      const nl = normDropdownLabel(l);
      return (
        (nl.includes('readymade') || nl.includes('shelf') || nl.includes('dac')) &&
        (nl.includes('formation') || nl.includes('form') || nl.includes('company'))
      );
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) => {
        const nl = normDropdownLabel(l);
        return nl.includes('readymade') || nl.includes('shelf') || nl.includes('dac');
      });
    }
  } else if (!skipFormationSubServiceForLeadMappings && ft === 'uk') {
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      const nl = normDropdownLabel(l);
      return (
        nl.includes('uk') &&
        (nl.includes('formation') ||
          nl.includes('form') ||
          nl.includes('company') ||
          nl.includes('limited'))
      );
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) => {
        const nl = normDropdownLabel(l);
        return (
          (nl.includes('england') || nl.includes('wales') || nl.includes('scotland')) &&
          (nl.includes('formation') || nl.includes('form') || nl.includes('company'))
        );
      });
    }
  } else if (!skipFormationSubServiceForLeadMappings && ft === 'express') {
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      const nl = normDropdownLabel(l);
      return (
        nl.includes('express') &&
        (nl.includes('formation') ||
          nl.includes('form') ||
          nl.includes('company') ||
          nl.includes('lodge'))
      );
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) =>
        normDropdownLabel(l).includes('express')
      );
    }
  } else if (!skipFormationSubServiceForLeadMappings && ft === 'business') {
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      const nl = normDropdownLabel(l);
      return (
        (nl.includes('business') && nl.includes('name') && nl.includes('registration')) ||
        (nl.includes('business') && nl.includes('name')) ||
        (nl.includes('trading') && nl.includes('name'))
      );
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) => {
        const nl = normDropdownLabel(l);
        return nl.includes('business') || nl.includes('trading');
      });
    }
  } else if (!skipFormationSubServiceForLeadMappings) {
    const wantForm = normDropdownLabel(pipedOptionLabel(companyTypeRaw));
    formationSubId = matchDropdownOptionId(formationOpts, (l) => {
      if (!wantForm) return l === 'company formation';
      return l === wantForm || l.includes(wantForm) || wantForm.includes(l);
    });
    if (!formationSubId) {
      formationSubId = matchDropdownOptionId(formationOpts, (l) => l === 'company formation');
    }
  }
  if (!skipFormationSubServiceForLeadMappings) {
    if (!formationSubId && formationOpts[0]) formationSubId = formationOpts[0].id;
    if (formationSubId) {
      subIds.push(formationSubId);
      subCategoriesUsed.add('formation_sub_service');
    } else if (services.some((s) => s.serviceKey === primaryFormationServiceKey)) {
      unmatchedServiceKeys.push(primaryFormationServiceKey);
      logUnlinked(
        'warn',
        ft === 'branch'
          ? 'Formation sub-service not mapped for branch (check CRM dropdown labels)'
          : ft === 'readymade'
            ? 'Formation sub-service not mapped for readymade / DAC (check CRM dropdown labels)'
            : ft === 'uk'
              ? 'Formation sub-service not mapped for UK (check CRM dropdown labels)'
              : ft === 'express'
                ? 'Formation sub-service not mapped for express (check CRM dropdown labels)'
                : ft === 'business'
                  ? 'Formation sub-service not mapped for business name registration (check CRM dropdown labels)'
                  : 'Formation sub-service not mapped (empty or unknown company_type)',
        {
          companyTypeRaw: companyTypeRaw != null ? String(companyTypeRaw).slice(0, 200) : null,
          formationType: ft,
        }
      );
    }
  }

  for (const svc of services) {
    if (svc.serviceKey === primaryFormationServiceKey) continue;
    const conf = SERVICE_KEY_TO_SUB_SERVICE[svc.serviceKey];
    if (!conf) {
      unmatchedServiceKeys.push(svc.serviceKey);
      continue;
    }
    const opts = dropdownList(grouped, conf.cat);
    let sid = null;
    for (const al of conf.aliases) {
      const want = normDropdownLabel(al);
      sid = matchDropdownOptionId(opts, (l) => l === want || l.includes(want) || want.includes(l));
      if (sid) break;
    }
    if (sid) {
      subIds.push(sid);
      subCategoriesUsed.add(conf.cat);
    } else {
      unmatchedServiceKeys.push(svc.serviceKey);
      logUnlinked('warn', 'Order-form service key not matched to CRM sub-service dropdown', {
        serviceKey: svc.serviceKey,
        serviceName: svc.serviceName,
        dropdownCategory: conf.cat,
      });
    }
  }

  const uniqSub = [...new Set(subIds)];
  const typeIds = new Set();
  for (const cat of subCategoriesUsed) {
    if (cat === 'formation_sub_service') {
      const id = resolveServiceTypeIdByAliases(grouped, 'one_off_service_type', ['formation']);
      if (id) typeIds.add(id);
    }
    if (cat === 'additional_one_off_sub_service') {
      const id = resolveServiceTypeIdByAliases(grouped, 'one_off_service_type', [
        'additional one-off services',
        'additional one-off',
      ]);
      if (id) typeIds.add(id);
    }
    const ongoingAliases = SUB_CATEGORY_TO_ONGOING_SERVICE_ALIASES[cat];
    if (ongoingAliases) {
      const id = resolveServiceTypeIdByAliases(grouped, 'ongoing_service_type', ongoingAliases);
      if (id) typeIds.add(id);
    }
  }

  const hasOneOff =
    subCategoriesUsed.has('formation_sub_service') ||
    subCategoriesUsed.has('additional_one_off_sub_service');
  const hasOngoing = [...subCategoriesUsed].some((c) => SUB_CATEGORY_TO_ONGOING_SERVICE_ALIASES[c]);
  const serviceCatOpts = dropdownList(grouped, 'service_category');
  const categoryIds = [];
  if (hasOngoing) {
    const id = matchDropdownOptionId(serviceCatOpts, (l) => l === 'ongoing');
    if (id) categoryIds.push(id);
  }
  if (hasOneOff) {
    const id = matchDropdownOptionId(
      serviceCatOpts,
      (l) => l === 'one-off' || l.includes('one-off')
    );
    if (id) categoryIds.push(id);
  }

  return {
    service_category_ids: [...new Set(categoryIds)],
    service_type_ids: [...typeIds],
    sub_service_ids: uniqSub,
    unmatchedServiceKeys,
    skipFormationSubServiceForLeadMappings,
    standaloneOngoingKey,
    formationType: ft,
  };
}

async function syncEnquiryServiceMappingsFromOrderForm(client, enquiryId, metaJson, formationType) {
  const eid = normalizeId(enquiryId);
  if (!eid || !isValidId(eid)) return;
  const resolved = await resolveEnquiryServiceIdsFromOrderFormMeta(metaJson, formationType);
  await enquiryServiceMappingRepo.setServiceCategoriesForEnquiry(
    client,
    eid,
    resolved.service_category_ids
  );
  await enquiryServiceMappingRepo.setServiceTypesForEnquiry(client, eid, resolved.service_type_ids);
  await enquiryServiceMappingRepo.setSubServicesForEnquiry(client, eid, resolved.sub_service_ids);
}

/**
 * Build payload for leadService.createManual from normalised order-form meta (token-less path).
 * @param {object} [options]
 * @param {number|null} [options.existingLeadIdForSameEmail] - when set, another lead already exists for dedupe email (Phase 2 note on description).
 * @param {string} [options.formationType] - intake label e.g. `company`, `branch`, `readymade` (from unlinked row / portal).
 */
async function buildLeadManualPayloadFromUnlinkedMeta(metaJson, options = {}) {
  const formationType =
    normalizeOrderFormFormationType(options.formationType) || DEFAULT_FORMATION_TYPE;
  const resolved = await resolveEnquiryServiceIdsFromOrderFormMeta(metaJson, formationType);
  const {
    service_category_ids: categoryIds,
    service_type_ids: typeIds,
    sub_service_ids: uniqSub,
    unmatchedServiceKeys,
    skipFormationSubServiceForLeadMappings,
    standaloneOngoingKey,
    formationType: ft,
  } = resolved;

  let fn = String(getPathValue(metaJson, ['first_name', 'contact_first_name']) || '').trim();
  let ln = String(getPathValue(metaJson, ['last_name', 'contact_last_name']) || '').trim();
  if (!fn && !ln) {
    const cn = String(getPathValue(metaJson, ['contact_name', 'name']) || '').trim();
    const parts = cn.split(/\s+/).filter(Boolean);
    fn = parts[0] || '';
    ln = parts.slice(1).join(' ') || '';
  }
  if (!fn && !ln) {
    const picked = pickNamesFromOrderFormStructure(metaJson);
    fn = picked.first;
    ln = picked.last;
  }
  if (!fn) {
    const fallbackEmailForName = String(
      getPathValue(metaJson, [
        'email',
        'client_details.email',
        'customer_details.email',
        'company_details.email',
      ]) || ''
    ).trim();
    fn = firstNameFromEmailLocalPart(fallbackEmailForName) || 'Order form';
  }

  const standaloneAosKey =
    standaloneOngoingKey && isAdditionalOneOffAosServiceKey(standaloneOngoingKey)
      ? standaloneOngoingKey
      : '';
  let description =
    skipFormationSubServiceForLeadMappings && standaloneAosKey
      ? `Lead created automatically from an additional one-off order form submission (${standaloneAosKey}). `
      : skipFormationSubServiceForLeadMappings
        ? `Lead created automatically from an ongoing/recurring order form submission (${standaloneOngoingKey}). `
        : ft === 'branch'
          ? 'Lead created automatically from a direct branch formation order form submission '
          : ft === 'readymade'
            ? 'Lead created automatically from a direct readymade (DAC) company order form submission '
            : ft === 'uk'
              ? 'Lead created automatically from a direct UK company formation order form submission '
              : ft === 'express'
                ? 'Lead created automatically from a direct express company formation order form submission '
                : ft === 'business'
                  ? 'Lead created automatically from a direct business name registration order form submission '
                  : 'Lead created automatically from a direct Company Formation order form submission ';
  if (options.existingLeadIdForSameEmail != null) {
    description +=
      ' A prior lead already existed for this email; this submission adds a new lead. ' +
      'If a client already exists for this email, the subsequent order is attached to that existing client.';
  }
  if (!uniqSub.length) {
    description +=
      ' (No sub-services were mapped from the form; please review selections and CRM dropdown labels.)';
  } else if (unmatchedServiceKeys.length) {
    description += ` (Some form services could not be mapped to CRM sub-services: ${unmatchedServiceKeys.join(', ')}.)`;
  }

  return {
    source: 'Order Form',
    lead_status: 'New Lead',
    form_source: 'Company Check',
    source_website: 'companyformation.ie',
    decision_timeframe: '1-3 month',
    phone_country_code: '+353',
    assigned_to_user_id: null,
    first_name: fn,
    last_name: ln || null,
    company_name:
      ft === 'branch'
        ? getPathValue(metaJson, [
            'parent_company_legal_name',
            'mother_company_legal_name',
            'company_name',
            'company.name',
            'companyName',
          ]) || 'TBD'
        : ft === 'readymade'
          ? getPathValue(metaJson, [
              'proposed_new_name',
              'existing_company_name',
              'company_name',
              'company.name',
              'companyName',
            ]) || 'TBD'
          : ft === 'uk'
            ? getPathValue(metaJson, [
                'first_choice_name',
                'second_choice_name',
                'first_choice_company_name',
                'second_choice_company_name',
                'company_details.first_choice_name',
                'company_details.second_choice_name',
                'company_details.first_choice_company_name',
                'company_details.second_choice_company_name',
                'company_name',
                'company.name',
                'companyName',
              ]) || 'TBD'
            : ft === 'express'
              ? getPathValue(metaJson, [
                  'first_choice_name',
                  'second_choice_name',
                  'new_company.first_choice_name',
                  'new_company.second_choice_name',
                  'company_name',
                  'company.name',
                  'companyName',
                ]) || 'TBD'
              : ft === 'business'
                ? getPathValue(metaJson, [
                    'business_trading_name_type',
                    'limited_company_business_name',
                    'business_details.name_required',
                    'client_details.company_name',
                    'company_name',
                    'company.name',
                    'companyName',
                  ]) || 'TBD'
                : getPathValue(metaJson, [
                    'company_name',
                    'company_details.company_name',
                    'company.name',
                    'companyName',
                  ]) || 'TBD',
    email:
      getPathValue(metaJson, [
        'email',
        'client_details.email',
        'customer_details.email',
        'company_details.email',
      ]) || null,
    phone:
      getPathValue(metaJson, ['phone', 'client_details.phone', 'customer_details.phone']) || null,
    description,
    service_category_ids: categoryIds,
    service_type_ids: [...typeIds],
    sub_service_ids: uniqSub,
  };
}

async function createAndSendOrderFormRequest(leadId, payload, userId, { resend = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const toEmail = (lead.email || '').trim();
    if (!toEmail) {
      const err = new Error('Lead has no email address');
      err.statusCode = 400;
      throw err;
    }
    if (!userId) {
      const err = new Error('Unauthorized');
      err.statusCode = 401;
      throw err;
    }

    const mailboxId = parseMailboxIdParam(payload.mailbox_id ?? payload.mailboxId);
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      const err = new Error('Mailbox not found or access denied');
      err.statusCode = 404;
      throw err;
    }

    let formationType = DEFAULT_FORMATION_TYPE;
    if (
      payload.formation_type !== undefined &&
      payload.formation_type !== null &&
      String(payload.formation_type).trim() !== ''
    ) {
      const n = normalizeOrderFormFormationType(payload.formation_type);
      if (!isAllowedOrderFormFormationType(n)) {
        const err = new Error(
          `formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')}`
        );
        err.statusCode = 400;
        throw err;
      }
      formationType = n;
    }
    const formVersion = String(payload.form_version || 'v1').trim() || 'v1';
    await orderFormRequestRepo.expireActiveByLead(client, leadId, formationType);

    const token = generateToken();
    const formIds = Array.isArray(payload.form_id) ? payload.form_id : [payload.form_id];
    const normalizedIds = formIds
      .filter((id) => id !== null && id !== undefined && id !== '')
      .map((id) => normalizeId(id))
      .filter((id) => isValidId(id));
    if (normalizedIds.length === 0) {
      const err = new Error('form_id is required');
      err.statusCode = 400;
      throw err;
    }
    const selectedForms = await orderFormRepo.findByIds(client, normalizedIds);
    if (!Array.isArray(selectedForms) || selectedForms.length === 0) {
      const err = new Error('Order form not found');
      err.statusCode = 404;
      throw err;
    }
    const returnedFormKeys = new Set(selectedForms.map((f) => idKey(f.id)).filter(Boolean));
    if (
      returnedFormKeys.size !== normalizedIds.length ||
      !normalizedIds.every((id) => returnedFormKeys.has(idKey(id)))
    ) {
      const err = new Error('One or more selected order forms were not found');
      err.statusCode = 404;
      throw err;
    }
    const selectedFormIds = selectedForms.map((f) => normalizeId(f.id));
    const emailBody = buildBodyWithSelectedOrderFormLinks(payload.body, selectedForms, token);

    const requestRow = await orderFormRequestRepo.create(client, {
      leadId,
      email: toEmail,
      formationType,
      token,
      expiresAt: null,
      mailboxId,
      subject: String(payload.subject || '').trim(),
      body: String(payload.body || '').trim(),
      createdByUserId: userId,
      formVersion,
    });

    await outlookService.sendMailWithToken(access.accessToken, access.mailboxEmail, {
      to: toEmail,
      subject: String(payload.subject || '').trim(),
      body: emailBody,
    });

    await enquiryRepo.updateStatus(client, lead.enquiryId, 'Order Form Sent');
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Status: Order Form Sent',
        description: resend ? 'Order form re-sent' : 'Order form sent',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
        newValue: 'Order Form Sent',
      },
      client
    );

    await client.query('COMMIT');

    return {
      sent: true,
      resend,
      orderFormRequestId: requestRow.id,
      status: requestRow.status,
      expiresAt: requestRow.expiresAt,
      formationType: requestRow.formationType,
      formIds: selectedFormIds,
      links: selectedForms.map((f) => ({
        id: f.id,
        name: f.name,
        link: appendTokenToLink(f.link, token),
      })),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Snapshot all extracted submission services onto the submission row (audit).
 */
async function insertOrderSubmissionServiceSnapshotRows(client, submissionId, submissionServices) {
  for (const svc of submissionServices || []) {
    await orderSubmissionServiceRepo.create(client, {
      submissionId,
      serviceKey: svc.serviceKey,
      serviceName: svc.serviceName,
      extractedPayload: svc.extractedPayload,
    });
  }
}

/**
 * Per-line team/assignee: (1) assignment rule for this service_key, (2) existing line, (3) lead defaults.
 * Order-level / first-service assignment must not override a different service line.
 */
async function resolveOrderServiceLineAssignment(
  client,
  { metaJson, submissionServices, serviceKey, existingLine, leadFull }
) {
  const ruleHit = serviceKey
    ? await assignmentRuleService.resolveAssignmentForOrderFormSubmitInTransaction(client, {
        metaJson,
        submissionServices,
        targetServiceKey: serviceKey,
      })
    : null;

  const assignedToUserId =
    ruleHit?.assignedToUserId != null
      ? ruleHit.assignedToUserId
      : existingLine?.assignedToUserId != null
        ? existingLine.assignedToUserId
        : (leadFull?.assignedToUserId ?? null);
  const teamId =
    ruleHit?.departmentId != null
      ? ruleHit.departmentId
      : existingLine?.teamId != null
        ? existingLine.teamId
        : (leadFull?.departmentId ?? null);

  return { assignedToUserId, teamId };
}

/**
 * Persist submission line items + `order_services` (+ stages) for one order form submit or revision.
 * @param {object} [options]
 * @param {boolean} [options.skipOrderSubmissionRows] - when true, only materialise `order_services` (snapshot rows inserted separately).
 */
async function createOrderFormSubmissionServiceLines(client, ctx, options = {}) {
  const {
    submission,
    orderId,
    submissionServices,
    leadFull,
    request,
    metaJson,
    extracted,
    clientId,
  } = ctx;
  const skipOrderSubmissionRows = options.skipOrderSubmissionRows === true;
  const existingOrderServices = options.existingOrderServices ?? null;
  const allSubmissionServices = options.allSubmissionServices ?? submissionServices;
  const stageActivationNote = options.stageActivationNote || 'Initial stage activated';
  for (const svc of submissionServices) {
    if (!skipOrderSubmissionRows) {
      await orderSubmissionServiceRepo.create(client, {
        submissionId: submission.id,
        serviceKey: svc.serviceKey,
        serviceName: svc.serviceName,
        extractedPayload: svc.extractedPayload,
      });
    }

    let template = await serviceStageTemplateRepo.findActiveByServiceKey(client, svc.serviceKey);
    if (!template && !FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS.has(svc.serviceKey)) {
      template = await serviceStageTemplateRepo.findActiveByServiceKey(client, 'company_formation');
    }

    const serviceCost = resolveOrderServiceLineCost(svc, submissionServices);

    const { assignedToUserId: serviceAssignedToUserId, teamId: serviceTeamId } =
      await resolveOrderServiceLineAssignment(client, {
        metaJson,
        submissionServices: allSubmissionServices,
        serviceKey: svc.serviceKey,
        existingLine: null,
        leadFull,
      });

    const orderService = await orderServiceRepo.create(client, {
      orderId,
      serviceKey: svc.serviceKey,
      serviceName: svc.serviceName,
      serviceType: svc.serviceType,
      teamId: serviceTeamId,
      assignedToUserId: serviceAssignedToUserId,
      templateId: template?.id ?? null,
      templateVersion: 1,
      serviceCost,
      status: 'active',
      rawSourceJson: svc.extractedPayload,
    });

    const ongoingCoPatch = buildOngoingStandaloneOrderServiceCompanyPatch(svc.extractedPayload);
    if (ongoingCoPatch) {
      await orderServiceRepo.updateCompanyIncorporationByOrderScope(
        client,
        normalizeId(orderId),
        orderService.id,
        ongoingCoPatch
      );
    }

    if (isOngoingOrRecurringServiceLine(svc) && clientId != null && isValidId(clientId)) {
      const recurringFields = buildRecurringUpsertFromOrderServiceLine(svc);
      await recurringServiceRepo.upsertPendingFromOrderService(client, {
        clientId: normalizeId(clientId),
        orderId: normalizeId(orderId),
        orderServiceId: orderService.id,
        ...recurringFields,
      });
      await ongoingServiceFormSnapshotRepo.upsertFromOrderService(client, {
        orderServiceId: orderService.id,
        clientId: normalizeId(clientId),
        orderId: normalizeId(orderId),
        serviceKey: svc.serviceKey,
        metaJson: buildOngoingSnapshotMetaJson(metaJson, svc),
      });
    }
    if (
      String(svc?.serviceType || '')
        .trim()
        .toLowerCase() === 'one_off' &&
      isAdditionalOneOffAosServiceKey(svc.serviceKey) &&
      clientId != null &&
      isValidId(clientId)
    ) {
      const snapshotMeta = buildAdditionalOneOffSnapshotMetaJson(metaJson, svc);
      await additionalOneOffSnapshotRepo.upsertFromOrderService(client, {
        orderServiceId: orderService.id,
        clientId: normalizeId(clientId),
        orderId: normalizeId(orderId),
        serviceKey: svc.serviceKey,
        serviceTypeInput: snapshotMeta?.service_type || svc.serviceKey,
        metaJson: snapshotMeta,
      });
      const deferAosPortfolio = shouldDeferAosPortfolioOnIntake(svc.serviceKey, {
        submissionServices: allSubmissionServices,
        existingOrderServices,
      });
      if (
        shouldCreatePortfolioForAdditionalOneOffAosServiceKey(svc.serviceKey) &&
        !deferAosPortfolio
      ) {
        await servicePortfolioRepo.upsertFromOrderService(client, {
          orderServiceId: orderService.id,
          clientId: normalizeId(clientId),
          orderId: normalizeId(orderId),
          serviceKey: svc.serviceKey,
          currentStage: 'service_ordered',
          status: 'active',
          workflowBranch: null,
          metaJson: snapshotMeta,
          assignedOwnerUserId: serviceAssignedToUserId ?? null,
        });
      }
    }

    if (serviceAssignedToUserId != null) {
      await orderServiceAssignmentRepo.create(client, {
        orderServiceId: orderService.id,
        assignedToUserId: serviceAssignedToUserId,
        assignedBy: request.createdByUserId ?? null,
      });
    }

    if (template) {
      const { steps, bundledWithFormation } = await resolveOrderServiceTemplateStepsForLine(
        client,
        {
          template,
          svc,
          metaJson,
          extracted,
          request,
          submissionServices: allSubmissionServices,
          existingOrderServices,
        }
      );
      if (steps.length > 0) {
        const stageInstances = await orderServiceStageRepo.bulkCreateFromTemplateSteps(
          client,
          orderService.id,
          steps
        );
        await activateInitialOrderServiceStages(client, {
          orderServiceId: orderService.id,
          stageInstances,
          svc,
          bundledWithFormation,
          performedByUserId: request.createdByUserId ?? null,
          note: stageActivationNote,
          metadata: { serviceKey: svc.serviceKey },
        });
        await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, orderService.id);
      }
    }
  }
}

/**
 * Onboarding form submit — stores submission only; no order/client creation.
 */
async function executeOnboardingFormSubmissionInTransaction(client, { request, metaJson, formVersion }) {
  let paClientId = request.paClientId ?? null;
  const submitEmail =
    getPathValue(metaJson, [
      'email',
      'practice_details.email',
      'client_details.email',
      'customer_details.email',
    ]) || request.email;
  if (!paClientId && submitEmail) {
    const paByEmail = await paClientRepo.findByEmailNormalized(client, submitEmail);
    if (paByEmail) paClientId = paByEmail.id;
  }
  if (!paClientId && request.leadId) {
    const paByLead = await paClientRepo.findByLeadId(client, request.leadId);
    if (paByLead) paClientId = paByLead.id;
  }

  const submission = await orderFormSubmissionRepo.create(client, {
    leadId: request.leadId,
    orderFormRequestId: request.id,
    formationType: request.formationType || 'company',
    formVersion,
    metaJson,
    paClientId,
  });

  await orderFormRequestRepo.markSubmitted(client, request.id);

  if (paClientId) {
    await paClientDocumentRepo.upsertForPaClient(client, paClientId, 'onboarding_form', {
      status: 'submitted',
      orderFormRequestId: request.id,
      orderFormSubmissionId: submission.id,
      submittedAt: new Date(),
    });
    await paNotificationRepo.create(client, {
      paClientId,
      title: 'Onboarding form received',
      message: 'Your onboarding form has been submitted successfully.',
      type: 'onboarding_submitted',
      referenceType: 'submission',
      referenceId: submission.id,
    });
    await paActivityLogRepo.create(client, {
      paClientId,
      action: 'onboarding_form_submitted',
      newValue: submission.id,
      performedByPaClientId: paClientId,
    });
  }

  const lead = await leadRepo.findByIdWithEnquiryAndClient(client, request.leadId);
  if (lead?.enquiryId != null) {
    await enquiryRepo.updateStatus(client, lead.enquiryId, 'Onboarding Received');
  }

  await leadActivityService.logLeadActivity(
    request.leadId,
    {
      activityType: 'stage_update',
      title: 'Onboarding form received',
      description: 'PA onboarding form submitted via token',
      activityTag: 'EXTERNAL',
      newValue: 'Onboarding Received',
    },
    client
  );

  let crmClientId = null;
  const leadFull = await leadRepo.findByIdWithEnquiryAndClient(client, request.leadId);
  if (leadFull?.clientId) {
    crmClientId = leadFull.clientId;
  } else if (leadFull?.enquiryId) {
    const crmRow = await clientRepo.findByEnquiryId(client, leadFull.enquiryId);
    crmClientId = crmRow?.id ?? null;
  }
  if (!crmClientId && paClientId) {
    const paRow = await paClientRepo.findById(client, paClientId);
    crmClientId = paRow?.clientId ?? null;
  }
  if (crmClientId) {
    await paOnboardingProfile.applyPaOnboardingMeta(client, {
      crmClientId,
      paClientId,
      metaJson,
    });
  }

  return { submission, request, metaJson, formVersion, paClientId };
}

/**
 * Runs submission → client → order → services → lead converted inside an open transaction.
 * Caller must COMMIT or ROLLBACK.
 */
async function executeOrderFormSubmissionInTransaction(client, { request, metaJson, formVersion }) {
  const isPaPortal = isPaPortalOrderRequest(request);
  let paFirmClientRow = null;

  const pipelineLeadId = normalizeId(request.leadId);
  const leadFull = await leadRepo.findByIdWithEnquiryAndClient(client, pipelineLeadId);
  if (!leadFull) {
    const err = new Error(
      `Lead ${pipelineLeadId} was not found (enquiry join) for order form submit`
    );
    err.statusCode = 500;
    err.code = 'lead_missing_for_order_form';
    throw err;
  }

  if (isPaPortal) {
    const resolved = await resolvePaFirmClientRow(client, request);
    paFirmClientRow = resolved.clientRow;
  }

  const amlIdentity = deriveClientAmlIdentityFromLeadAndMeta(leadFull, metaJson);
  assertExpressFormationOrderAllowed(metaJson, amlIdentity);

  const submission = await orderFormSubmissionRepo.create(client, {
    leadId: request.leadId,
    orderFormRequestId: request.id,
    formationType: request.formationType,
    formVersion,
    metaJson,
    paClientId: isPaPortal ? request.paClientId : null,
  });

  let extracted = null;
  const standaloneOngoingOnly = isStandaloneOngoingOrderFormMeta(metaJson);
  if (request.formationType === 'company') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    if (!standaloneOngoingOnly) {
      await formationCompanyDataRepo.create(client, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...extracted,
      });
    }
  } else if (request.formationType === 'branch') {
    extracted = extractBranchForOrderHeader(metaJson, amlIdentity);
  } else if (request.formationType === 'readymade') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const p = extractReadymadePersistPayload(metaJson);
    const nm = p.proposedNewName || p.existingCompanyName || extracted.companyName;
    extracted = { ...extracted, companyName: nm };
  } else if (request.formationType === 'uk') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pUk = extractUkPersistPayload(metaJson);
    const nmUk = pUk.firstChoiceCompanyName || pUk.secondChoiceCompanyName || extracted.companyName;
    extracted = { ...extracted, companyName: nmUk };
  } else if (request.formationType === 'express') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pEx = extractExpressPersistPayload(metaJson);
    const nmEx = pEx.firstChoiceCompanyName || pEx.secondChoiceCompanyName || extracted.companyName;
    extracted = { ...extracted, companyName: nmEx };
  }

  const emailKey = normalizeEmailForClientDedupe(
    leadFull?.email || getPathValue(metaJson, ['email'])
  );

  let clientRow = null;
  let clientCreatedInSubmission = false;
  if (isPaPortal) {
    clientRow = paFirmClientRow;
  } else if (request.clientId && isValidId(request.clientId)) {
    clientRow = await clientRepo.findById(client, normalizeId(request.clientId));
    if (!clientRow) {
      const err = new Error('Client linked to order form request was not found');
      err.statusCode = 400;
      throw err;
    }
  } else if (leadFull?.enquiryId != null) {
    clientRow = await clientRepo.findByEnquiryId(client, leadFull.enquiryId);
  }
  if (!isPaPortal && !clientRow && emailKey) {
    clientRow = await clientRepo.findByEmailNormalized(client, emailKey);
  }
  if (!isPaPortal && !clientRow) {
    const clientCode = await generateClientCode(client);
    const clientData = buildClientDataFromMeta(metaJson, leadFull);
    clientData.clientType = amlIdentity.clientType;
    clientData.isRelianceLetter = amlIdentity.isRelianceLetter;
    clientData.clientAmlIdentityLocked = true;
    clientRow = await clientRepo.create(client, {
      clientCode,
      enquiryId: leadFull?.enquiryId ?? null,
      primaryContactName: clientData.contactName,
      ...clientData,
    });
    clientCreatedInSubmission = true;
  } else if (!isPaPortal) {
    await clientRepo.applyClientAmlIdentityIfUnlocked(client, clientRow.id, {
      clientType: amlIdentity.clientType,
      isRelianceLetter: amlIdentity.isRelianceLetter,
    });
    clientRow = await clientRepo.findById(client, clientRow.id);
  }

  const templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(client);
  const submissionServices = extractServicesFromSubmission(
    metaJson,
    templateLabelsByKey,
    request.formationType
  );

  if (leadFull?.enquiryId != null) {
    await syncEnquiryServiceMappingsFromOrderForm(
      client,
      leadFull.enquiryId,
      metaJson,
      request.formationType
    );
  }

  const assignmentResolved =
    await assignmentRuleService.resolveAssignmentForOrderFormSubmitInTransaction(client, {
      formationType: request.formationType,
      metaJson,
      submissionServices,
    });

  const orderGroupingMode = resolveOrderGroupingModeFromMeta(metaJson);
  const serviceBuckets = partitionSubmissionServiceBuckets(submissionServices, orderGroupingMode);

  await insertOrderSubmissionServiceSnapshotRows(client, submission.id, submissionServices);

  let rootUpdatedOrder = null;
  let rootOrderCode = null;
  const splitChildOrderIds = [];
  const allCreatedOrderIds = [];

  for (let bi = 0; bi < serviceBuckets.length; bi++) {
    const bucket = serviceBuckets[bi];
    const parentOrderId = bi === 0 ? null : (rootUpdatedOrder?.id ?? null);
    const buildOpts = {
      orderGroupingMode,
      parentOrderId,
      headerSubmissionServices: bucket,
      submissionServicesForInvoice:
        orderGroupingMode === 'split_ongoing_orders' ? bucket : undefined,
    };

    const orderPayload = buildOrderDataFromMeta(
      metaJson,
      leadFull,
      clientRow.id,
      extracted,
      submissionServices,
      amlIdentity,
      assignmentResolved,
      buildOpts
    );
    orderPayload.leadId = pipelineLeadId;
    const createdOrder = await orderRepo.create(client, orderPayload);
    const orderCode = await orderRepo.allocateOrderCode(client);
    const updatedOrderBucket = await orderRepo.updateOrderCode(client, createdOrder.id, orderCode);
    allCreatedOrderIds.push(updatedOrderBucket.id);

    await orderRepo.setDeferAmlUntilFirstOrderFormEdit(client, updatedOrderBucket.id, true);
    await persistPaAmlSnapshotOnOrder(client, updatedOrderBucket.id, metaJson);

    if (bi === 0) {
      rootUpdatedOrder = updatedOrderBucket;
      rootOrderCode = orderCode;

      if (request.formationType === 'branch') {
        await formationBranchDataRepo.create(client, {
          orderId: updatedOrderBucket.id,
          leadId: request.leadId,
          orderFormRequestId: request.id,
          ...extractBranchPersistPayload(metaJson),
        });
      }
      if (request.formationType === 'readymade') {
        await formationReadymadeDataRepo.create(client, {
          orderId: updatedOrderBucket.id,
          leadId: request.leadId,
          orderFormRequestId: request.id,
          ...extractReadymadePersistPayload(metaJson),
        });
      }
      if (request.formationType === 'uk') {
        await formationUkDataRepo.create(client, {
          orderId: updatedOrderBucket.id,
          leadId: request.leadId,
          orderFormRequestId: request.id,
          ...extractUkPersistPayload(metaJson),
        });
      }
      if (request.formationType === 'express') {
        await formationExpressDataRepo.create(client, {
          orderId: updatedOrderBucket.id,
          leadId: request.leadId,
          orderFormRequestId: request.id,
          ...extractExpressPersistPayload(metaJson),
        });
      }
      if (request.formationType === 'business') {
        await formationBusinessDataRepo.create(client, {
          orderId: updatedOrderBucket.id,
          leadId: request.leadId,
          orderFormRequestId: request.id,
          ...extractBusinessPersistPayload(metaJson),
        });
      }
    } else {
      splitChildOrderIds.push(updatedOrderBucket.id);
    }

    await clientActivityService.logClientActivity(
      clientRow.id,
      {
        activityType: 'order_created',
        itemKind: 'system',
        referenceCode: orderCode || 'System',
        title: 'Order created',
        description:
          serviceBuckets.length > 1
            ? `Order ${orderCode} created (submission bucket ${bi + 1}/${serviceBuckets.length})`
            : `Order ${orderCode} created`,
        performedBy: request.createdByUserId ?? null,
        performedByDisplay: request.createdByUserId ? null : 'System',
        activityTag: 'EXTERNAL',
        activityStatus: 'COMPLETED',
        metadata: {
          orderId: updatedOrderBucket.id,
          orderCode,
          leadId: request.leadId,
          submitBucketIndex: bi,
          parentOrderId,
          orderGroupingMode,
        },
      },
      client
    );

    await createOrderFormSubmissionServiceLines(
      client,
      {
        submission,
        orderId: updatedOrderBucket.id,
        submissionServices: bucket,
        leadFull,
        request,
        metaJson,
        extracted,
        clientId: clientRow.id,
      },
      { skipOrderSubmissionRows: true }
    );

    await orderServiceCompletionService.recomputeOrderStatusFromServices(
      client,
      updatedOrderBucket.id,
      {
        performedByUserId: request.createdByUserId ?? null,
        logStatusChange: true,
      }
    );
  }

  const updatedOrder = rootUpdatedOrder;
  const orderCode = rootOrderCode;

  if (clientCreatedInSubmission) {
    await clientActivityService.logClientActivity(
      clientRow.id,
      {
        activityType: 'client_created',
        itemKind: 'system',
        referenceCode: 'System',
        title: 'Client created',
        description: 'Client created from order form submission',
        performedBy: request.createdByUserId ?? null,
        performedByDisplay: request.createdByUserId ? null : 'System',
        activityTag: 'AUTO',
        activityStatus: 'COMPLETED',
        metadata: { leadId: request.leadId, source: 'order_form' },
      },
      client
    );
  }

  // AML unified email (IDV / assessment / VIF / lawyer letter) is not scheduled here — only after first CRM order-form revision API hit.
  // `defer_aml_until_first_order_form_edit` is set on each new order row before `recompute_order_status_from_services` so status stays `not_started` until first revision (see migration 090).

  await orderFormRequestRepo.markSubmitted(client, request.id);

  if (!isPaPortal) {
    const lead = await leadRepo.findById(client, request.leadId);
    if (lead?.enquiryId != null) {
      await enquiryRepo.updateStatus(client, lead.enquiryId, 'Converted');
    }

    await leadRepo.update(client, request.leadId, {
      status: 'Converted',
      convertedToClient: true,
      client_id: clientRow.id,
    });

    await leadActivityService.logLeadActivity(
      request.leadId,
      {
        activityType: 'stage_update',
        title: 'Status: Converted',
        description:
          splitChildOrderIds.length > 0
            ? `Order form submitted; client and ${1 + splitChildOrderIds.length} orders created`
            : 'Order form submitted; client and order created',
        activityTag: 'EXTERNAL',
        newValue: 'Converted',
      },
      client
    );
  } else {
    await leadActivityService.logLeadActivity(
      request.leadId,
      {
        activityType: 'order_created',
        title: 'PA portal order submitted',
        description:
          splitChildOrderIds.length > 0
            ? `${1 + splitChildOrderIds.length} orders created from PA portal`
            : 'Order created from PA portal',
        activityTag: 'EXTERNAL',
      },
      client
    );

    const { managedClient, created: managedClientCreated } = await resolveOrCreateManagedClient(
      client,
      {
        paClientId: request.paClientId,
        requestManagedClientId: request.managedClientId,
        metaJson,
        submissionId: submission.id,
      }
    );

    await linkSubmissionToPaPortalContext(client, submission.id, {
      paClientId: request.paClientId,
      managedClientId: managedClient.id,
    });

    await linkOrdersToPaPortalContext(client, {
      orderIds: allCreatedOrderIds,
      paClientId: request.paClientId,
      managedClientId: managedClient.id,
      performedByPaClientId: request.paClientId,
    });

    if (managedClientCreated) {
      await paActivityLogRepo.create(client, {
        paClientId: request.paClientId,
        managedClientId: managedClient.id,
        action: 'managed_client_created',
        newValue: managedClient.displayName,
        performedByPaClientId: request.paClientId,
      });
      await paNotificationRepo.create(client, {
        paClientId: request.paClientId,
        title: 'New managed client',
        message: `${managedClient.displayName} has been added to your portal.`,
        type: 'managed_client_created',
        referenceType: 'managed_client',
        referenceId: managedClient.id,
      });
    }
  }

  const orderWithFlags = await orderRepo.findById(client, updatedOrder.id);

  return {
    submission,
    updatedOrder,
    clientRow,
    submissionServices,
    extracted,
    leadFull,
    metaJson,
    formVersion,
    request,
    orderCode,
    splitChildOrderIds,
    deferAmlUntilFirstOrderFormEdit: orderWithFlags?.deferAmlUntilFirstOrderFormEdit === true,
  };
}

async function submitOrderForm(token, rawMetaJson, formVersionParam) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const request = await orderFormRequestRepo.findByTokenForUpdate(client, token);
    const state = evaluateTokenState(request);
    if (!state.valid) {
      const err = new Error(
        state.reason === 'expired'
          ? 'Token expired'
          : state.reason === 'already_submitted'
            ? 'Token already submitted'
            : 'Invalid token'
      );
      err.statusCode = 400;
      err.code = state.reason || 'invalid';
      throw err;
    }

    const formVersion = String(formVersionParam || request.formVersion || 'v1').trim() || 'v1';

    if (request.requestType === 'onboarding_form') {
      const onboardingBundle = await executeOnboardingFormSubmissionInTransaction(client, {
        request,
        metaJson: normalizeOrderFormMetaJson(
          rawMetaJson && typeof rawMetaJson === 'object' ? { ...rawMetaJson } : rawMetaJson
        ),
        formVersion,
      });
      await client.query('COMMIT');
      schedulePaOnboardingFormReviewTaskAfterSubmit({
        paClientId: onboardingBundle.paClientId,
        leadId: request.leadId,
        performedByUserId: request.createdByUserId ?? null,
      });
      return {
        submitted: true,
        requestType: 'onboarding_form',
        submissionId: onboardingBundle.submission.id,
        orderFormRequestId: request.id,
        leadId: request.leadId,
        paClientId: onboardingBundle.paClientId,
      };
    }

    const metaJson = normalizeOrderFormMetaJson(
      rawMetaJson && typeof rawMetaJson === 'object' ? { ...rawMetaJson } : rawMetaJson
    );

    const effectiveFormationType = resolveEffectiveFormationTypeForTokenSubmit(request, metaJson);
    const requestForExecution = { ...request, formationType: effectiveFormationType };
    if (metaJson && typeof metaJson === 'object') {
      metaJson.formation_type = effectiveFormationType;
    }

    const bundle = await executeOrderFormSubmissionInTransaction(client, {
      request: requestForExecution,
      metaJson,
      formVersion,
    });

    await client.query('COMMIT');
    triggerOrderSubmitTaskAutomation(
      bundle.updatedOrder?.id,
      bundle.request?.createdByUserId ?? null,
      'Order-submit'
    );

    // Order-form submit always sets defer_aml_until_first_order_form_edit; AML + unified onboarding run on first revision only (see updateOrderFormRevisionForLead).
    if (
      bundle.clientRow?.id &&
      isAmlAutomaticSyncEnabled() &&
      !bundle.deferAmlUntilFirstOrderFormEdit
    ) {
      const hasOngoingOrderServices = bundle.submissionServices.some((svc) =>
        ['ongoing', 'recurring'].includes(String(svc.serviceType || '').toLowerCase())
      );
      const hasOneOffOrderServices = bundle.submissionServices.some(
        (svc) => String(svc.serviceType || '').toLowerCase() === 'one_off'
      );
      scheduleEnsureAmlProfile(
        bundle.clientRow.id,
        {
          metaJson: bundle.metaJson,
          ...(bundle.extracted ? { extracted: bundle.extracted } : {}),
          leadId: bundle.request.leadId,
          contactEmail: bundle.leadFull?.email || getPathValue(bundle.metaJson, ['email']),
          source: 'order_form_submit',
          hasOngoingOrderServices,
          hasOneOffOrderServices,
        },
        logger
      );
    }

    return {
      submitted: true,
      submissionId: bundle.submission.id,
      orderFormRequestId: bundle.request.id,
      leadId: bundle.request.leadId,
      clientId: bundle.clientRow?.id ?? null,
      orderId: bundle.updatedOrder?.id ?? null,
      orderCode: bundle.updatedOrder?.orderCode ?? null,
      splitOrderIds: bundle.splitChildOrderIds ?? [],
      servicesCreated: bundle.submissionServices.length,
      formationType: bundle.request.formationType,
      formVersion: bundle.formVersion,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err && err.code === '23505') {
      const dup = new Error('Token already submitted');
      dup.statusCode = 400;
      dup.code = 'already_submitted';
      throw dup;
    }
    throw err;
  } finally {
    client.release();
  }
}

async function markUnlinkedFailed(unlinkedId, message, extra = {}) {
  const client = await pool.connect();
  const msg = String(message || 'Unknown error').slice(0, 5000);
  try {
    // One UPDATE per attempt — no explicit BEGIN. If the first UPDATE fails (e.g. FK 23503),
    // the connection is not left in an aborted transaction; retry can run safely.
    try {
      await orderFormUnlinkedRepo.updateStatus(client, unlinkedId, 'failed', {
        errorMessage: msg,
        ...(extra.leadId != null ? { leadId: extra.leadId } : {}),
      });
    } catch (e) {
      // Some environments still have legacy/partial FK state on order_form_unlinked.lead_id.
      if (e?.code !== '23503' || extra.leadId == null) throw e;
      await orderFormUnlinkedRepo.updateStatus(client, unlinkedId, 'failed', {
        errorMessage: msg,
      });
      logUnlinked('warn', 'markUnlinkedFailed fallback without leadId after FK failure', {
        fallbackId: normalizeId(unlinkedId),
        leadId: normalizeId(extra.leadId),
      });
    }
  } finally {
    client.release();
  }
}

function getUnlinkedStaleProcessingMs() {
  return Math.max(
    30_000,
    parseInt(process.env.ORDER_FORM_UNLINKED_STALE_PROCESSING_MS || '120000', 10)
  );
}

function isStaleUnlinkedProcessingRow(row) {
  if (!row || row.status !== 'processing' || row.orderFormRequestId) return false;
  const startedMs = row.processingStartedAt
    ? new Date(row.processingStartedAt).getTime()
    : row.updatedAt
      ? new Date(row.updatedAt).getTime()
      : 0;
  if (!startedMs || Number.isNaN(startedMs)) return true;
  return Date.now() - startedMs >= getUnlinkedStaleProcessingMs();
}

function isStandaloneOngoingOrderFormMeta(metaJson) {
  const standaloneSvc = String(metaJson?.service_type || '')
    .trim()
    .toLowerCase();
  return Boolean(standaloneSvc && isKnownOngoingServiceFormKey(standaloneSvc));
}

/** Same connection/transaction as downstream inserts — catches broken FK targets after partial UUID migration. */
async function assertLeadExistsForOrderFormPipeline(client, leadId, context = {}) {
  const lid = normalizeId(leadId);
  if (!isValidId(lid)) {
    const err = new Error('Invalid lead id for order form pipeline');
    err.statusCode = 500;
    throw err;
  }
  const res = await client.query(`SELECT id FROM leads WHERE id = $1::uuid LIMIT 1`, [lid]);
  if (res.rows.length > 0) return lid;

  const err = new Error(
    `Lead ${lid} was not found in leads table before ${context.step || 'order form submit'}. ` +
      'Apply migration 150_order_form_request_flow_uuid_fk_alignment.sql (and ensure leads.id is UUID).'
  );
  err.statusCode = 500;
  err.code = 'lead_missing_for_order_form';
  logUnlinked('error', 'lead missing before order form pipeline step', {
    fallbackId: context.unlinkedId ?? null,
    leadId: lid,
    step: context.step ?? null,
  });
  throw err;
}

/**
 * Re-queue stale `order_form_unlinked` rows left in `processing` (e.g. worker crash mid-job).
 * Safe to call on API/worker boot.
 */
async function recoverStaleUnlinkedOrderForms(log = logger) {
  const staleSeconds = Math.ceil(getUnlinkedStaleProcessingMs() / 1000);
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id FROM order_form_unlinked
       WHERE status = 'processing'
         AND order_form_request_id IS NULL
         AND (
           processing_started_at IS NULL
           OR processing_started_at < NOW() - ($1::int * INTERVAL '1 second')
         )
       ORDER BY created_at ASC
       LIMIT 100`,
      [staleSeconds]
    );
    if (!res.rows.length) return { recovered: 0 };
    const { scheduleProcessUnlinkedOrderForm } = require('../../queues/order-form-unlinked.queue');
    for (const row of res.rows) {
      const uid = normalizeId(row.id);
      if (!isValidId(uid)) continue;
      logUnlinked('warn', 'recovering stale unlinked row', { fallbackId: uid });
      await scheduleProcessUnlinkedOrderForm(uid, log);
    }
    return { recovered: res.rows.length };
  } finally {
    client.release();
  }
}

/**
 * Parse token-less Gravity payload (email + meta) for PA onboarding matching.
 */
function parseUnlinkedSubmitContext(rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const hasWrappedMeta =
    body.meta_json !== undefined && body.meta_json !== null && typeof body.meta_json === 'object';
  const metaJson = normalizeOrderFormMetaJson(
    hasWrappedMeta
      ? { ...body.meta_json }
      : Object.fromEntries(
          Object.entries(body).filter(([k]) => !['form_version', 'formation_type', 'token'].includes(k))
        )
  );
  const emailRaw = getPathValue(metaJson, [
    'email',
    'practice_details.email',
    'client_details.email',
    'customer_details.email',
    'company_details.email',
  ]);
  let email = String(emailRaw || '').trim();
  if (!email && metaJson.client_details && typeof metaJson.client_details === 'object') {
    email = String(metaJson.client_details.email || '').trim();
  }
  let emailNormalized = email ? normalizeEmailForOrderFormUnlinkedDedupe(email) : '';
  if (!emailNormalized && email) {
    emailNormalized = normalizeEmailForClientDedupe(email);
  }
  if (emailNormalized) {
    emailNormalized = String(emailNormalized).trim().toLowerCase().slice(0, 255);
  }
  const formVersion = String(body.form_version || 'v1').trim() || 'v1';
  return { body, metaJson, email, emailNormalized, formVersion };
}

async function resolvePendingPaOnboardingRequest(client, { emailNormalized, metaJson }) {
  const dedupeKeys = new Set();
  if (emailNormalized) dedupeKeys.add(emailNormalized);
  const submitEmail =
    getPathValue(metaJson, [
      'email',
      'practice_details.email',
      'client_details.email',
      'customer_details.email',
    ]) || '';
  const fromMeta = submitEmail ? normalizeEmailForOrderFormUnlinkedDedupe(submitEmail) : '';
  if (fromMeta) dedupeKeys.add(fromMeta);

  for (const key of dedupeKeys) {
    const byDedupe = await orderFormRequestRepo.findPendingOnboardingByDedupeEmail(client, key);
    if (byDedupe) return byDedupe;
    const leadId = await leadRepo.findLeadIdByDedupeEmail(client, key);
    if (leadId) {
      const byLead = await orderFormRequestRepo.findPendingOnboardingByLeadId(client, leadId);
      if (byLead) return byLead;
    }
  }
  return null;
}

/**
 * PA New Client Application often posts without `token` even when the URL had one.
 * Match pending onboarding_form request by email / lead and complete synchronously.
 */
async function trySubmitPaOnboardingWithoutToken(rawBody) {
  const { metaJson, emailNormalized, formVersion } = parseUnlinkedSubmitContext(rawBody);
  if (!emailNormalized) return null;

  const client = await pool.connect();
  try {
    const pending = await resolvePendingPaOnboardingRequest(client, { emailNormalized, metaJson });
    if (!pending?.token) return null;

    await client.query('BEGIN');
    const request = await orderFormRequestRepo.findByTokenForUpdate(client, pending.token);
    const state = evaluateTokenState(request);
    if (!state.valid || request?.requestType !== 'onboarding_form') {
      await client.query('ROLLBACK');
      return null;
    }

    const onboardingBundle = await executeOnboardingFormSubmissionInTransaction(client, {
      request,
      metaJson,
      formVersion,
    });
    await client.query('COMMIT');
    schedulePaOnboardingFormReviewTaskAfterSubmit({
      paClientId: onboardingBundle.paClientId,
      leadId: request.leadId,
      performedByUserId: request.createdByUserId ?? null,
    });
    return {
      submitted: true,
      requestType: 'onboarding_form',
      submissionId: onboardingBundle.submission.id,
      orderFormRequestId: request.id,
      leadId: request.leadId,
      paClientId: onboardingBundle.paClientId,
      matchedWithoutToken: true,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Persist token-less submission and return row (for queue / inline processing).
 */
async function stageUnlinkedOrderFormSubmission(rawBody) {
  const { body, metaJson, email, emailNormalized, formVersion } = parseUnlinkedSubmitContext(rawBody);
  if (!email) {
    const err = new Error('email is required on order form payload');
    err.statusCode = 400;
    throw err;
  }
  if (!emailNormalized || !String(emailNormalized).trim()) {
    const err = new Error('email could not be normalised for storage');
    err.statusCode = 400;
    throw err;
  }
  const formationType = resolveFormationTypeFromUnlinkedBody(body);
  if (!formationType) {
    const err = new Error(
      'formation_type is required (top-level or meta_json.formation_type), or service_type must be a known ongoing or additional one-off (_aos) product key'
    );
    err.statusCode = 400;
    throw err;
  }
  if (!isAllowedOrderFormFormationType(formationType)) {
    const err = new Error(
      `formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }

  const hasWrappedMeta =
    body.meta_json !== undefined && body.meta_json !== null && typeof body.meta_json === 'object';
  const rawPayload =
    hasWrappedMeta || Object.keys(body).length > 0 ? { ...body } : { meta_json: metaJson };

  const client = await pool.connect();
  try {
    return await orderFormUnlinkedRepo.create(client, {
      rawPayload,
      metaJson,
      email: email.slice(0, 255),
      emailNormalized,
      formationType,
      formVersion,
    });
  } finally {
    client.release();
  }
}

/**
 * Worker / inline: always create a new lead (Phase 1 & 2), then same order pipeline as token submit.
 * Phase 2: if a lead already existed for the same dedupe email, we still create a new lead; the order step
 * reuses an existing client when `findByEnquiryId` / `findByEmailNormalized` matches (existing behaviour).
 * Supports resuming order creation only after partial failure (lead persisted, order tx failed).
 */
async function processUnlinkedOrderFormJob(unlinkedId) {
  const id = normalizeId(unlinkedId);
  if (!isValidId(id)) {
    const err = new Error('Invalid unlinked id');
    err.statusCode = 400;
    throw err;
  }

  let row;
  let resumeOrderOnly = false;
  const claimClient = await pool.connect();
  try {
    await claimClient.query('BEGIN');
    row = await orderFormUnlinkedRepo.findByIdForUpdate(claimClient, id);
    if (!row) {
      await claimClient.query('ROLLBACK');
      logUnlinked('info', 'claim skipped — not found', { fallbackId: id });
      return { skipped: true, reason: 'not_found' };
    }

    const staleProcessing = isStaleUnlinkedProcessingRow(row);
    const canResumeAfterFailure = row.status === 'failed' && row.leadId && !row.orderFormRequestId;
    const canRetryFullAfterFailure =
      row.status === 'failed' && !row.leadId && !row.orderFormRequestId;
    const canResumeStaleProcessing =
      row.status === 'processing' && row.leadId && !row.orderFormRequestId && staleProcessing;
    const canReclaimStaleProcessingWithoutLead =
      row.status === 'processing' && !row.leadId && !row.orderFormRequestId && staleProcessing;

    if (row.status === 'pending') {
      await orderFormUnlinkedRepo.updateStatus(claimClient, id, 'processing');
      resumeOrderOnly = false;
    } else if (canResumeAfterFailure) {
      await orderFormUnlinkedRepo.updateStatus(claimClient, id, 'processing', {
        clearErrorMessage: true,
      });
      resumeOrderOnly = true;
    } else if (canRetryFullAfterFailure) {
      await orderFormUnlinkedRepo.updateStatus(claimClient, id, 'processing', {
        clearErrorMessage: true,
      });
      resumeOrderOnly = false;
    } else if (canReclaimStaleProcessingWithoutLead) {
      await orderFormUnlinkedRepo.updateStatus(claimClient, id, 'processing', {
        clearErrorMessage: true,
      });
      resumeOrderOnly = false;
      logUnlinked('warn', 'reclaiming stale processing row (no lead yet)', { fallbackId: id });
    } else if (canResumeStaleProcessing) {
      await orderFormUnlinkedRepo.updateStatus(claimClient, id, 'processing', {
        clearErrorMessage: true,
      });
      resumeOrderOnly = true;
      logUnlinked('warn', 'resuming stale processing row (lead exists, order missing)', {
        fallbackId: id,
        leadId: row.leadId,
      });
    } else if (row.status === 'processing' && !row.orderFormRequestId) {
      await claimClient.query('ROLLBACK');
      logUnlinked('info', 'claim skipped — already processing', {
        fallbackId: id,
        status: row.status,
        leadId: row.leadId,
        orderFormRequestId: row.orderFormRequestId,
        staleProcessing,
      });
      return { skipped: true, reason: 'already_processing', status: row.status };
    } else {
      await claimClient.query('ROLLBACK');
      logUnlinked('info', 'claim skipped — state not claimable', {
        fallbackId: id,
        status: row.status,
        leadId: row.leadId,
        orderFormRequestId: row.orderFormRequestId,
      });
      return { skipped: true, reason: 'not_claimable', status: row.status };
    }
    await claimClient.query('COMMIT');
  } catch (e) {
    await claimClient.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    claimClient.release();
  }

  const emailDedupeKey =
    row.emailNormalized && String(row.emailNormalized).trim()
      ? String(row.emailNormalized).trim().toLowerCase()
      : normalizeEmailForOrderFormUnlinkedDedupe(row.email);

  const metaJson = row.metaJson && typeof row.metaJson === 'object' ? row.metaJson : {};

  let leadId;
  let leadCreated = false;
  let priorLeadExisted = false;
  let priorLeadId = null;

  logUnlinked('info', 'processing started', {
    fallbackId: id,
    email: row.email,
    emailDedupeKey,
    resumeOrderOnly,
  });

  try {
    if (!resumeOrderOnly) {
      const noteClient = await pool.connect();
      try {
        priorLeadId = await leadRepo.findLeadIdByDedupeEmail(noteClient, emailDedupeKey);
        priorLeadExisted = priorLeadId != null;
      } finally {
        noteClient.release();
      }

      const paOnboardingResult = await trySubmitPaOnboardingWithoutToken(row.rawPayload || {});
      if (paOnboardingResult?.submitted) {
        const completeClient = await pool.connect();
        try {
          await orderFormUnlinkedRepo.updateStatus(completeClient, id, 'completed', {
            leadId: paOnboardingResult.leadId,
            orderFormRequestId: paOnboardingResult.orderFormRequestId,
          });
        } finally {
          completeClient.release();
        }
        logUnlinked('info', 'completed as PA onboarding (matched pending request)', {
          fallbackId: id,
          email: row.email,
          leadId: paOnboardingResult.leadId,
          orderFormRequestId: paOnboardingResult.orderFormRequestId,
        });
        return {
          skipped: false,
          paOnboarding: true,
          leadId: paOnboardingResult.leadId,
          submissionId: paOnboardingResult.submissionId,
        };
      }

      const unlinkedAmlIdentity = deriveClientAmlIdentityFromLeadAndMeta(null, metaJson);
      assertExpressFormationOrderAllowed(metaJson, unlinkedAmlIdentity);

      let leadPayload;
      try {
        leadPayload = await buildLeadManualPayloadFromUnlinkedMeta(metaJson, {
          existingLeadIdForSameEmail: priorLeadId,
          formationType: row.formationType,
        });
      } catch (e) {
        await markUnlinkedFailed(id, e.message || e);
        e._unlinkedFailureRecorded = true;
        throw e;
      }

      let createdLead;
      try {
        const leadService = require('../leads/lead.service');
        createdLead = await leadService.createManual(leadPayload);
      } catch (e) {
        await markUnlinkedFailed(id, e.message || e);
        e._unlinkedFailureRecorded = true;
        throw e;
      }

      leadId = createdLead?.id;
      if (!leadId) {
        await markUnlinkedFailed(id, 'Lead create returned no id');
        const err = new Error('Lead create failed');
        err.statusCode = 500;
        err._unlinkedFailureRecorded = true;
        throw err;
      }
      leadCreated = true;

      const persistClient = await pool.connect();
      try {
        await persistClient.query('BEGIN');
        try {
          await orderFormUnlinkedRepo.updateStatus(persistClient, id, 'processing', { leadId });
        } catch (e) {
          if (e?.code !== '23503') throw e;
          // First UPDATE aborted the transaction — must ROLLBACK before any further command on this client.
          await persistClient.query('ROLLBACK').catch(() => {});
          await persistClient.query('BEGIN');
          await orderFormUnlinkedRepo.updateStatus(persistClient, id, 'processing');
          logUnlinked('warn', 'processing status saved without leadId after FK failure', {
            fallbackId: id,
            leadId,
          });
        }
        await persistClient.query('COMMIT');
      } catch (e) {
        await persistClient.query('ROLLBACK').catch(() => {});
        await markUnlinkedFailed(id, e.message || e, { leadId });
        e._unlinkedFailureRecorded = true;
        throw e;
      } finally {
        persistClient.release();
      }

      logUnlinked('info', 'lead created and persisted on unlinked row', {
        fallbackId: id,
        email: row.email,
        leadId,
        leadCreated: true,
        orderCreated: false,
        phase2PriorLeadExisted: priorLeadExisted,
        priorLeadId: priorLeadExisted ? priorLeadId : undefined,
      });
    } else {
      leadId = row.leadId;
      logUnlinked('info', 'resuming — order creation only', {
        fallbackId: id,
        email: row.email,
        leadId,
        leadCreated: false,
        orderCreated: false,
      });
    }

    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      const current = await orderFormUnlinkedRepo.findByIdForUpdate(tx, id);
      if (!current || current.status !== 'processing') {
        await tx.query('ROLLBACK');
        logUnlinked('warn', 'order tx aborted — row state changed', {
          fallbackId: id,
          leadCreated,
          orderCreated: false,
          currentStatus: current?.status ?? null,
        });
        return { skipped: true, reason: 'concurrent_or_state_change' };
      }
      if (!leadId) {
        await tx.query('ROLLBACK');
        const err = new Error('Lead was not created before order submission');
        err.statusCode = 500;
        throw err;
      }

      await assertLeadExistsForOrderFormPipeline(tx, leadId, {
        step: 'create order_form_requests',
        unlinkedId: id,
      });

      const token = generateToken();
      const request = await orderFormRequestRepo.createAlreadySubmitted(tx, {
        leadId,
        email: row.email,
        formationType: row.formationType,
        token,
        formVersion: row.formVersion,
        createdByUserId: null,
      });

      const bundle = await executeOrderFormSubmissionInTransaction(tx, {
        request,
        metaJson,
        formVersion: row.formVersion,
      });

      await orderFormUnlinkedRepo.updateStatus(tx, id, 'completed', {
        leadId,
        orderFormRequestId: request.id,
      });
      await tx.query('COMMIT');

      triggerOrderSubmitTaskAutomation(bundle.updatedOrder?.id, null, 'Unlinked order-submit');

      logUnlinked('info', 'completed', {
        fallbackId: id,
        email: row.email,
        leadId,
        leadCreated: leadCreated || resumeOrderOnly,
        orderCreated: true,
        orderFormRequestId: request.id,
        orderId: bundle.updatedOrder?.id ?? null,
        phase2PriorLeadExisted: priorLeadExisted,
        clientReused:
          bundle.clientRow?.enquiryId != null &&
          bundle.leadFull?.enquiryId != null &&
          !sameId(bundle.clientRow.enquiryId, bundle.leadFull.enquiryId),
      });

      // Same as token submit: defer flag prevents AML scheduling here; first CRM revision triggers ensure + unified email.
      if (
        bundle.clientRow?.id &&
        isAmlAutomaticSyncEnabled() &&
        !bundle.deferAmlUntilFirstOrderFormEdit
      ) {
        const hasOngoingOrderServices = bundle.submissionServices.some((svc) =>
          ['ongoing', 'recurring'].includes(String(svc.serviceType || '').toLowerCase())
        );
        const hasOneOffOrderServices = bundle.submissionServices.some(
          (svc) => String(svc.serviceType || '').toLowerCase() === 'one_off'
        );
        scheduleEnsureAmlProfile(
          bundle.clientRow.id,
          {
            metaJson: bundle.metaJson,
            ...(bundle.extracted ? { extracted: bundle.extracted } : {}),
            leadId: bundle.request.leadId,
            contactEmail: bundle.leadFull?.email || getPathValue(bundle.metaJson, ['email']),
            source: 'order_form_submit',
            hasOngoingOrderServices,
            hasOneOffOrderServices,
          },
          logger
        );
      }

      return {
        completed: true,
        unlinkedId: id,
        leadId: bundle.request.leadId,
        submissionId: bundle.submission.id,
        orderFormRequestId: bundle.request.id,
        clientId: bundle.clientRow?.id ?? null,
        orderId: bundle.updatedOrder?.id ?? null,
        orderCode: bundle.updatedOrder?.orderCode ?? null,
        servicesCreated: bundle.submissionServices.length,
        phase2PriorLeadExisted: priorLeadExisted,
      };
    } catch (err) {
      await tx.query('ROLLBACK').catch(() => {});
      await markUnlinkedFailed(id, err.message || err, { leadId });
      err._unlinkedFailureRecorded = true;
      logUnlinked('error', 'order transaction failed', {
        fallbackId: id,
        email: row.email,
        leadId,
        leadCreated: leadCreated || resumeOrderOnly,
        orderCreated: false,
        message: err.message || String(err),
      });
      if (err && err.code === '23505') {
        const dup = new Error('Duplicate order form submission for this request');
        dup.statusCode = 400;
        dup.code = 'already_submitted';
        throw dup;
      }
      throw err;
    } finally {
      tx.release();
    }
  } catch (err) {
    if (!err._unlinkedFailureRecorded) {
      try {
        await markUnlinkedFailed(id, err.message || err, leadId != null ? { leadId } : {});
      } catch (markErr) {
        logUnlinked('error', 'failed to mark unlinked row as failed', {
          fallbackId: id,
          message: markErr?.message || markErr,
        });
      }
    }
    logUnlinked('error', 'unlinked pipeline failed', {
      fallbackId: id,
      email: row?.email,
      leadId: leadId ?? null,
      message: err?.message || String(err),
    });
    throw err;
  }
}

/** Same shape as persisted `services_snapshot` on order_form_revision_history (active lines + soft-hidden keys). */
function buildRevisionServicesSnapshot(submissionServices, existingLines) {
  const wantedKeys = new Set(submissionServices.map((s) => s.serviceKey));
  const snapMap = new Map();
  for (const s of submissionServices) {
    snapMap.set(s.serviceKey, {
      serviceKey: s.serviceKey,
      serviceName: s.serviceName,
      serviceType: s.serviceType,
      isActive: true,
    });
  }
  for (const line of existingLines) {
    if (!wantedKeys.has(line.serviceKey)) {
      if (!snapMap.has(line.serviceKey)) {
        snapMap.set(line.serviceKey, {
          serviceKey: line.serviceKey,
          serviceName: line.serviceName,
          serviceType: line.serviceType,
          isActive: false,
        });
      }
    }
  }
  return [...snapMap.values()];
}

async function executeOrderFormRevisionInTransaction(
  client,
  { orderRow, request, metaJson, formVersion, userId, leadId }
) {
  const revisionLeadId = requireId(leadId ?? request.leadId ?? orderRow.leadId, 'lead_id');
  const nextRevisionNum = await orderFormRevisionHistoryRepo.getNextRevisionNumber(
    client,
    orderRow.id
  );

  /** Version 0 = baseline immediately before this edit (so first CRM revision still creates user-visible V1 with a prior snapshot). */
  if (nextRevisionNum === 1) {
    const prevSubmission = await orderFormSubmissionRepo.findLatestByLead(
      client,
      request.leadId,
      request.formationType
    );
    const baselineMeta =
      prevSubmission?.metaJson &&
      typeof prevSubmission.metaJson === 'object' &&
      !Array.isArray(prevSubmission.metaJson)
        ? JSON.parse(JSON.stringify(prevSubmission.metaJson))
        : {};
    const templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(client);
    const baselineSubmissionServices = extractServicesFromSubmission(
      baselineMeta,
      templateLabelsByKey,
      request.formationType
    );
    const existingLinesBaseline = await orderServiceRepo.listByOrderId(client, orderRow.id);
    const servicesSnapshotV0 = buildRevisionServicesSnapshot(
      baselineSubmissionServices,
      existingLinesBaseline
    );
    await orderFormRevisionHistoryRepo.create(client, {
      leadId: revisionLeadId,
      orderId: orderRow.id,
      orderFormRequestId: request.id,
      orderFormSubmissionId: prevSubmission?.id ?? null,
      revisionNumber: 0,
      isFirstRevision: false,
      updatedByUserId: null,
      metaJsonSnapshot: baselineMeta,
      servicesSnapshot: servicesSnapshotV0,
      orderFormSummaryLocked: orderRow.orderFormSummaryLocked === true,
      totalInvoice: orderRow.totalInvoice,
    });
  }

  const leadFull = await leadRepo.findByIdWithEnquiryAndClient(client, revisionLeadId);
  const submission = await orderFormSubmissionRepo.create(client, {
    leadId: revisionLeadId,
    orderFormRequestId: request.id,
    formationType: request.formationType,
    formVersion,
    metaJson,
  });

  let clientRow = null;
  if (leadFull?.enquiryId != null) {
    clientRow = await clientRepo.findByEnquiryId(client, leadFull.enquiryId);
  }
  if (!clientRow && orderRow.clientId) {
    clientRow = await clientRepo.findById(client, orderRow.clientId);
  }
  if (!clientRow) {
    const err = new Error('Client not found for this order');
    err.statusCode = 404;
    throw err;
  }

  const amlIdentity = deriveClientAmlIdentityFromLeadAndMeta(leadFull, metaJson);
  let extracted = null;
  if (request.formationType === 'company') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    }
    await formationCompanyDataRepo.create(client, {
      leadId: revisionLeadId,
      orderFormRequestId: request.id,
      ...extracted,
    });
  } else if (request.formationType === 'branch') {
    extracted = extractBranchForOrderHeader(metaJson, amlIdentity);
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    }
    const persist = extractBranchPersistPayload(metaJson);
    const existingBd = await formationBranchDataRepo.findByOrderId(client, orderRow.id);
    if (existingBd) {
      await formationBranchDataRepo.updateByOrderId(client, orderRow.id, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persist,
      });
    } else {
      await formationBranchDataRepo.create(client, {
        orderId: orderRow.id,
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persist,
      });
    }
  } else if (request.formationType === 'readymade') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pRm = extractReadymadePersistPayload(metaJson);
    const nmRm = pRm.proposedNewName || pRm.existingCompanyName || extracted.companyName;
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    } else {
      extracted = { ...extracted, companyName: nmRm };
    }
    const persistRm = extractReadymadePersistPayload(metaJson);
    const existingRm = await formationReadymadeDataRepo.findByOrderId(client, orderRow.id);
    if (existingRm) {
      await formationReadymadeDataRepo.updateByOrderId(client, orderRow.id, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistRm,
      });
    } else {
      await formationReadymadeDataRepo.create(client, {
        orderId: orderRow.id,
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistRm,
      });
    }
  } else if (request.formationType === 'uk') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pUkRev = extractUkPersistPayload(metaJson);
    const nmUkRev =
      pUkRev.firstChoiceCompanyName || pUkRev.secondChoiceCompanyName || extracted.companyName;
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    } else {
      extracted = { ...extracted, companyName: nmUkRev };
    }
    const persistUk = extractUkPersistPayload(metaJson);
    const existingUk = await formationUkDataRepo.findByOrderId(client, orderRow.id);
    if (existingUk) {
      await formationUkDataRepo.updateByOrderId(client, orderRow.id, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistUk,
      });
    } else {
      await formationUkDataRepo.create(client, {
        orderId: orderRow.id,
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistUk,
      });
    }
  } else if (request.formationType === 'express') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pExRev = extractExpressPersistPayload(metaJson);
    const nmExRev =
      pExRev.firstChoiceCompanyName || pExRev.secondChoiceCompanyName || extracted.companyName;
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    } else {
      extracted = { ...extracted, companyName: nmExRev };
    }
    const persistEx = extractExpressPersistPayload(metaJson);
    const existingEx = await formationExpressDataRepo.findByOrderId(client, orderRow.id);
    if (existingEx) {
      await formationExpressDataRepo.updateByOrderId(client, orderRow.id, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistEx,
      });
    } else {
      await formationExpressDataRepo.create(client, {
        orderId: orderRow.id,
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...persistEx,
      });
    }
  } else if (request.formationType === 'business') {
    extracted = extractCompanyData(metaJson, amlIdentity);
    const pBiz = extractBusinessPersistPayload(metaJson);
    const nmBiz =
      pBiz.businessTradingNameType ||
      pBiz.limitedCompanyBusinessName ||
      pBiz.businessNameRequired ||
      pBiz.soleTrader ||
      pBiz.partnership ||
      extracted.companyName;
    if (clientRow.registeredCompanyNameLocked === true) {
      const keep =
        clientRow.companyName != null && String(clientRow.companyName).trim() !== ''
          ? clientRow.companyName
          : null;
      extracted = { ...extracted, companyName: keep };
    } else {
      extracted = { ...extracted, companyName: nmBiz };
    }
    const existingBiz = await formationBusinessDataRepo.findByOrderId(client, orderRow.id);
    if (existingBiz) {
      await formationBusinessDataRepo.updateByOrderId(client, orderRow.id, {
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...pBiz,
      });
    } else {
      await formationBusinessDataRepo.create(client, {
        orderId: orderRow.id,
        leadId: request.leadId,
        orderFormRequestId: request.id,
        ...pBiz,
      });
    }
  }

  await clientRepo.applyClientAmlIdentityIfUnlocked(client, clientRow.id, {
    clientType: amlIdentity.clientType,
    isRelianceLetter: amlIdentity.isRelianceLetter,
  });

  const clientData = buildClientDataFromMeta(metaJson, leadFull);
  const { email: _ignoreEmail, clientType: _dropClientType, ...clientPatch } = clientData;
  if (clientRow.registeredCompanyNameLocked === true) {
    delete clientPatch.companyName;
  }
  await clientRepo.update(client, clientRow.id, {
    ...clientPatch,
    clientType: amlIdentity.clientType,
    isRelianceLetter: amlIdentity.isRelianceLetter,
  });

  const templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(client);
  const submissionServices = extractServicesFromSubmission(
    metaJson,
    templateLabelsByKey,
    request.formationType
  );
  const assignmentResolved =
    await assignmentRuleService.resolveAssignmentForOrderFormSubmitInTransaction(client, {
      formationType: request.formationType,
      metaJson,
      submissionServices,
    });

  const orderData = buildOrderDataFromMeta(
    metaJson,
    leadFull,
    clientRow.id,
    extracted,
    submissionServices,
    amlIdentity
  );
  await orderRepo.patchHeaderFromOrderForm(client, orderRow.id, {
    orderType: orderData.orderType,
    companyType: orderData.companyType,
    engagementType: orderData.engagementType,
    ppsnAvailable: orderData.ppsnAvailable,
    eeaDirector: orderData.eeaDirector,
    bondRequired: orderData.bondRequired,
    corporateShareholder: orderData.corporateShareholder,
    companyObject: orderData.companyObject,
    serviceType: orderData.serviceType,
    totalInvoice: orderData.totalInvoice,
  });

  const existingLines = await orderServiceRepo.listByOrderId(client, orderRow.id);
  const sortedExisting = [...existingLines].sort((a, b) =>
    String(b.id).localeCompare(String(a.id))
  );
  const byServiceKey = new Map();
  for (const line of sortedExisting) {
    if (!byServiceKey.has(line.serviceKey)) {
      byServiceKey.set(line.serviceKey, line);
    }
  }

  const wantedKeys = new Set(submissionServices.map((s) => s.serviceKey));
  /** One `order_services.id` per applicable `service_key` after this revision (for de-dupe + is_active). */
  const canonicalOrderServiceIdByKey = new Map();

  for (const svc of submissionServices) {
    await orderSubmissionServiceRepo.create(client, {
      submissionId: submission.id,
      serviceKey: svc.serviceKey,
      serviceName: svc.serviceName,
      extractedPayload: svc.extractedPayload,
    });

    const ex = byServiceKey.get(svc.serviceKey);
    const serviceCost = resolveOrderServiceLineCost(svc, submissionServices);

    const { assignedToUserId: serviceAssignedToUserId, teamId: serviceTeamId } =
      await resolveOrderServiceLineAssignment(client, {
        metaJson,
        submissionServices,
        serviceKey: svc.serviceKey,
        existingLine: ex,
        leadFull,
      });

    if (ex) {
      if (ex.status === 'completed') {
        const err = new Error(
          `Cannot change service "${svc.serviceKey}" because it is already completed`
        );
        err.statusCode = 409;
        throw err;
      }
      await orderServiceRepo.updateLineItemForRevision(client, ex.id, {
        serviceName: svc.serviceName,
        serviceType: svc.serviceType,
        serviceCost,
        rawSourceJson: svc.extractedPayload,
        isActive: true,
        teamId: serviceTeamId,
        assignedToUserId: serviceAssignedToUserId,
      });
      canonicalOrderServiceIdByKey.set(svc.serviceKey, ex.id);
      const ongoingRevPatch = buildOngoingStandaloneOrderServiceCompanyPatch(svc.extractedPayload);
      if (ongoingRevPatch) {
        await orderServiceRepo.updateCompanyIncorporationByOrderScope(
          client,
          normalizeId(orderRow.id),
          ex.id,
          ongoingRevPatch
        );
      }
      if (isOngoingOrRecurringServiceLine(svc) && clientRow?.id) {
        const recurringFields = buildRecurringUpsertFromOrderServiceLine(svc);
        await recurringServiceRepo.upsertPendingFromOrderService(client, {
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          orderServiceId: ex.id,
          ...recurringFields,
        });
        await ongoingServiceFormSnapshotRepo.upsertFromOrderService(client, {
          orderServiceId: ex.id,
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          serviceKey: svc.serviceKey,
          metaJson: buildOngoingSnapshotMetaJson(metaJson, svc),
        });
      }
      if (
        String(svc?.serviceType || '')
          .trim()
          .toLowerCase() === 'one_off' &&
        isAdditionalOneOffAosServiceKey(svc.serviceKey) &&
        clientRow?.id
      ) {
        const snapshotMeta = buildAdditionalOneOffSnapshotMetaJson(metaJson, svc);
        await additionalOneOffSnapshotRepo.upsertFromOrderService(client, {
          orderServiceId: ex.id,
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          serviceKey: svc.serviceKey,
          serviceTypeInput: snapshotMeta?.service_type || svc.serviceKey,
          metaJson: snapshotMeta,
        });
        const deferAosPortfolio = shouldDeferAosPortfolioOnIntake(svc.serviceKey, {
          submissionServices,
          existingOrderServices: existingLines,
        });
        if (
          shouldCreatePortfolioForAdditionalOneOffAosServiceKey(svc.serviceKey) &&
          !deferAosPortfolio
        ) {
          await servicePortfolioRepo.upsertFromOrderService(client, {
            orderServiceId: ex.id,
            clientId: normalizeId(clientRow.id),
            orderId: normalizeId(orderRow.id),
            serviceKey: svc.serviceKey,
            currentStage: ex?.currentStageKey || 'service_ordered',
            status: ex?.status || 'active',
            workflowBranch: null,
            metaJson: snapshotMeta,
            assignedOwnerUserId: serviceAssignedToUserId ?? ex?.assignedToUserId ?? null,
          });
          await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, ex.id);
        }
      }
      if (ex.status === 'cancelled') {
        await orderServiceRepo.updateStatus(client, ex.id, 'active');
      }
    } else {
      let template = await serviceStageTemplateRepo.findActiveByServiceKey(client, svc.serviceKey);
      if (!template && !FORMATION_TEMPLATE_FALLBACK_EXCLUDED_KEYS.has(svc.serviceKey)) {
        template = await serviceStageTemplateRepo.findActiveByServiceKey(
          client,
          'company_formation'
        );
      }

      const orderService = await orderServiceRepo.create(client, {
        orderId: orderRow.id,
        serviceKey: svc.serviceKey,
        serviceName: svc.serviceName,
        serviceType: svc.serviceType,
        teamId: serviceTeamId,
        assignedToUserId: serviceAssignedToUserId,
        templateId: template?.id ?? null,
        templateVersion: 1,
        serviceCost,
        status: 'active',
        rawSourceJson: svc.extractedPayload,
      });
      canonicalOrderServiceIdByKey.set(svc.serviceKey, orderService.id);

      const ongoingNewPatch = buildOngoingStandaloneOrderServiceCompanyPatch(svc.extractedPayload);
      if (ongoingNewPatch) {
        await orderServiceRepo.updateCompanyIncorporationByOrderScope(
          client,
          normalizeId(orderRow.id),
          orderService.id,
          ongoingNewPatch
        );
      }

      if (isOngoingOrRecurringServiceLine(svc) && clientRow?.id) {
        const recurringFields = buildRecurringUpsertFromOrderServiceLine(svc);
        await recurringServiceRepo.upsertPendingFromOrderService(client, {
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          orderServiceId: orderService.id,
          ...recurringFields,
        });
        await ongoingServiceFormSnapshotRepo.upsertFromOrderService(client, {
          orderServiceId: orderService.id,
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          serviceKey: svc.serviceKey,
          metaJson: buildOngoingSnapshotMetaJson(metaJson, svc),
        });
      }
      if (
        String(svc?.serviceType || '')
          .trim()
          .toLowerCase() === 'one_off' &&
        isAdditionalOneOffAosServiceKey(svc.serviceKey) &&
        clientRow?.id
      ) {
        const snapshotMeta = buildAdditionalOneOffSnapshotMetaJson(metaJson, svc);
        await additionalOneOffSnapshotRepo.upsertFromOrderService(client, {
          orderServiceId: orderService.id,
          clientId: normalizeId(clientRow.id),
          orderId: normalizeId(orderRow.id),
          serviceKey: svc.serviceKey,
          serviceTypeInput: snapshotMeta?.service_type || svc.serviceKey,
          metaJson: snapshotMeta,
        });
        const deferAosPortfolio = shouldDeferAosPortfolioOnIntake(svc.serviceKey, {
          submissionServices,
          existingOrderServices: existingLines,
        });
        if (
          shouldCreatePortfolioForAdditionalOneOffAosServiceKey(svc.serviceKey) &&
          !deferAosPortfolio
        ) {
          await servicePortfolioRepo.upsertFromOrderService(client, {
            orderServiceId: orderService.id,
            clientId: normalizeId(clientRow.id),
            orderId: normalizeId(orderRow.id),
            serviceKey: svc.serviceKey,
            currentStage: 'service_ordered',
            status: 'active',
            workflowBranch: null,
            metaJson: snapshotMeta,
            assignedOwnerUserId: serviceAssignedToUserId ?? null,
          });
        }
      }

      if (serviceAssignedToUserId != null) {
        await orderServiceAssignmentRepo.create(client, {
          orderServiceId: orderService.id,
          assignedToUserId: serviceAssignedToUserId,
          assignedBy: userId ?? null,
        });
      }

      if (template) {
        const { steps, bundledWithFormation } = await resolveOrderServiceTemplateStepsForLine(
          client,
          {
            template,
            svc,
            metaJson,
            extracted,
            request,
            submissionServices,
            existingOrderServices: existingLines,
          }
        );
        if (steps.length > 0) {
          const stageInstances = await orderServiceStageRepo.bulkCreateFromTemplateSteps(
            client,
            orderService.id,
            steps
          );
          await activateInitialOrderServiceStages(client, {
            orderServiceId: orderService.id,
            stageInstances,
            svc,
            bundledWithFormation,
            performedByUserId: userId ?? null,
            note: 'Service added from order form revision',
            metadata: { serviceKey: svc.serviceKey },
          });
          await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, orderService.id);
        }
      }
    }
  }

  try {
    await provisionAosPortfoliosAfterCompanyIncorporation(client, orderRow.id);
  } catch (e) {
    logger.warn('AOS portfolio provision after order form revision failed', {
      orderId: orderRow.id,
      message: e?.message || String(e),
    });
  }

  // Soft-hide lines that are not applicable anymore, and any duplicate row per service_key (only canonical stays active).
  // Lines auto-provisioned from AML (e.g. Compliance Fee) are never removed by order-form revisions.
  for (const line of existingLines) {
    if (line.status === 'completed') {
      continue;
    }
    const provisionSource = String(line.provisionSource || 'order_form')
      .trim()
      .toLowerCase();
    if (provisionSource !== 'order_form') {
      continue;
    }
    const key = line.serviceKey;
    if (!wantedKeys.has(key)) {
      await orderServiceRepo.setIsActive(client, line.id, false);
      continue;
    }
    const canonicalId = canonicalOrderServiceIdByKey.get(key);
    if (canonicalId != null && !sameId(line.id, canonicalId)) {
      await orderServiceRepo.setIsActive(client, line.id, false);
    }
  }

  const revNum = nextRevisionNum;
  const isFirstRevision = revNum === 1;
  const orderLocked = await orderRepo.findById(client, orderRow.id);

  const servicesSnapshot = buildRevisionServicesSnapshot(submissionServices, existingLines);

  await orderFormRevisionHistoryRepo.create(client, {
    leadId: revisionLeadId,
    orderId: orderRow.id,
    orderFormRequestId: request.id,
    orderFormSubmissionId: submission.id,
    revisionNumber: revNum,
    isFirstRevision,
    updatedByUserId: userId ?? null,
    metaJsonSnapshot: metaJson,
    servicesSnapshot,
    orderFormSummaryLocked: orderLocked?.orderFormSummaryLocked === true,
    totalInvoice: orderData.totalInvoice,
  });

  // await leadActivityService.logLeadActivity(
  //   request.leadId,
  //   {
  //     activityType: 'note',
  //     title: 'Order form revised',
  //     description: `Revision #${revNum} saved`,
  //     activityTag: 'EXTERNAL',
  //   },
  //   client
  // );

  await clientActivityService.logClientActivity(
    clientRow.id,
    {
      activityType: 'order_updated',
      itemKind: 'system',
      referenceCode: orderRow.orderCode || 'Order',
      title: 'Order form updated',
      description: `Order form revision ${revNum}`,
      performedBy: userId ?? null,
      performedByDisplay: userId ? null : 'System',
      activityTag: 'INTERNAL',
      activityStatus: 'COMPLETED',
      metadata: { orderId: orderRow.id, submissionId: submission.id, revisionNumber: revNum },
    },
    client
  );

  await orderServiceCompletionService.recomputeOrderStatusFromServices(client, orderRow.id, {
    performedByUserId: userId ?? null,
    logStatusChange: true,
  });

  const servicesRequireAml = await submissionServicesRequireAmlProfile(client, submissionServices);
  let orderForAml = orderRow;
  if (!servicesRequireAml) {
    await orderRepo.setAmlComplianceRequired(client, orderRow.id, false, userId ?? null);
    orderForAml = { ...orderRow, amlComplianceRequired: false };
  }

  return {
    submission,
    submissionServices,
    extracted,
    leadFull,
    metaJson,
    formVersion,
    request,
    clientRow,
    revisionNumber: revNum,
    isFirstRevision,
    servicesRequireAml,
    // requires_aml template first; then staff aml_compliance_required on first revision.
    triggerFirstRevisionAml:
      isFirstRevision && shouldTriggerAmlOnFirstRevision(orderForAml, servicesRequireAml),
  };
}

async function updateOrderFormRevisionForLead(
  leadId,
  rawBody,
  userId,
  formationType = 'company',
  options = {}
) {
  const opts = options && typeof options === 'object' ? options : {};
  const svcTypeFilter = opts.standaloneOngoingServiceType || null;
  const errors = validation.validateOrderFormRevisionPayload(rawBody || {});
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = 400;
    throw err;
  }
  const ft = svcTypeFilter
    ? resolveValidatedFormationTypeForLeadApis('company')
    : resolveValidatedFormationTypeForLeadApis(formationType);
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const incomingFlat =
    body.meta_json && typeof body.meta_json === 'object' && !Array.isArray(body.meta_json)
      ? { ...body.meta_json }
      : {};

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }

    const request = await orderFormRequestRepo.findLatestByLead(client, leadId, ft);
    if (!request || request.status !== 'submitted') {
      const err = new Error('No submitted order form request found for this lead');
      err.statusCode = 400;
      throw err;
    }

    const orderRow = await orderRepo.findLatestByLeadId(client, leadId);
    if (!orderRow || !sameId(orderRow.leadId, leadId)) {
      const err = new Error('No order found for this lead');
      err.statusCode = 404;
      throw err;
    }

    const lockedOrder = await orderRepo.findByIdForUpdate(client, orderRow.id);
    if (!lockedOrder) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    if (lockedOrder.orderFormSummaryLocked) {
      const err = new Error('Order form summary is locked because a service is already completed');
      err.statusCode = 409;
      throw err;
    }
    if (await orderServiceRepo.hasCompletedService(client, lockedOrder.id)) {
      const err = new Error('Order form summary is locked because a service is already completed');
      err.statusCode = 409;
      throw err;
    }

    await applyAmlComplianceFromRevisionBody(client, lockedOrder.id, body, userId);
    const orderForRevision = await orderRepo.findById(client, lockedOrder.id);

    const latestSub = await orderFormSubmissionRepo.findLatestByLead(client, leadId, ft);
    const baseMeta =
      latestSub?.metaJson && typeof latestSub.metaJson === 'object' ? latestSub.metaJson : {};

    if (svcTypeFilter) {
      const baseSt = String(baseMeta.service_type || '')
        .trim()
        .toLowerCase();
      if (!baseSt) {
        const err = new Error(
          'This order form submission has no top-level service_type; use formation_type=company for revision instead of service_type'
        );
        err.statusCode = 400;
        throw err;
      }
      if (baseSt !== svcTypeFilter) {
        const err = new Error(
          `service_type query (${svcTypeFilter}) does not match this lead's submitted order form (${baseSt})`
        );
        err.statusCode = 400;
        throw err;
      }
    }

    const merged = deepMergeOrderFormMeta(baseMeta, normalizeOrderFormMetaJson(incomingFlat));
    let metaJson = applyImmutableOrderFormFields(merged, baseMeta);
    if (svcTypeFilter) {
      metaJson = { ...metaJson, service_type: svcTypeFilter };
    }
    metaJson = normalizeOrderFormMetaJson(metaJson);

    const previousFormVersion =
      String(latestSub?.formVersion || request.formVersion || 'v1').trim() || 'v1';
    const formVersion = bumpFormVersionAfterRevision(previousFormVersion);

    const bundle = await executeOrderFormRevisionInTransaction(client, {
      orderRow: orderForRevision,
      request,
      metaJson,
      formVersion,
      userId,
      leadId,
    });

    await client.query('COMMIT');

    // Clear AML gate when templates do not require AML or staff chose not_required.
    if (
      bundle.isFirstRevision &&
      (!bundle.servicesRequireAml || orderForRevision?.amlComplianceRequired === false)
    ) {
      const c2 = await pool.connect();
      try {
        await orderRepo.setAmlSyncedAfterFirstOrderFormRevision(c2, lockedOrder.id, true);
      } finally {
        c2.release();
      }
    }

    if (bundle.triggerFirstRevisionAml && hasAmlHqCredentials()) {
      setImmediate(() => {
        triggerAmlEnsureForOrderIfEligible(lockedOrder.id, userId, 'order_form_first_revision').catch(
          (e) =>
            logger.error('First order-form revision: AML ensure failed', {
              orderId: lockedOrder.id,
              err: e?.message || e,
            })
        );
      });
    }

    return {
      leadId,
      formation_type: ft,
      service_type: svcTypeFilter || undefined,
      orderId: lockedOrder.id,
      submissionId: bundle.submission.id,
      revisionNumber: bundle.revisionNumber,
      isFirstRevision: bundle.isFirstRevision,
      firstRevisionAmlTriggered: !!bundle.triggerFirstRevisionAml && hasAmlHqCredentials(),
      servicesRequireAml: bundle.servicesRequireAml === true,
      amlComplianceRequired: orderForRevision?.amlComplianceRequired ?? null,
      servicesActive: bundle.submissionServices.map((s) => s.serviceKey),
      formVersion,
      previousFormVersion,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function getLeadOrderFormSummary(leadId, formationType = 'company', options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const svcTypeFilter = opts.standaloneOngoingServiceType || null;
  const ft = svcTypeFilter
    ? resolveValidatedFormationTypeForLeadApis('company')
    : resolveValidatedFormationTypeForLeadApis(formationType);
  const client = await pool.connect();
  try {
    const latestRequest = await orderFormRequestRepo.findLatestByLead(client, leadId, ft);
    const latestSubmission = await orderFormSubmissionRepo.findLatestByLead(client, leadId, ft);
    const order = await orderRepo.findLatestByLeadId(client, leadId);

    let latestCompanyData = null;
    let formationSnapshot = null;
    if (ft === 'company') {
      latestCompanyData = await formationCompanyDataRepo.findLatestByLead(client, leadId);
    } else if (order?.id) {
      if (ft === 'branch') {
        formationSnapshot = await formationBranchDataRepo.findByOrderId(client, order.id);
      } else if (ft === 'uk') {
        formationSnapshot = await formationUkDataRepo.findByOrderId(client, order.id);
      } else if (ft === 'express') {
        formationSnapshot = await formationExpressDataRepo.findByOrderId(client, order.id);
      } else if (ft === 'readymade') {
        formationSnapshot = await formationReadymadeDataRepo.findByOrderId(client, order.id);
      } else if (ft === 'business') {
        formationSnapshot = await formationBusinessDataRepo.findByOrderId(client, order.id);
      }
    }

    const metaJson =
      latestSubmission?.metaJson != null &&
      typeof latestSubmission.metaJson === 'object' &&
      !Array.isArray(latestSubmission.metaJson)
        ? latestSubmission.metaJson
        : {};

    if (svcTypeFilter) {
      const want = String(svcTypeFilter).trim().toLowerCase();
      const mst = String(metaJson?.service_type || '')
        .trim()
        .toLowerCase();
      if (!mst) {
        const err = new Error(
          'This lead order form has no top-level service_type; use formation_type query instead of service_type'
        );
        err.statusCode = 400;
        throw err;
      }
      if (mst !== want) {
        const err = new Error(
          `service_type query (${want}) does not match stored order form (${mst})`
        );
        err.statusCode = 400;
        throw err;
      }
    }

    const expiresMs =
      latestRequest?.expiresAt != null ? new Date(latestRequest.expiresAt).getTime() : null;
    const timeExpired = expiresMs != null && !Number.isNaN(expiresMs) && expiresMs <= Date.now();
    const hasActiveRequest =
      !!latestRequest && ['sent', 'opened'].includes(latestRequest.status) && !timeExpired;
    const isSubmitted = !!latestRequest && latestRequest.status === 'submitted';
    const isExpired =
      !!latestRequest &&
      (latestRequest.status === 'expired' || (latestRequest.status !== 'submitted' && timeExpired));

    const revisionCount = await orderFormRevisionHistoryRepo.countByLeadId(client, leadId);
    const latestRevision = order
      ? await orderFormRevisionHistoryRepo.findLatestByOrderId(client, order.id)
      : null;

    let teamName = order?.teamName ?? null;
    let assignedToName = order?.assignedToName ?? null;
    if (order?.id) {
      const orderServiceLines = await orderServiceRepo.listByOrderId(client, order.id);
      const activeLines = orderServiceLines.filter(
        (line) => line.isActive !== false && String(line.status || '').toLowerCase() !== 'cancelled'
      );
      const pickKey = svcTypeFilter ? String(svcTypeFilter).trim().toLowerCase() : null;
      const matchedLine =
        (pickKey &&
          activeLines.find((line) => String(line.serviceKey || '').toLowerCase() === pickKey)) ||
        (activeLines.length === 1 ? activeLines[0] : null);
      if (matchedLine?.teamName) {
        teamName = matchedLine.teamName;
        assignedToName = matchedLine.assignedToName ?? assignedToName;
      }
    }

    let amlComplianceRequired = null;
    let hasAmlComplianceProfile = false;
    if (order?.id) {
      const servicesRequireAml = await orderActiveServicesRequireAmlProfile(client, order.id);
      const servicesRequireAmlBool = servicesRequireAml === true;
      let amlProfile = null;
      if (
        order.clientId &&
        servicesRequireAmlBool &&
        hasFirstOrderFormRevisionSummary(latestRevision)
      ) {
        amlProfile = await amlProfileRepo.findByClientId(client, order.clientId);
      }
      const amlListStatus = resolveOrderAmlListStatus(order, {
        servicesRequireAml: servicesRequireAmlBool,
        hasFirstRevisionSummary: hasFirstOrderFormRevisionSummary(latestRevision),
        amlProfile,
      });
      amlComplianceRequired = resolveAmlComplianceRequiredForListDisplay(
        order,
        amlListStatus.amlStatusKey
      );
      hasAmlComplianceProfile = await orderHasAmlComplianceProfile(
        client,
        order,
        servicesRequireAml
      );
    }

    return {
      formation_type: ft,
      service_type:
        svcTypeFilter ||
        (metaJson?.service_type != null ? String(metaJson.service_type) : undefined),
      teamName,
      assignedToName,
      meta_json: metaJson,
      amlComplianceRequired,
      hasAmlComplianceProfile,
      latestRequest,
      latestSubmission,
      latestCompanyData,
      formation_snapshot: formationSnapshot,
      latestActiveRequest: hasActiveRequest ? latestRequest : null,
      hasActiveRequest,
      isSubmitted,
      isExpired,
      orderFormEditing: {
        orderId: order?.id ?? null,
        summaryLocked: order?.orderFormSummaryLocked === true,
        deferAmlUntilFirstOrderFormEdit: order?.deferAmlUntilFirstOrderFormEdit === true,
        amlSyncedAfterFirstOrderFormRevision: order?.amlSyncedAfterFirstOrderFormRevision === true,
        amlComplianceRequired,
        paAmlSnapshot: order?.paAmlSnapshotJson ?? null,
        canSubmitRevision: isSubmitted && !!order && order.orderFormSummaryLocked !== true,
        immutableFieldDescriptors: ORDER_FORM_IMMUTABLE_FIELD_DESCRIPTORS,
        revisionCount,
        latestRevision: latestRevision
          ? {
              revisionNumber: latestRevision.revisionNumber,
              createdAt: latestRevision.createdAt,
              isFirstRevision: latestRevision.isFirstRevision,
              totalInvoice: latestRevision.totalInvoice ?? null,
            }
          : null,
      },
    };
  } finally {
    client.release();
  }
}

/**
 * Paginated order-form edit/revision history for a lead (CRM updates via POST .../order-form-revision).
 * @param {Record<string, string>} [query] - page, limit, include_meta_snapshot=false to omit large JSON
 */
async function getLeadOrderFormRevisionHistory(leadId, query = {}) {
  const id = normalizeId(leadId);
  if (!isValidId(id)) {
    const err = new Error('Invalid lead_id');
    err.statusCode = 400;
    throw err;
  }
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, id);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }

    const page = parseInt(String(query.page ?? 1), 10);
    const limit = parseInt(String(query.limit ?? 50), 10);
    const { items, meta } = await orderFormRevisionHistoryRepo.listByLeadId(client, id, {
      page: Number.isNaN(page) ? 1 : page,
      limit: Number.isNaN(limit) ? 50 : limit,
    });

    const rawInc = query.include_meta_snapshot ?? query.include_meta;
    const stripMeta =
      rawInc === false ||
      String(rawInc ?? '')
        .trim()
        .toLowerCase() === 'false' ||
      String(rawInc ?? '').trim() === '0';

    const itemsOut = stripMeta ? items.map(({ metaJsonSnapshot: _m, ...rest }) => rest) : items;

    const order = await orderRepo.findLatestByLeadId(client, id);
    let amlComplianceRequired = null;
    let hasAmlComplianceProfile = false;
    let revisionCount = 0;
    let revisionNumber = null;

    if (order?.id) {
      const [orderRevisionCount, latestRevision, servicesRequireAml] = await Promise.all([
        orderFormRevisionHistoryRepo.countByOrderId(client, order.id),
        orderFormRevisionHistoryRepo.findLatestByOrderId(client, order.id),
        orderActiveServicesRequireAmlProfile(client, order.id),
      ]);
      revisionCount = orderRevisionCount;
      revisionNumber = latestRevision?.revisionNumber ?? null;
      amlComplianceRequired = order.amlComplianceRequired ?? null;
      hasAmlComplianceProfile = await orderHasAmlComplianceProfile(
        client,
        order,
        servicesRequireAml
      );
    } else {
      revisionCount = await orderFormRevisionHistoryRepo.countByLeadId(client, id);
    }

    return {
      leadId: id,
      orderId: order?.id ?? null,
      amlComplianceRequired,
      hasAmlComplianceProfile,
      revisionCount,
      revisionNumber,
      items: itemsOut,
      meta,
    };
  } finally {
    client.release();
  }
}

async function addServicesToOrderBySubServiceIds(orderIdInput, subServiceIdsInput, userId) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }

  const rawIds = Array.isArray(subServiceIdsInput) ? subServiceIdsInput : [];
  const subServiceIds = [
    ...new Set(
      rawIds
        .map((id) => normalizeId(id))
        .filter((id) => id && isValidId(id))
    ),
  ];
  if (subServiceIds.length === 0) {
    const err = new Error('sub_service_ids must be a non-empty array of valid UUIDs');
    err.statusCode = 400;
    throw err;
  }

  const allSubServices = await dropdownService.getAllSubServices();
  const subServiceById = new Map(allSubServices.map((row) => [normalizeId(row.id), row]));
  const unknownIds = subServiceIds.filter((id) => !subServiceById.has(id));
  if (unknownIds.length > 0) {
    const err = new Error(`Unknown sub_service_ids: ${unknownIds.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const preloadClient = await pool.connect();
  let templateLabelsByKey;
  try {
    templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(preloadClient);
  } finally {
    preloadClient.release();
  }

  const submissionServicesToAdd = [];
  for (const subServiceId of subServiceIds) {
    const option = subServiceById.get(subServiceId);
    const line = resolveSubServiceOptionToOrderLine(option, templateLabelsByKey);
    if (!line?.serviceKey) {
      const err = new Error(
        `Sub-service "${option?.label || subServiceId}" could not be mapped to an order service`
      );
      err.statusCode = 400;
      throw err;
    }
    submissionServicesToAdd.push(line);
  }

  const keysToAdd = submissionServicesToAdd.map((svc) => svc.serviceKey);
  const dupInRequest = [...new Set(keysToAdd.filter((key, i) => keysToAdd.indexOf(key) !== i))];
  if (dupInRequest.length > 0) {
    const err = new Error(
      `Duplicate services in request (same service_key): ${dupInRequest.join(', ')}`
    );
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderRow = await orderRepo.findByIdForUpdate(client, orderId);
    if (!orderRow) {
      await client.query('ROLLBACK');
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }

    if (!orderRow.clientId || !isValidId(orderRow.clientId)) {
      await client.query('ROLLBACK');
      const err = new Error('Order has no linked client; cannot add services');
      err.statusCode = 400;
      throw err;
    }

    const clientRow = await clientRepo.findById(client, orderRow.clientId);
    if (!clientRow) {
      await client.query('ROLLBACK');
      const err = new Error('Client not found for order');
      err.statusCode = 404;
      throw err;
    }

    const existingLines = await orderServiceRepo.listByOrderId(client, orderRow.id);
    const activeExisting = existingLines.filter(
      (line) => line && line.isActive !== false && line.status !== 'cancelled'
    );
    const activeServiceKeys = new Set(activeExisting.map((line) => line.serviceKey));

    const duplicateKeys = submissionServicesToAdd
      .map((svc) => svc.serviceKey)
      .filter((key) => activeServiceKeys.has(key));
    if (duplicateKeys.length > 0) {
      await client.query('ROLLBACK');
      const err = new Error(
        `Order already has active service(s): ${[...new Set(duplicateKeys)].join(', ')}`
      );
      err.statusCode = 409;
      throw err;
    }

    const revision = await orderFormRevisionHistoryRepo.findLatestByOrderId(client, orderRow.id);
    let metaJson = revision?.metaJsonSnapshot ?? null;
    let formationType = inferFormationTypeFromMetaShape(metaJson);

    let submission = null;
    if (orderRow.leadId) {
      if (!metaJson) {
        submission = await orderFormSubmissionRepo.findLatestByLead(client, orderRow.leadId);
        metaJson = submission?.metaJson ?? null;
        formationType = formationType || submission?.formationType || null;
      } else if (revision?.orderFormSubmissionId) {
        submission = await orderFormSubmissionRepo.findById(client, revision.orderFormSubmissionId);
      }
    }
    metaJson = metaJson && typeof metaJson === 'object' ? metaJson : {};
    formationType =
      normalizeOrderFormFormationType(formationType) ||
      inferFormationTypeFromOrderServices(activeExisting) ||
      DEFAULT_FORMATION_TYPE;

    const leadFull = orderRow.leadId ? await leadRepo.findById(client, orderRow.leadId) : null;
    const amlIdentity = deriveClientAmlIdentityFromLeadAndMeta(leadFull, metaJson);
    const extracted = extractCompanyData(metaJson, amlIdentity);

    const requestStub = {
      id: submission?.orderFormRequestId ?? null,
      leadId: orderRow.leadId ?? null,
      formationType,
      createdByUserId: userId ?? null,
    };

    const submissionStub = submission || { id: revision?.orderFormSubmissionId ?? null };

    const allSubmissionServices = [
      ...activeExisting.map((line) => ({
        serviceKey: line.serviceKey,
        serviceName: line.serviceName,
        serviceType: line.serviceType,
        extractedPayload: line.rawSourceJson || {},
      })),
      ...submissionServicesToAdd,
    ];

    await createOrderFormSubmissionServiceLines(
      client,
      {
        submission: submissionStub,
        orderId: orderRow.id,
        submissionServices: submissionServicesToAdd,
        leadFull,
        request: requestStub,
        metaJson,
        extracted,
        clientId: clientRow.id,
      },
      {
        skipOrderSubmissionRows: true,
        existingOrderServices: activeExisting,
        allSubmissionServices,
        stageActivationNote: 'Service added from CRM',
      }
    );

    try {
      await provisionAosPortfoliosAfterCompanyIncorporation(client, orderRow.id);
    } catch (e) {
      logger.warn('AOS portfolio provision after CRM service add failed', {
        orderId: orderRow.id,
        message: e?.message || String(e),
      });
    }

    await orderServiceCompletionService.recomputeOrderStatusFromServices(client, orderRow.id, {
      performedByUserId: userId ?? null,
      logStatusChange: true,
    });

    const serviceLabels = submissionServicesToAdd.map((s) => s.serviceName).join(', ');
    await clientActivityService.logClientActivity(
      clientRow.id,
      {
        activityType: 'order_updated',
        itemKind: 'system',
        referenceCode: orderRow.orderCode || 'System',
        title: 'Services added to order',
        description: `Added: ${serviceLabels}`,
        performedBy: userId ?? null,
        performedByDisplay: userId ? null : 'System',
        activityTag: 'EXTERNAL',
        activityStatus: 'COMPLETED',
        metadata: {
          orderId: orderRow.id,
          orderCode: orderRow.orderCode,
          subServiceIds,
          serviceKeys: submissionServicesToAdd.map((s) => s.serviceKey),
          source: 'crm_manual_add',
        },
      },
      client
    );

    await client.query('COMMIT');

    const updatedServices = await orderServiceRepo.listByOrderId(client, orderRow.id);
    const addedKeys = new Set(submissionServicesToAdd.map((s) => s.serviceKey));
    const created = updatedServices.filter(
      (line) => line.isActive !== false && addedKeys.has(line.serviceKey)
    );

    return {
      orderId: orderRow.id,
      orderCode: orderRow.orderCode,
      addedServices: created.map((line) => ({
        id: line.id,
        serviceKey: line.serviceKey,
        serviceName: line.serviceName,
        serviceType: line.serviceType,
        status: line.status,
      })),
    };
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}

async function expireDueOrderFormRequests() {
  const client = await pool.connect();
  try {
    const expiredCount = await orderFormRequestRepo.expireDueRequests(client);
    return { expiredCount };
  } finally {
    client.release();
  }
}

module.exports = {
  createAndSendOrderFormRequest,
  submitOrderForm,
  trySubmitPaOnboardingWithoutToken,
  stageUnlinkedOrderFormSubmission,
  processUnlinkedOrderFormJob,
  markUnlinkedFailed,
  recoverStaleUnlinkedOrderForms,
  executeOrderFormSubmissionInTransaction,
  updateOrderFormRevisionForLead,
  getLeadOrderFormSummary,
  getLeadOrderFormRevisionHistory,
  expireDueOrderFormRequests,
  addServicesToOrderBySubServiceIds,
  getOrderFormPrefillByToken,
  getOrderFormPriceByToken,
  /** Used by send-brochure when appending tokenized form URLs to the same email as brochures. */
  appendTokenToLink,
  buildBodyWithSelectedOrderFormLinks,
};