const {
  normalizeId,
  normalizeIds,
  parseOptionalId,
  parseRouteId,
  requireId,
  idKey,
  isValidId,
  isPresentId,
  sameId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util.js');
const {
  normalizeOrderServiceType,
  isOngoingOrderServiceType,
} = require('../../shared/utils/order-service-type.util');
const { pool } = require('../../config/database');
const orderRepo = require('../../database/repositories/order.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const {
  resolveManagedClientOrderListDisplay,
} = require('../pa-portal/pa-portal-pipeline.helper');
const amlProfileRepo = require('../../database/repositories/aml-profile.repository');
const clientRepo = require('../../database/repositories/client.repository');
const taskRepo = require('../../database/repositories/task.repository');
const taskActivitiesClientRepo = require('../../database/repositories/task-activities-client.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const shelfDirectorRepo = require('../../database/repositories/shelf-director.repository');
const orderFormRevisionHistoryRepo = require('../../database/repositories/order-form-revision-history.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceStageEventRepo = require('../../database/repositories/order-service-stage-event.repository');
const orderServiceAssignmentRepo = require('../../database/repositories/order-service-assignment.repository');
const clientNotesRepo = require('../../database/repositories/client-notes.repository');
const departmentRepo = require('../../database/repositories/department.repository');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const amlService = require('../../integrations/aml/aml.service');
const { withAmlRetry } = require('../aml/aml-api-retry');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const logger = require('../../infrastructure/logger/logger');
const taskAutomationService = require('../tasks/task-automation.service');
const orderServiceCompletionService = require('./order-service-completion.service');
const { scheduleCommissionSync } = require('../commission/commission-line-sync.service');
const constants = require('../../shared/constants');
const {
  inferFormationTypeFromOrderServices,
} = require('../order-form-requests/formation-type.constants');
const readymadeCompanyService = require('../readymade-companies/readymade-company.service');
const formationComplianceReminderService = require('./formation-compliance-reminder.service');
const orderAmlComplianceService = require('./order-aml-compliance.service');
const { orderActiveServicesRequireAmlProfile } = require('./order-aml-requires-profile.util');
const dropdownService = require('../dropdowns/dropdown.service');
const {
  filterSubServicesExcludingServiceKeys,
} = require('../order-form-requests/sub-service-key-map');
const {
  extractCompanyTypeAbbrevFromLabel,
} = require('../order-form-requests/order-form-company-type-abbrev');
const {
  COMPLIANCE_FEE_KEY,
  recomputeOrderHeaderFromActiveServices,
} = require('./order-compliance-fee-provision.service');
const { getAutoTasksByOrderServiceStage } = require('./order-service-lodge-auto-tasks.service');
const {
  IPN_APPLICATION_AOS_KEY,
  VIF_FORM_SENT_STAGE_KEY,
  IPN_APPLICATION_VIF_FORM_SENT_EMAIL_SUBJECT,
  resolveVifFormBrochureFile,
  buildIpnApplicationVifFormSentEmailBody,
} = require('./ipn-application-vif-form-email.builder');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const additionalOneOffSnapshotRepo = require('../../database/repositories/additional-one-off-service-snapshot.repository');
const {
  isAdditionalOneOffAosServiceKey,
  shouldCreatePortfolioForAdditionalOneOffAosServiceKey,
  isFormationOrderServiceKey,
  orderIncludesFormationService,
  resolveFinancialStatementsPathwayKey,
} = require('../order-form-requests/additional-one-off-aos.util');
const {
  provisionAosPortfoliosAfterCompanyIncorporation,
  maybeProvisionStandaloneSection137PortfolioOnJobCompleted,
} = require('../service-portfolios/aos-portfolio-provision.service');
const { parseVirtualOfficePackageTier } = require('../order-form-requests/order-form-meta.normalize');
const {
  REAPPLIED_LONO_STAGE_KEY,
  isVsoServiceKey,
  shouldShowReappliedLonoForStages,
  syncVsoReappliedLonoStageVisibility,
  syncVsoRenewalInvoicePendingStageVisibility,
} = require('../order-form-requests/voluntary-strike-off-stage-visibility');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Stages returned to the client: any `pending` row strictly before the active sequence is exposed as
 * `completed` (legacy rows are repaired on activate/apply; this keeps GET consistent).
 * `isShown` defaults true when missing (pre-migration rows).
 */
async function listOrderServiceStagesForApi(client, serviceId, service = null) {
  const svc = service || (await orderServiceRepo.findById(client, serviceId));
  let rows = await orderServiceStageRepo.listByOrderServiceId(client, serviceId);
  rows = await syncVsoReappliedLonoStageVisibility(client, serviceId, svc?.serviceKey, rows);
  if (isVsoServiceKey(svc?.serviceKey)) {
    const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    rows = await syncVsoRenewalInvoicePendingStageVisibility(
      client,
      serviceId,
      svc.serviceKey,
      rows,
      portfolio?.portfolioMetadata
    );
  }
  return formatStagesForApiResponse(rows);
}

function formatStagesForApiResponse(stages) {
  if (!Array.isArray(stages) || !stages.length) return [];
  const sorted = [...stages].sort((a, b) => (a.sequenceNo ?? 0) - (b.sequenceNo ?? 0));
  const activeStage = sorted.find((s) => s.status === 'active');
  const activeSeq =
    activeStage != null && activeStage.sequenceNo != null ? Number(activeStage.sequenceNo) : null;
  return sorted.map((s) => {
    let status = s.status;
    if (
      activeSeq != null &&
      s.sequenceNo != null &&
      Number(s.sequenceNo) < activeSeq &&
      status === 'pending'
    ) {
      status = 'completed';
    }
    const { isShown, ...rest } = s;
    return {
      ...rest,
      status,
      is_shown: isShown !== false,
    };
  });
}

/**
 * Map template menu `stage_key` (e.g. `returned_cro`) to the runtime row key on this order service
 * (e.g. `returned_cro_voluntary_strike_off_aos`).
 */
function normalizeStageKeyForMatch(stageKey) {
  return String(stageKey || '')
    .trim()
    .toLowerCase();
}

/** Runtime returned-application stage row (excludes relodge-only keys). */
function isReturnedApplicationStageKey(stageKey) {
  const k = normalizeStageKeyForMatch(stageKey);
  if (!k || isRelodgeClusterStageKey(k)) return false;
  if (k === 'returned' || k === 'returned_cro') return true;
  return isReturnedCroClusterStageKey(k) || isAdditionalOneOffReturnedStageKey(k);
}

function scoreReturnedApplicationStageCandidate(stageKey, serviceKey) {
  const k = normalizeStageKeyForMatch(stageKey);
  const sk = normalizeStageKeyForMatch(serviceKey);
  if (!isReturnedApplicationStageKey(k)) return 0;
  if (sk && k === `returned_cro_${sk}`) return 100;
  if (sk && k === `returned_${sk}`) return 95;
  if (k.includes('returned_cro')) return 80;
  if (k.startsWith('returned_') && k.endsWith('_aos')) return 70;
  if (k === 'returned_cro') return 60;
  if (k === 'returned') return 50;
  return 10;
}

function pickBestReturnedApplicationStageRow(rows, serviceKey) {
  if (!Array.isArray(rows) || !rows.length) return null;
  let best = null;
  let bestScore = 0;
  for (const row of rows) {
    const score = scoreReturnedApplicationStageCandidate(row.stageKey, serviceKey);
    if (score > bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return bestScore > 0 ? best : null;
}

function resolveRuntimeStageKeyForActionMenu(menuStageKey, serviceKey, stages) {
  const want = normalizeStageKeyForMatch(menuStageKey);
  if (!want || !Array.isArray(stages) || !stages.length) return menuStageKey ?? null;

  const norm = (k) => normalizeStageKeyForMatch(k);
  const exact = stages.find((s) => norm(s.stageKey) === want);
  if (exact?.stageKey) return exact.stageKey;

  const sk = normalizeStageKeyForMatch(serviceKey);
  if (sk) {
    const suffixed = `${want}_${sk}`;
    const suffixedRow = stages.find((s) => norm(s.stageKey) === suffixed);
    if (suffixedRow?.stageKey) return suffixedRow.stageKey;
  }

  if (want === 'returned' || want === 'returned_cro' || want.includes('returned')) {
    const returnedRow = pickBestReturnedApplicationStageRow(stages, serviceKey);
    if (returnedRow?.stageKey) return returnedRow.stageKey;
  }

  const prefixRow = stages.find((s) => {
    const k = norm(s.stageKey);
    return k === want || k.startsWith(`${want}_`);
  });
  return prefixRow?.stageKey ?? menuStageKey ?? null;
}

/** Action menus for GET .../services/:id/stages (template-driven; same keys as service_action_menus). */
function formatMenusForApiResponse(menus, options = {}) {
  if (!Array.isArray(menus) || !menus.length) return [];
  const stages = Array.isArray(options.stages) ? options.stages : [];
  const serviceKey = options.serviceKey ?? null;
  return [...menus]
    .filter((m) => m && m.isActive !== false && m.isShown !== false)
    .sort((a, b) => (a.sequenceNo ?? 0) - (b.sequenceNo ?? 0))
    .map((m) => ({
      id: m.id,
      actionKey: m.actionKey,
      actionName: m.actionName,
      sequenceNo: m.sequenceNo,
      stageKey: m.stageKey ?? null,
      runtime_stage_key: resolveRuntimeStageKeyForActionMenu(m.stageKey, serviceKey, stages),
      is_shown: m.isShown !== false,
    }));
}

async function resolveOrderServiceTemplateId(client, service, stageRows) {
  let templateId = service.templateId ?? null;
  if (!templateId && Array.isArray(stageRows) && stageRows.length) {
    const firstWithTpl = stageRows.find((r) => r && r.stageTemplateId != null);
    if (firstWithTpl?.stageTemplateId) {
      const tmplStepRes = await client.query(
        `SELECT template_id FROM service_stage_template_steps WHERE id = $1 LIMIT 1`,
        [firstWithTpl.stageTemplateId]
      );
      templateId = tmplStepRes.rows[0]?.template_id ?? null;
    }
  }
  return templateId;
}

const ORDER_STATUS_LABEL = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function toOrderStatusKey(raw) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (['not_started', 'in_progress', 'completed', 'cancelled'].includes(s)) return s;
  return s || 'in_progress';
}

function formatOrderStatusLabel(raw) {
  const key = toOrderStatusKey(raw);
  if (ORDER_STATUS_LABEL[key]) return ORDER_STATUS_LABEL[key];
  return String(raw || '')
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function toSnakeStatusKey(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-+/g, '_');
}

function wordsFromSnakeKey(key) {
  return key
    .split(/_+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

const INVOICE_STATUS_LABEL = {
  not_applicable: 'Not Applicable',
  pending: 'Pending',
  invoiced: 'Invoiced',
  partial: 'Partial',
  paid: 'Paid',
  overdue: 'Overdue',
};

const PAYMENT_STATUS_LABEL = {
  not_required: 'Not Required',
  pending: 'Pending',
  partial: 'Partial',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
};

function toInvoiceStatusKey(raw) {
  const k = toSnakeStatusKey(raw);
  return k || 'not_applicable';
}

function formatInvoiceStatusLabel(raw) {
  const key = toInvoiceStatusKey(raw);
  if (INVOICE_STATUS_LABEL[key]) return INVOICE_STATUS_LABEL[key];
  return wordsFromSnakeKey(key);
}

function toPaymentStatusKey(raw) {
  const k = toSnakeStatusKey(raw);
  return k || 'not_required';
}

function formatPaymentStatusLabel(raw) {
  const key = toPaymentStatusKey(raw);
  if (PAYMENT_STATUS_LABEL[key]) return PAYMENT_STATUS_LABEL[key];
  return wordsFromSnakeKey(key);
}

function normalizeOrderHeaderServiceType(value) {
  if (value == null) return null;
  if (typeof value === 'object') {
    if (value.label != null) return String(value.label).trim() || null;
    if (value.name != null) return String(value.name).trim() || null;
    return null;
  }
  const s = String(value).trim();
  if (!s || s === '[object Object]') return null;
  return s;
}

/**
 * Delimiter for multiple service display names on `orders.service_type`.
 * Must not appear inside a single template name (commas in names are common).
 */
const ORDER_HEADER_SERVICE_TYPE_SEP = '\u001e';

/** Split persisted order header `service_type` into display names. */
function splitOrderHeaderServiceTypeList(headerNormalized) {
  if (!headerNormalized) return [];
  const s = String(headerNormalized);
  if (s.includes(ORDER_HEADER_SERVICE_TYPE_SEP)) {
    return s
      .split(ORDER_HEADER_SERVICE_TYPE_SEP)
      .map((p) => p.trim())
      .filter(Boolean);
  }
  return s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

function serviceDisplayNamesFromLineItems(services) {
  if (!services || !services.length) return [];
  return services.map((s) => s.serviceName || s.serviceKey).filter(Boolean);
}

/**
 * API `serviceType`: string[] for UI.
 * Prefers `order_services.service_name` (accurate per line); header text is fallback only.
 */
function buildOrderApiServiceTypeList(order, servicesForOrder) {
  const list = servicesForOrder || [];
  const fromLines = serviceDisplayNamesFromLineItems(list);
  if (fromLines.length) return fromLines;
  const headerType = normalizeOrderHeaderServiceType(order.serviceType);
  return splitOrderHeaderServiceTypeList(headerType);
}

/**
 * Surfaces IPN on the order payload for GET /orders/:id (also present on each embedded service).
 * Prefers company / express / readymade formation lines; otherwise first active line with a value.
 */
function pickOrderLevelIpnFromActiveServices(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const incorporationKeys = new Set([
    'company_formation',
    'express_formation',
    'readymade_formation',
  ]);
  const hasIpn = (s) => s && s.ipn != null && String(s.ipn).trim() !== '';
  const preferred = list.find(
    (s) => hasIpn(s) && incorporationKeys.has(String(s.serviceKey || ''))
  );
  if (preferred) return String(preferred.ipn).trim();
  const any = list.find(hasIpn);
  return any ? String(any.ipn).trim() : null;
}

/** Order header `assigned_to_name` can be stale (e.g. lead "Unassigned"); prefer live service assignee names. */
function resolveOrderHeaderAssignedToName(order, activeServices) {
  const list = (activeServices || []).filter(
    (s) => s && s.isActive !== false && String(s.status || '').toLowerCase() !== 'cancelled'
  );
  if (!list.length) return order?.assignedToName ?? null;

  const orderUserId =
    order?.assignedToUserId != null ? idKey(order.assignedToUserId) : null;

  if (orderUserId) {
    const matched = list.find((s) => sameId(s.assignedToUserId, orderUserId));
    if (matched?.assignedToName) return matched.assignedToName;
  }

  if (list.length === 1 && list[0].assignedToName) {
    return list[0].assignedToName;
  }

  const stored = order?.assignedToName != null ? String(order.assignedToName).trim() : '';
  const isPlaceholder = !stored || stored.toLowerCase() === 'unassigned';
  if (isPlaceholder) {
    const withName = list.find((s) => s.assignedToName);
    if (withName?.assignedToName) return withName.assignedToName;
  }

  return order?.assignedToName ?? null;
}

/**
 * Formation bundle vs separate purchase — used on order list/search payloads.
 * Bundled: order includes an active company/branch/UK formation line.
 * Standalone: services ordered without formation on the same order.
 */
function resolveOrderPurchaseMode(activeServices) {
  const list = (activeServices || []).filter(
    (s) => s && s.isActive !== false && String(s.status || '').toLowerCase() !== 'cancelled'
  );
  return orderIncludesFormationService(null, list) ? 'Bundled' : 'Standalone';
}

const VIRTUAL_OFFICE_PACKAGE_TIERS = new Set(['gold', 'silver', 'bronze']);

function normalizeVirtualOfficePackageTierValue(raw) {
  const s = raw != null ? String(raw).trim().toLowerCase() : '';
  if (!s) return null;
  return VIRTUAL_OFFICE_PACKAGE_TIERS.has(s) ? s : null;
}

/** Resolve `package_tier` for GET order `services[]` (formation bundle + standalone VO). */
function resolveVirtualOfficePackageTierFromPayload(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const sd = p.service_details && typeof p.service_details === 'object' ? p.service_details : {};
  const direct =
    normalizeVirtualOfficePackageTierValue(sd.package_tier) ||
    normalizeVirtualOfficePackageTierValue(p.package_tier) ||
    normalizeVirtualOfficePackageTierValue(p.virtual_office_package_tier);
  if (direct) return direct;
  const selected =
    (sd.selected_package != null && String(sd.selected_package).trim()) ||
    (p.selected_package != null && String(p.selected_package).trim()) ||
    '';
  return parseVirtualOfficePackageTier(selected);
}

function resolveVirtualOfficePackageTierForOrderService(svc) {
  if (!svc || String(svc.serviceKey || '').trim().toLowerCase() !== 'virtual_office') {
    return null;
  }
  if (svc.packageTier != null && String(svc.packageTier).trim()) {
    return normalizeVirtualOfficePackageTierValue(svc.packageTier);
  }
  return resolveVirtualOfficePackageTierFromPayload(svc.rawSourceJson);
}

async function enrichOrderServicesWithVirtualOfficePackageTier(client, services) {
  const list = Array.isArray(services) ? services : [];
  const voLines = list.filter(
    (s) => String(s.serviceKey || '').trim().toLowerCase() === 'virtual_office'
  );
  if (!voLines.length) return list;

  const missingTierIds = voLines
    .filter((s) => !resolveVirtualOfficePackageTierForOrderService(s))
    .map((s) => s.id)
    .filter((id) => id != null && isValidId(id));
  const snapByOrderServiceId = new Map();
  const recurringMetaByOrderServiceId = new Map();

  if (missingTierIds.length > 0) {
    const [snapRes, rsRes] = await Promise.all([
      client.query(
        `SELECT order_service_id, meta_json
         FROM public.ongoing_service_form_snapshots
         WHERE order_service_id = ANY($1::uuid[])`,
        [missingTierIds]
      ),
      client.query(
        `SELECT order_service_id, metadata
         FROM public.recurring_services
         WHERE order_service_id = ANY($1::uuid[])`,
        [missingTierIds]
      ),
    ]);
    for (const row of snapRes.rows) {
      snapByOrderServiceId.set(String(row.order_service_id), row.meta_json);
    }
    for (const row of rsRes.rows) {
      recurringMetaByOrderServiceId.set(String(row.order_service_id), row.metadata);
    }
  }

  return list.map((s) => {
    if (String(s.serviceKey || '').trim().toLowerCase() !== 'virtual_office') return s;
    let tier = resolveVirtualOfficePackageTierForOrderService(s);
    if (!tier && s.id != null) {
      const sid = String(s.id);
      tier =
        resolveVirtualOfficePackageTierFromPayload(snapByOrderServiceId.get(sid)) ||
        resolveVirtualOfficePackageTierFromPayload(recurringMetaByOrderServiceId.get(sid));
    }
    return tier ? { ...s, packageTier: tier } : s;
  });
}

function mapEmbeddedOrderService(svc) {
  if (!svc) return null;
  const packageTier = resolveVirtualOfficePackageTierForOrderService(svc);
  return {
    id: svc.id != null ? String(svc.id) : null,
    orderId: svc.orderId != null ? String(svc.orderId) : null,
    serviceKey: svc.serviceKey ?? null,
    serviceName: svc.serviceName ?? null,
    serviceType: normalizeOrderServiceType(svc.serviceType) ?? svc.serviceType ?? null,
    teamId: svc.teamId != null ? String(svc.teamId) : null,
    assignedToUserId: svc.assignedToUserId ?? null,
    templateId: svc.templateId != null ? String(svc.templateId) : null,
    templateVersion: svc.templateVersion ?? null,
    serviceCost: svc.serviceCost ?? null,
    status: svc.status ?? null,
    isActive: svc.isActive !== false,
    hasPortfolio: svc.hasPortfolio === true,
    currentStageInstanceId:
      svc.currentStageInstanceId != null ? String(svc.currentStageInstanceId) : null,
    companyNo: svc.companyNo ?? null,
    ipn: svc.ipn ?? null,
    dateOfIncorporation: svc.dateOfIncorporation ?? null,
    ard: svc.ard ?? null,
    ardDeadline: svc.ardDeadline ?? null,
    ...(packageTier ? { packageTier } : {}),
    createdAt: svc.createdAt ?? null,
    updatedAt: svc.updatedAt ?? null,
    teamName: svc.teamName ?? null,
    assignedToName: svc.assignedToName ?? null,
  };
}

function mapOrderToApiResponse(order, servicesForOrder = []) {
  if (!order) return null;
  const list = (servicesForOrder || []).filter((s) => s && s.isActive !== false);
  const services = list.map(mapEmbeddedOrderService).filter(Boolean);
  const serviceType = buildOrderApiServiceTypeList(order, list);
  const formation_type = inferFormationTypeFromOrderServices(list);
  const statusKey = toOrderStatusKey(order.status);
  const invoiceStatusKey = toInvoiceStatusKey(order.invoiceStatus);
  const paymentStatusKey = toPaymentStatusKey(order.paymentStatus);
  const orderIpn = pickOrderLevelIpnFromActiveServices(list);
  const assignedToName = resolveOrderHeaderAssignedToName(order, list);
  const purchaseMode = resolveOrderPurchaseMode(list);
  return {
    ...order,
    assignedToName,
    purchaseMode,
    formation_type,
    serviceType,
    ipn: orderIpn,
    statusKey,
    status: formatOrderStatusLabel(order.status),
    invoiceStatusKey,
    paymentStatusKey,
    invoiceStatus: formatInvoiceStatusLabel(order.invoiceStatus),
    paymentStatus: formatPaymentStatusLabel(order.paymentStatus),
    services,
  };
}

/** GET /orders/list — same as `mapOrderToApiResponse` but omits embedded `services`. */
function mapOrderToListApiResponse(order, servicesForOrder = []) {
  const full = mapOrderToApiResponse(order, servicesForOrder);
  if (!full) return null;
  const { services: _omitServices, ...rest } = full;
  return rest;
}

/** GET /email-campaigns/order/search only — fixed field set; excludes `services` and other list extras. */
function mapOrderToEmailCampaignSearchResponse(order, servicesForOrder = []) {
  if (!order) return null;
  const list = (servicesForOrder || []).filter((s) => s && s.isActive !== false);
  const assignedToName = resolveOrderHeaderAssignedToName(order, list);
  const serviceType = buildOrderApiServiceTypeList(order, list);
  const statusKey = toOrderStatusKey(order.status);
  const invoiceStatusKey = toInvoiceStatusKey(order.invoiceStatus);
  const paymentStatusKey = toPaymentStatusKey(order.paymentStatus);
  const sid = (v) => (v != null && v !== '' ? String(v) : null);
  return {
    id: sid(order.id),
    orderCode: order.orderCode ?? null,
    clientId: sid(order.clientId),
    leadId: sid(order.leadId),
    orderType: order.orderType ?? null,
    companyType: order.companyType ?? null,
    engagementType: order.engagementType ?? null,
    ppsnAvailable: order.ppsnAvailable ?? null,
    eeaDirector: order.eeaDirector ?? null,
    bondRequired: order.bondRequired ?? null,
    corporateShareholder: order.corporateShareholder ?? null,
    companyObject: order.companyObject ?? null,
    stage: order.stage ?? null,
    stageUpdatedAt: order.stageUpdatedAt ?? null,
    isDigitalPack: order.isDigitalPack ?? null,
    serviceType,
    teamName: order.teamName ?? null,
    assignedToUserId: order.assignedToUserId ?? null,
    assignedToName,
    totalInvoice: order.totalInvoice != null ? Number(order.totalInvoice) : null,
    invoiceStatusKey,
    paymentStatusKey,
    invoiceStatus: formatInvoiceStatusLabel(order.invoiceStatus),
    paymentStatus: formatPaymentStatusLabel(order.paymentStatus),
    status: formatOrderStatusLabel(order.status),
    orderedOn: order.orderedOn ?? null,
    createdAt: order.createdAt ?? null,
    updatedAt: order.updatedAt ?? null,
    clientCode: order.clientCode ?? null,
    clientCompanyName: order.clientCompanyName ?? null,
    clientEmail: order.clientEmail ?? null,
    clientPhone: order.clientPhone ?? null,
    clientContactName: order.clientContactName ?? null,
    statusKey,
  };
}

function groupServicesByOrderId(serviceRows) {
  const m = new Map();
  for (const s of serviceRows || []) {
    const k = idKey(s.orderId);
    if (!k) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(s);
  }
  return m;
}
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
      return { error: 'start_date and end_date are required for custom_date (YYYY-MM-DD)' };
    }
    if (startDate > endDate) return { error: 'start_date must be before or equal to end_date' };
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return { error: 'period must be this_month, this_year, or custom_date' };
  }
  return { startDate, endDate };
}

async function getById(orderId) {
  const client = await pool.connect();
  try {
    await recomputeOrderStatus(client, orderId, { logStatusChange: false });
    const order = await orderRepo.findById(client, orderId);
    if (!order) return null;
    const [servicesRaw, revisionCount, latestRevision] = await Promise.all([
      orderServiceRepo.listByOrderId(client, orderId),
      orderFormRevisionHistoryRepo.countByOrderId(client, orderId),
      orderFormRevisionHistoryRepo.findLatestByOrderId(client, orderId),
    ]);
    const services = await enrichOrderServicesWithVirtualOfficePackageTier(client, servicesRaw);
    const servicesRequireAml = await orderActiveServicesRequireAmlProfile(client, orderId);
    const hasAmlComplianceProfile = await orderAmlComplianceService.orderHasAmlComplianceProfile(
      client,
      order,
      servicesRequireAml
    );
    const base = mapOrderToApiResponse(order, services);
    if (!base) return null;
    const pdfPack = resolveCompanyFormationPdfPack(order, services, latestRevision);

    let managedClient = null;
    let paFirm = null;
    if (order.managedClientId) {
      const mcRes = await client.query(
        `SELECT id, client_code, display_name, company_name, email, phone, status
         FROM pa_managed_clients WHERE id = $1::uuid LIMIT 1`,
        [order.managedClientId]
      );
      if (mcRes.rows[0]) {
        const mc = mcRes.rows[0];
        managedClient = {
          id: String(mc.id),
          clientCode: mc.client_code ?? null,
          displayName: mc.display_name,
          companyName: mc.company_name ?? null,
          email: mc.email ?? null,
          phone: mc.phone ?? null,
          status: mc.status ?? null,
        };
      }
    }
    if (order.paClientId) {
      const paRes = await client.query(
        `SELECT id, pa_code, firm_name, contact_name, email
         FROM pa_clients WHERE id = $1::uuid LIMIT 1`,
        [order.paClientId]
      );
      if (paRes.rows[0]) {
        const pa = paRes.rows[0];
        paFirm = {
          id: String(pa.id),
          paCode: pa.pa_code,
          firmName: pa.firm_name,
          contactName: pa.contact_name ?? null,
          email: pa.email,
        };
      }
    }

    return {
      ...base,
      ownershipType: order.ownershipType ?? 'crm',
      managedClient,
      paFirm,
      isDigitalPack: pdfPack.isDigitalPack ?? base.isDigitalPack,
      pdfPackSentType: pdfPack.pdfPackSentType,
      amlSyncedAfterFirstOrderFormRevision: order.amlSyncedAfterFirstOrderFormRevision === true,
      amlComplianceRequired: order.amlComplianceRequired ?? null,
      hasAmlComplianceProfile,
      paAmlSnapshot: order.paAmlSnapshotJson ?? null,
      revisionCount,
      revisionNumber: latestRevision?.revisionNumber ?? null,
    };
  } finally {
    client.release();
  }
}

/** Order + client shapes aligned with task search-clients / search-orders list items. */
function mapOrderForTaskPicker(order) {
  if (!order) return null;
  const statusKey = toOrderStatusKey(order.status);
  return {
    id: order.id != null ? String(order.id) : null,
    orderCode: order.orderCode ?? null,
    createdAt: order.createdAt ?? null,
    orderType: order.orderType ?? null,
    statusKey,
    status: formatOrderStatusLabel(order.status),
    stage: order.stage ?? null,
    clientId: order.clientId != null ? String(order.clientId) : null,
    leadId: order.leadId != null ? String(order.leadId) : null,
    companyType: order.companyType ?? null,
  };
}

function mapClientForTaskPicker(clientRow) {
  if (!clientRow) return null;
  return {
    id: clientRow.id != null ? String(clientRow.id) : null,
    clientCode: clientRow.clientCode ?? null,
    createdAt: clientRow.createdAt ?? null,
    contactName: clientRow.primaryContactName ?? clientRow.contactName ?? null,
    companyName: clientRow.companyName ?? null,
    email: clientRow.email ?? null,
  };
}

async function getByIdWithClient(orderIdInput) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a number');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const dbClient = await pool.connect();
  try {
    const order = await orderRepo.findById(dbClient, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    let clientRow = null;
    if (order.clientId) {
      clientRow = await clientRepo.findById(dbClient, order.clientId);
    }
    return {
      order: mapOrderForTaskPicker(order),
      client: mapClientForTaskPicker(clientRow),
    };
  } finally {
    dbClient.release();
  }
}

/** Same shape as GET /orders/list rows (no embedded `services`), including client_* fields when client exists. */
function enrichOrderRowWithClientFields(order, clientRow) {
  if (!order) return null;
  if (!clientRow) return { ...order };
  const nameFromContact =
    (clientRow.contactName && String(clientRow.contactName).trim()) ||
    (clientRow.primaryContactName && String(clientRow.primaryContactName).trim()) ||
    null;
  return {
    ...order,
    clientCode: clientRow.clientCode ?? null,
    clientCompanyName: clientRow.companyName ?? null,
    clientEmail: clientRow.email ?? null,
    clientPhone: clientRow.phone ?? null,
    clientContactName: nameFromContact,
  };
}

function enrichOrderRowWithManagedClientFields(order, managedClientRow) {
  if (!order) return null;
  if (!managedClientRow) return { ...order };
  return {
    ...order,
    ...resolveManagedClientOrderListDisplay(managedClientRow),
  };
}

async function getListStyleOrderById(orderIdInput) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) return null;
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) return null;
    let row = order;
    if (order.managedClientId) {
      const mc = await paManagedClientRepo.findById(client, order.managedClientId);
      if (mc) row = enrichOrderRowWithManagedClientFields(order, mc);
    } else if (order.clientId) {
      const c = await clientRepo.findById(client, order.clientId);
      if (c) row = enrichOrderRowWithClientFields(order, c);
    }
    const services = await orderServiceRepo.listByOrderId(client, orderId);
    return mapOrderToListApiResponse(row, services);
  } finally {
    client.release();
  }
}

function normalizeOrderSearchOrderType(value) {
  if (value == null || String(value).trim() === '') return null;
  const s = String(value).trim().toLowerCase().replace(/_/g, '-');
  if (s === 'one-off' || s === 'oneoff') return 'One-Off';
  if (s === 'ongoing') return 'Ongoing';
  return null;
}

function normalizeOrderSearchStatus(value) {
  if (value == null || String(value).trim() === '') return null;
  const s = String(value).trim().toLowerCase().replace(/\s+/g, '_');
  if (s === 'in_progress' || s === 'inprogress') return 'in_progress';
  if (s === 'not_started' || s === 'notstarted') return 'not_started';
  if (s === 'completed') return 'completed';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return null;
}

function buildOrderSearchRepoFilters(raw = {}) {
  const filters = {};
  const orderType = normalizeOrderSearchOrderType(raw.orderType ?? raw.order_type);
  if (orderType) filters.orderType = orderType;
  const status = normalizeOrderSearchStatus(raw.status);
  if (status) filters.status = status;
  const assignedRaw = raw.assignedTo ?? raw.assigned_to ?? raw.assignedToUserId;
  if (assignedRaw != null && String(assignedRaw).trim() !== '') {
    const n =
      typeof assignedRaw === 'number' ? assignedRaw : parseInt(String(assignedRaw).trim(), 10);
    if (!Number.isNaN(n) && n > 0) filters.assignedToUserId = n;
  }
  return filters;
}

async function search(searchTerm, rawFilters = {}, pagination = {}) {
  const filters = buildOrderSearchRepoFilters(rawFilters);
  const client = await pool.connect();
  try {
    const result = await orderRepo.search(client, searchTerm, filters, pagination);
    const orderIds = result.rows.map((r) => r.id);
    const allServices = await orderServiceRepo.listByOrderIds(client, orderIds);
    const byOrder = groupServicesByOrderId(allServices);
    const rowsWithAml = await orderAmlComplianceService.enrichOrdersWithAmlListStatus(
      client,
      result.rows,
      byOrder
    );
    return {
      orders: rowsWithAml.map((o) => mapOrderToListApiResponse(o, byOrder.get(idKey(o.id)) || [])),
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

async function list(filters = {}, pagination = {}) {
  const client = await pool.connect();
  try {
    const result = await orderRepo.listByFilters(client, filters, pagination);
    const orderIds = result.rows.map((r) => r.id);
    const allServices = await orderServiceRepo.listByOrderIds(client, orderIds);
    const byOrder = groupServicesByOrderId(allServices);
    const rowsWithAml = await orderAmlComplianceService.enrichOrdersWithAmlListStatus(
      client,
      result.rows,
      byOrder
    );
    return {
      orders: rowsWithAml.map((o) => mapOrderToListApiResponse(o, byOrder.get(idKey(o.id)) || [])),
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

/** Email campaigns: same filters/pagination as `list`, but slim fixed payload per order. */
async function listForEmailCampaignSearch(filters = {}, pagination = {}) {
  const client = await pool.connect();
  try {
    const result = await orderRepo.listByFilters(client, filters, pagination);
    const orderIds = result.rows.map((r) => r.id);
    const allServices = await orderServiceRepo.listByOrderIds(client, orderIds);
    const byOrder = groupServicesByOrderId(allServices);
    return {
      orders: result.rows.map((o) =>
        mapOrderToEmailCampaignSearchResponse(o, byOrder.get(idKey(o.id)) || [])
      ),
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

async function listByClientId(clientId) {
  const client = await pool.connect();
  try {
    const rows = await orderRepo.listByClientId(client, clientId);
    const orderIds = rows.map((r) => r.id);
    const allServices = await orderServiceRepo.listByOrderIds(client, orderIds);
    const byOrder = groupServicesByOrderId(allServices);
    const rowsWithAml = await orderAmlComplianceService.enrichOrdersWithAmlListStatus(
      client,
      rows,
      byOrder
    );
    return rowsWithAml.map((o) => mapOrderToApiResponse(o, byOrder.get(idKey(o.id)) || []));
  } finally {
    client.release();
  }
}

/**
 * Move order to another client; relink tasks with this order_id; log task_activities_client on both clients.
 */
async function transferOrderToClient(
  orderIdInput,
  toClientIdInput,
  performedByUserId,
  options = {}
) {
  const orderId = normalizeId(orderIdInput);
  const toClientId = normalizeId(toClientIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a number');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!toClientId || !isValidId(toClientId)) {
    const err = new Error('client_id (transfer target) is required and must be a number');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const note =
    options.note != null && String(options.note).trim() ? String(options.note).trim() : null;

  const dbClient = await pool.connect();
  try {
    await dbClient.query('BEGIN');

    const locked = await dbClient.query(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId]);
    const row = locked.rows[0];
    if (!row) {
      await dbClient.query('ROLLBACK');
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const existing = orderRepo.toRow(row);
    const fromClientId = existing.clientId != null ? normalizeId(existing.clientId) : null;

    if (fromClientId === toClientId) {
      await dbClient.query('ROLLBACK');
      const err = new Error('Order already belongs to this client');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const toClient = await clientRepo.findById(dbClient, toClientId);
    if (!toClient) {
      await dbClient.query('ROLLBACK');
      const err = new Error('Target client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const fromClient =
      fromClientId != null ? await clientRepo.findById(dbClient, fromClientId) : null;

    const updated = await orderRepo.updateClientIdForOrder(dbClient, orderId, toClientId);
    if (!updated) {
      await dbClient.query('ROLLBACK');
      const err = new Error('Order transfer failed');
      err.statusCode = constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
      throw err;
    }

    const tasksRelinked = await taskRepo.relinkTasksForOrderToClient(dbClient, orderId, toClientId);

    const orderCode = existing.orderCode ?? null;
    const toLabel = toClient.clientCode || String(toClientId);
    const fromLabel =
      fromClient?.clientCode || (fromClientId != null ? String(fromClientId) : null);

    if (fromClientId != null) {
      await clientActivityService.logClientActivity(
        fromClientId,
        {
          activityType: 'order_transferred_out',
          itemKind: 'system',
          referenceCode: orderCode || 'System',
          title: 'Order transferred to another client',
          description:
            note ||
            (orderCode
              ? `Order ${orderCode} was moved to client ${toLabel}.`
              : `Order #${orderId} was moved to client ${toLabel}.`),
          performedBy: performedByUserId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: 'COMPLETED',
          metadata: {
            orderId,
            orderCode,
            toClientId,
            toClientCode: toClient.clientCode ?? null,
          },
        },
        dbClient
      );
    }

    await clientActivityService.logClientActivity(
      toClientId,
      {
        activityType: 'order_transferred_in',
        itemKind: 'system',
        referenceCode: orderCode || 'System',
        title: 'Order received from transfer',
        description:
          note ||
          (orderCode
            ? fromLabel
              ? `Order ${orderCode} transferred from client ${fromLabel}.`
              : `Order ${orderCode} assigned to this client.`
            : fromClientId != null
              ? `Order #${orderId} transferred from client ${fromLabel}.`
              : `Order #${orderId} assigned to this client.`),
        performedBy: performedByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        metadata: {
          orderId,
          orderCode,
          fromClientId: fromClientId ?? null,
          fromClientCode: fromClient?.clientCode ?? null,
        },
      },
      dbClient
    );

    await dbClient.query('COMMIT');

    const transferredServices = await orderServiceRepo.listByOrderIds(dbClient, [orderId]);
    return {
      order: mapOrderToApiResponse(updated, transferredServices),
      fromClientId: fromClientId ?? null,
      toClientId,
      tasksRelinked,
    };
  } catch (err) {
    await dbClient.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    dbClient.release();
  }
}

async function getServices(orderId) {
  const client = await pool.connect();
  try {
    const rows = await orderServiceRepo.listByOrderId(client, orderId);
    const activeOnly = (rows || []).filter((s) => s && s.isActive !== false);
    return activeOnly.map(mapEmbeddedOrderService).filter(Boolean);
  } finally {
    client.release();
  }
}

async function addServicesToOrder(orderId, subServiceIds, performedByUserId) {
  const { addServicesToOrderBySubServiceIds } = require('../order-form-requests/order-form-request.service');
  return addServicesToOrderBySubServiceIds(orderId, subServiceIds, performedByUserId);
}

async function getOrderAmlSummary(orderId, options = {}) {
  return orderAmlComplianceService.getOrderAmlSummary(orderId, options);
}

async function getOrderAmlComplianceState(orderId) {
  return orderAmlComplianceService.getOrderAmlComplianceState(orderId);
}

async function listAvailableSubServicesForOrder(orderIdInput) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a valid UUID');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const lines = await orderServiceRepo.listByOrderId(client, orderId);
    const activeServiceKeys = lines
      .filter((line) => line && line.isActive !== false && line.status !== 'cancelled')
      .map((line) => line.serviceKey);

    const templateLabelsByKey = await serviceStageTemplateRepo.listActiveServiceKeyLabels(client);
    const allSubServices = await dropdownService.getAllSubServices();
    const subServices = filterSubServicesExcludingServiceKeys(
      allSubServices,
      activeServiceKeys,
      templateLabelsByKey
    );

    return { sub_services: subServices };
  } finally {
    client.release();
  }
}

async function getServiceStages(serviceId) {
  const client = await pool.connect();
  try {
    const service = await orderServiceRepo.findById(client, serviceId);
    if (!service) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (service.isActive === false) {
      const err = new Error('Order service is not active');
      err.statusCode = 404;
      throw err;
    }
    const rows = await orderServiceStageRepo.listByOrderServiceId(client, serviceId);
    const stages = await listOrderServiceStagesForApi(client, serviceId, service);
    const templateId = await resolveOrderServiceTemplateId(client, service, rows);
    let menus = [];
    if (templateId) {
      const menuRows = await serviceStageTemplateRepo.listActionMenus(client, templateId);
      menus = formatMenusForApiResponse(menuRows, {
        stages,
        serviceKey: service.serviceKey ?? null,
      });
    }
    return { stages, menus };
  } finally {
    client.release();
  }
}

/** Optional department/team ref on assign payload (maps to order_services.department_id or team_id). */
function parseDepartmentRefUpdateFromAssignOptions(options) {
  if (!options || typeof options !== 'object') return { set: false, value: null };
  const keys = ['department_id', 'departmentId', 'team_id', 'teamId'];
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(options, k)) continue;
    const v = options[k];
    if (v === null || v === '' || v === false) return { set: true, value: null };
    const id = parseOptionalId(v);
    if (!id) {
      const err = new Error(`${k} must be a valid UUID or null`);
      err.statusCode = 400;
      throw err;
    }
    return { set: true, value: id };
  }
  return { set: false, value: null };
}

async function assignService(serviceId, assignedToUserId, assignedByUserId, options = {}) {
  const notifyAgent = options.notifyAgent === true;
  const departmentRefUpdate = parseDepartmentRefUpdateFromAssignOptions(options);
  const client = await pool.connect();
  let assignmentNotification = null;
  try {
    await client.query('BEGIN');
    const service = await orderServiceRepo.findById(client, serviceId);
    if (!service) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (departmentRefUpdate.set && departmentRefUpdate.value != null) {
      const deptRows = await departmentRepo.findByIds(client, [departmentRefUpdate.value]);
      if (!deptRows.length) {
        const err = new Error('Department not found');
        err.statusCode = 404;
        throw err;
      }
    }
    const updatedRow = await orderServiceRepo.updateAssignedUserAndDepartmentRef(
      client,
      serviceId,
      assignedToUserId,
      departmentRefUpdate
    );
    await orderServiceAssignmentRepo.create(client, {
      orderServiceId: serviceId,
      assignedToUserId,
      assignedBy: assignedByUserId ?? null,
    });
    await orderServiceStageEventRepo.create(client, {
      orderServiceId: serviceId,
      action: 'assign',
      note: 'Service reassigned',
      metadata: {
        assignedToUserId,
        notifyAgent,
        ...(departmentRefUpdate.set ? { department_ref_id: departmentRefUpdate.value } : {}),
      },
      performedByUserId: assignedByUserId ?? null,
    });

    if (notifyAgent && assignedToUserId) {
      assignmentNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: assignedByUserId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'order_service',
        entityId: serviceId,
        title: 'Order service assigned',
        message: `Service "${service.serviceName || 'Order service'}" assigned to you.`,
        metadata: {
          orderId: service.orderId ?? null,
          orderServiceId: serviceId,
          serviceKey: service.serviceKey ?? null,
          serviceName: service.serviceName ?? null,
        },
        uniqueKey: `assignment_order_service_${serviceId}_user_${assignedToUserId}_${Date.now()}`,
      });
    }

    await client.query('COMMIT');
    if (assignmentNotification && assignedToUserId) {
      notificationSocket.emitNewNotification(assignedToUserId, {
        id: assignmentNotification.id,
        title: assignmentNotification.title,
        message: assignmentNotification.message,
      });
      notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
    }
    return orderServiceRepo.toRow(updatedRow);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function recomputeOrderStatus(client, orderId, opts = {}) {
  return orderServiceCompletionService.recomputeOrderStatusFromServices(client, orderId, opts);
}

/** Templates may use plain `request_missing_info` or formation-specific keys like `request_missing_info_company`, `request_missing_info_uk_formation`. */
const REQUEST_MISSING_INFO_STAGE_PREFIX = 'request_missing_info';

function isRequestMissingInfoStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim() : '';
  if (!k) return false;
  if (k === REQUEST_MISSING_INFO_STAGE_PREFIX) return true;
  return k.startsWith(`${REQUEST_MISSING_INFO_STAGE_PREFIX}_`);
}

/** Matches legacy `company_re_lodge` and keys like `company_relodge_company`, `branch_relodge_branch_formation`, `b10_relodged_express_formation`. */
function isRelodgeClusterStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim().toLowerCase() : '';
  if (!k) return false;
  return k.includes('re_lodge') || k.includes('relodge');
}

/** Matches `returned_cro` and formation-specific keys like `returned_cro_company`, `returned_cro_branch_formation`. */
function isReturnedCroClusterStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim().toLowerCase() : '';
  if (!k) return false;
  return k.includes('returned_cro');
}

/** Additional one-off returned stages without `returned_cro` in the key (e.g. `returned_section_137_bond_aos`). */
function isAdditionalOneOffReturnedStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim().toLowerCase() : '';
  if (!k) return false;
  return k.startsWith('returned_') && k.endsWith('_aos');
}

function isReturnedRelodgeClusterStageKey(stageKey) {
  return isRelodgeClusterStageKey(stageKey) || isReturnedApplicationStageKey(stageKey);
}

async function findAdditionalOneOffReturnedCroStage(
  client,
  orderServiceId,
  serviceKey,
  hints = {}
) {
  const sid = normalizeId(orderServiceId);
  const sk = normalizeStageKeyForMatch(serviceKey);

  const stageIdHint = hints.stageId != null ? normalizeId(hints.stageId) : null;
  if (isValidId(stageIdHint)) {
    const hinted = await orderServiceStageRepo.findById(client, stageIdHint);
    if (
      hinted &&
      sameId(hinted.orderServiceId, sid) &&
      isReturnedApplicationStageKey(hinted.stageKey)
    ) {
      return hinted;
    }
  }

  const stageKeyHint =
    hints.stageKey != null && String(hints.stageKey).trim()
      ? String(hints.stageKey).trim()
      : null;
  if (stageKeyHint) {
    const direct = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      sid,
      stageKeyHint
    );
    if (direct && isReturnedApplicationStageKey(direct.stageKey)) return direct;

    const runtimeRows = await orderServiceStageRepo.listByOrderServiceId(client, sid);
    const resolvedKey = resolveRuntimeStageKeyForActionMenu(stageKeyHint, sk, runtimeRows);
    if (resolvedKey && resolvedKey !== stageKeyHint) {
      const resolved = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
        client,
        sid,
        resolvedKey
      );
      if (resolved && isReturnedApplicationStageKey(resolved.stageKey)) return resolved;
    }
  }

  for (const key of [`returned_cro_${sk}`, `returned_${sk}`, 'returned_cro', 'returned']) {
    const row = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(client, sid, key);
    if (row && isReturnedApplicationStageKey(row.stageKey)) return row;
  }

  const runtimeRows = await orderServiceStageRepo.listByOrderServiceId(client, sid);
  const service = await orderServiceRepo.findById(client, sid);
  const templateId = service
    ? await resolveOrderServiceTemplateId(client, service, runtimeRows)
    : null;
  if (templateId) {
    const menuRows = await serviceStageTemplateRepo.listActionMenus(client, templateId);
    const returnedMenu = menuRows.find((m) => {
      const actionKey = normalizeStageKeyForMatch(m.actionKey);
      const menuStageKey = normalizeStageKeyForMatch(m.stageKey);
      return (
        actionKey === 'returned' ||
        actionKey === 'returned_cro' ||
        menuStageKey === 'returned' ||
        menuStageKey === 'returned_cro' ||
        menuStageKey.includes('returned')
      );
    });
    if (returnedMenu?.stageKey) {
      const resolvedKey = resolveRuntimeStageKeyForActionMenu(
        returnedMenu.stageKey,
        sk,
        runtimeRows
      );
      if (resolvedKey) {
        const fromMenu = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
          client,
          sid,
          resolvedKey
        );
        if (fromMenu && isReturnedApplicationStageKey(fromMenu.stageKey)) return fromMenu;
      }
    }
  }

  const prefixRows = await orderServiceStageRepo.listByOrderServiceIdAndStageKeyPrefix(
    client,
    sid,
    'returned'
  );
  const fromPrefix = pickBestReturnedApplicationStageRow(prefixRows, sk);
  if (fromPrefix) return fromPrefix;

  return pickBestReturnedApplicationStageRow(runtimeRows, sk);
}

/** Additional one-off late-filing payment stages (`late_fee_link_sent_*`, `late_payment_link_sent_*`). */
function isLateFeeLinkSentStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim().toLowerCase() : '';
  if (!k) return false;
  return k.includes('late_fee_link_sent') || k.includes('late_payment_link_sent');
}

function additionalOneOffAosSupportsLateFeeLinkEmail(serviceKey) {
  const k = String(serviceKey || '')
    .trim()
    .toLowerCase();
  return k === 'first_annual_return_filing_aos' || k === 'full_annual_return_filing_aos';
}

function candidateLateFeeLinkSentStageKeys(serviceKey) {
  const sk = String(serviceKey || '')
    .trim()
    .toLowerCase();
  return [`late_fee_link_sent_${sk}`, `late_payment_link_sent_${sk}`];
}

async function findAdditionalOneOffLateFeeLinkSentStage(client, orderServiceId, serviceKey) {
  const sid = normalizeId(orderServiceId);
  for (const key of candidateLateFeeLinkSentStageKeys(serviceKey)) {
    const row = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(client, sid, key);
    if (row) return row;
  }
  const rows = await orderServiceStageRepo.listByOrderServiceId(client, sid);
  return rows.find((r) => isLateFeeLinkSentStageKey(r.stageKey)) || null;
}

/** Companion stage revealed when late fee link is sent (`payment_received_*`). */
function isPaymentReceivedStageKey(stageKey) {
  const k = stageKey != null ? String(stageKey).trim().toLowerCase() : '';
  if (!k) return false;
  return k.includes('payment_received');
}

function candidatePaymentReceivedStageKeys(serviceKey) {
  const sk = String(serviceKey || '')
    .trim()
    .toLowerCase();
  return [`payment_received_${sk}`];
}

async function findAdditionalOneOffPaymentReceivedStage(client, orderServiceId, serviceKey) {
  const sid = normalizeId(orderServiceId);
  for (const key of candidatePaymentReceivedStageKeys(serviceKey)) {
    const row = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(client, sid, key);
    if (row) return row;
  }
  const rows = await orderServiceStageRepo.listByOrderServiceId(client, sid);
  return rows.find((r) => isPaymentReceivedStageKey(r.stageKey)) || null;
}

/** Stage keys to reveal when late fee link email API runs (late fee active + payment received visible). */
async function additionalOneOffLateFeeClusterStageKeysToShow(
  client,
  orderServiceId,
  serviceKey,
  lateFeeStageKey
) {
  const keys = [];
  if (lateFeeStageKey) keys.push(String(lateFeeStageKey).trim());
  const paymentReceivedStage = await findAdditionalOneOffPaymentReceivedStage(
    client,
    orderServiceId,
    serviceKey
  );
  if (paymentReceivedStage?.stageKey) {
    keys.push(String(paymentReceivedStage.stageKey).trim());
  }
  return [...new Set(keys.filter(Boolean))];
}

/** Stage keys to reveal when a returned-application email activates the returned CRO stage. */
async function additionalOneOffReturnedClusterStageKeysToShow(
  client,
  orderServiceId,
  returnedStageKey
) {
  const keys = new Set();
  if (returnedStageKey) keys.add(String(returnedStageKey).trim());
  const rows = await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);
  for (const row of rows) {
    const sk = row.stageKey != null ? String(row.stageKey).trim() : '';
    if (sk && isReturnedRelodgeClusterStageKey(sk)) keys.add(sk);
  }
  return [...keys];
}

function croReturnReasonDisplay(reasonInternal) {
  if (reasonInternal === 'ppsn_ipn_discrepancy') return 'PPSN/IPN Discrepancy';
  if (reasonInternal === 'client') return 'Client';
  return null;
}

/** Infer PPSN/IPN discrepancy from free-text details (e.g. "PPS number Missing" does not contain "ppsn"). */
function detailsSuggestPpsnIpnDiscrepancy(detailsText) {
  const d = String(detailsText || '').toLowerCase();
  if (!d) return false;
  if (d.includes('ppsn') || d.includes('ipn')) return true;
  if (d.includes('pps number') || d.includes('ppsn/ipn')) return true;
  if (/\bpps\b/.test(d)) return true;
  return false;
}

async function logReturnedCroCompletedClientActivity(
  client,
  service,
  stage,
  note,
  metadata,
  performedByUserId
) {
  const stageKey = String(stage?.stageKey || '')
    .trim()
    .toLowerCase();
  if (!stageKey.includes('returned')) return;

  const orderRow = await orderRepo.findById(client, service.orderId);
  const clientId =
    orderRow && orderRow.clientId != null && !Number.isNaN(normalizeId(orderRow.clientId))
      ? normalizeId(orderRow.clientId)
      : null;
  if (!clientId) return;

  const companyIncorporatedStage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
    client,
    service.id,
    COMPANY_INCORPORATED_STAGE_KEY
  );
  const fromStageName =
    companyIncorporatedStage?.stageName && String(companyIncorporatedStage.stageName).trim()
      ? String(companyIncorporatedStage.stageName).trim()
      : 'Company Incorporated';
  const toStageName =
    stage?.stageName && String(stage.stageName).trim()
      ? String(stage.stageName).trim()
      : 'Returned (CRO)';

  const orderIdNum = normalizeId(service.orderId);
  const orderCode =
    orderRow?.orderCode != null && String(orderRow.orderCode).trim()
      ? String(orderRow.orderCode).trim()
      : null;
  const orderLabel = orderCode || `Order #${orderIdNum}`;
  const svcName =
    service.serviceName != null && String(service.serviceName).trim()
      ? String(service.serviceName).trim()
      : 'Order service';

  const meta =
    metadata != null && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
  const reasonInternal = normalizeCroReturnReason(
    meta.return_reason ?? meta.returnReason ?? meta.reason ?? null
  );
  let reasonResolved = reasonInternal;
  let detailsRaw =
    note != null && String(note).trim() !== ''
      ? String(note).trim()
      : meta.details != null && String(meta.details).trim() !== ''
        ? String(meta.details).trim()
        : '';
  if (!detailsRaw) {
    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      normalizeId(service.orderId),
      normalizeId(service.id)
    );
    detailsRaw =
      latestNote?.note != null && String(latestNote.note).trim() !== ''
        ? String(latestNote.note).trim()
        : 'Not provided';
  }
  if (!reasonResolved && detailsSuggestPpsnIpnDiscrepancy(detailsRaw)) {
    reasonResolved = 'ppsn_ipn_discrepancy';
  }
  const reasonLabel = croReturnReasonDisplay(reasonResolved) || 'Not specified';

  const description = `# ${orderLabel} | Service Name : ${svcName} | Stage updated: ${fromStageName} → ${toStageName}

Return Reason: ${reasonLabel}
Details: ${detailsRaw}`;

  await clientActivityService.logClientActivity(
    clientId,
    {
      activityType: 'order_service_stage_update',
      itemKind: 'system',
      referenceCode: orderCode || `Order #${orderIdNum}`,
      title: 'Stage updated',
      description,
      performedBy: performedByUserId ?? null,
      activityTag: 'INTERNAL',
      activityStatus: 'COMPLETED',
      oldValue: fromStageName,
      newValue: toStageName,
      metadata: {
        orderId: orderIdNum,
        orderCode,
        orderServiceId: normalizeId(service.id),
        serviceName: service.serviceName ?? null,
        serviceKey: service.serviceKey ?? null,
        stageId: stage?.id ?? null,
        stageKey: stage?.stageKey ?? null,
        stageName: stage?.stageName ?? null,
        returnReason: reasonResolved ? croReturnReasonForResponse(reasonResolved) : null,
        details: detailsRaw,
      },
    },
    client
  );
}

/**
 * When certain stages become active, set `is_shown` on the related stage row(s) for this order service.
 * — Relodge / returned clusters: activating a relodge, `returned_cro_*`, or `returned_*_aos` stage shows every
 *   stage row on this order service whose key falls in that cluster (same behaviour as the old fixed pair).
 * — `request_missing_info` or `request_missing_info_*`: show that stage row (matches DB stage_key per formation template).
 */
async function applyActiveStageIsShownRules(client, orderServiceId, activatedStageKey) {
  const key = activatedStageKey != null ? String(activatedStageKey).trim() : '';
  if (!key) return;

  const keysToShow = [];
  if (isReturnedRelodgeClusterStageKey(key)) {
    const rows = await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);
    for (const row of rows) {
      const sk = row.stageKey != null ? String(row.stageKey).trim() : '';
      if (!sk) continue;
      if (isReturnedRelodgeClusterStageKey(sk)) {
        keysToShow.push(sk);
      }
    }
  }
  if (isRequestMissingInfoStageKey(key)) {
    keysToShow.push(key);
  }
  if (isLateFeeLinkSentStageKey(key)) {
    keysToShow.push(key);
    const rows = await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);
    for (const row of rows) {
      const sk = row.stageKey != null ? String(row.stageKey).trim() : '';
      if (sk && isPaymentReceivedStageKey(sk)) {
        keysToShow.push(sk);
      }
    }
  }
  const orderService = await orderServiceRepo.findById(client, orderServiceId);
  if (isVsoServiceKey(orderService?.serviceKey)) {
    const vsoRows = await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);
    if (shouldShowReappliedLonoForStages(vsoRows)) {
      keysToShow.push(REAPPLIED_LONO_STAGE_KEY);
    }
  }
  if (!keysToShow.length) return;

  await orderServiceStageRepo.setIsShownTrueForStageKeys(client, orderServiceId, [
    ...new Set(keysToShow),
  ]);
}

/**
 * Sets the given order_service_stages row to active (same rules as activateOrderServiceStage).
 * Caller owns the transaction (BEGIN/COMMIT/ROLLBACK).
 */
async function activateOrderServiceStageInTransaction(
  client,
  serviceId,
  stageId,
  performedByUserId
) {
  const service = await orderServiceRepo.findById(client, serviceId);
  if (!service) {
    const err = new Error('Order service not found');
    err.statusCode = 404;
    throw err;
  }
  if (service.isActive === false) {
    const err = new Error('Order service is not active');
    err.statusCode = 404;
    throw err;
  }
  const stage = await orderServiceStageRepo.findById(client, stageId);
  if (!stage || !sameId(stage.orderServiceId, serviceId)) {
    const err = new Error('Stage not found for order service');
    err.statusCode = 404;
    throw err;
  }

  const previousActive = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);

  if (stage.status === 'cancelled') {
    const err = new Error('Cannot activate a cancelled stage');
    err.statusCode = 400;
    throw err;
  }

  const demoteMode = stage.status === 'completed' ? 'pending' : 'completed';
  await orderServiceStageRepo.demoteOtherActiveStages(client, serviceId, stageId, {
    demoteActiveTo: demoteMode,
    completedBy: demoteMode === 'completed' ? (performedByUserId ?? null) : null,
  });

  if (stage.status === 'active') {
    // no-op beyond demotion of stray duplicate actives
  } else if (stage.status === 'pending') {
    await orderServiceStageRepo.markActive(client, stageId);
  } else if (stage.status === 'completed') {
    await orderServiceStageRepo.reopenCompletedToActive(client, stageId);
  } else if (stage.status === 'skipped') {
    await orderServiceStageRepo.markPending(client, stageId);
    await orderServiceStageRepo.markActive(client, stageId);
  } else {
    const err = new Error(`Cannot activate stage from status "${stage.status}"`);
    err.statusCode = 400;
    throw err;
  }

  const activeForRepair = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);
  if (activeForRepair?.sequenceNo != null) {
    await orderServiceStageRepo.completePendingStagesBeforeSequence(
      client,
      serviceId,
      activeForRepair.sequenceNo,
      performedByUserId ?? null
    );
  }

  await orderServiceRepo.updateCurrentStage(client, serviceId, stageId);
  await orderServiceRepo.updateStatus(client, serviceId, 'active');

  const activeAfter = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);
  await orderServiceRepo.updateCurrentStage(client, serviceId, activeAfter?.id ?? null);

  await orderServiceStageEventRepo.create(client, {
    orderServiceId: serviceId,
    fromStageId: previousActive?.id ?? null,
    toStageId: stageId,
    action: 'set_active',
    note: 'Stage status set to active',
    metadata: { previousActiveStageId: previousActive?.id ?? null },
    performedByUserId: performedByUserId ?? null,
  });

  await recomputeOrderStatus(client, service.orderId, { performedByUserId });

  const activatedStageKey = activeAfter?.stageKey ?? stage.stageKey;
  await maybeProvisionStandaloneSection137PortfolioOnJobCompleted(
    client,
    serviceId,
    activatedStageKey
  );
  await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, serviceId, activatedStageKey);

  await applyActiveStageIsShownRules(client, serviceId, stage.stageKey);

  const orderRow = await orderRepo.findById(client, service.orderId);
  const clientId =
    orderRow && orderRow.clientId != null && !Number.isNaN(normalizeId(orderRow.clientId))
      ? normalizeId(orderRow.clientId)
      : null;
  if (clientId) {
    const orderIdNum = normalizeId(service.orderId);
    const orderCode =
      orderRow.orderCode != null && String(orderRow.orderCode).trim()
        ? String(orderRow.orderCode).trim()
        : null;
    const orderLabel = orderCode || `Order #${orderIdNum}`;
    const svcName =
      service.serviceName != null && String(service.serviceName).trim()
        ? String(service.serviceName).trim()
        : 'Order service';
    const sameStageStillActive =
      previousActive != null && normalizeId(previousActive.id) === normalizeId(stageId);
    let stageLine;
    if (!previousActive) {
      stageLine = `Stage updated: — → ${stage.stageName}`;
    } else if (sameStageStillActive) {
      stageLine = `Stage updated: ${stage.stageName} → ${stage.stageName} (still active)`;
    } else {
      stageLine = `Stage updated: ${previousActive.stageName} → ${stage.stageName}`;
    }
    const description = `# ${orderLabel} | Service Name : ${svcName} | ${stageLine}`;

    if (!isReturnedCroClusterStageKey(stage.stageKey)) {
      await clientActivityService.logClientActivity(
        clientId,
        {
          activityType: 'order_service_stage_update',
          itemKind: 'system',
          referenceCode: orderCode || `Order #${orderIdNum}`,
          title: 'Stage updated',
          description,
          performedBy: performedByUserId ?? null,
          activityTag: 'INTERNAL',
          activityStatus: 'COMPLETED',
          oldValue: !previousActive ? '—' : previousActive.stageName,
          newValue: sameStageStillActive ? `${stage.stageName} (still active)` : stage.stageName,
          metadata: {
            orderId: orderIdNum,
            orderCode,
            orderServiceId: normalizeId(serviceId),
            serviceName: service.serviceName ?? null,
            serviceKey: service.serviceKey ?? null,
            previousStageId: previousActive?.id ?? null,
            previousStageName: previousActive?.stageName ?? null,
            previousStageStatus: previousActive?.status ?? null,
            newStageId: stageId,
            newStageName: stage.stageName ?? null,
            newStageKey: stage.stageKey ?? null,
            stageStatusBefore: stage.status,
            eventAction: 'set_active',
          },
        },
        client
      );
    }
    await logReturnedCroCompletedClientActivity(
      client,
      service,
      stage,
      null,
      null,
      performedByUserId
    );
  }
}

async function activateOrderServiceStage(serviceId, stageId, performedByUserId) {
  const client = await pool.connect();
  let automationPayload = null;
  try {
    await client.query('BEGIN');
    const before = await orderServiceStageRepo.findById(client, stageId);
    const wasActiveBefore = before?.status === 'active';
    await activateOrderServiceStageInTransaction(client, serviceId, stageId, performedByUserId);
    const after = await orderServiceStageRepo.findById(client, stageId);
    if (after?.status === 'active' && !wasActiveBefore) {
      automationPayload = {
        orderServiceId: serviceId,
        orderServiceStageId: stageId,
        performedByUserId: performedByUserId ?? null,
      };
    }
    await client.query('COMMIT');
    if (automationPayload) {
      taskAutomationService.scheduleStageChangeAutomation(automationPayload);
    }
    const service = await orderServiceRepo.findById(client, serviceId);
    const stages = await listOrderServiceStagesForApi(client, serviceId, service);
    return {
      service,
      stages,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function applyStageAction(serviceId, stageId, action, note, metadata, performedByUserId) {
  const client = await pool.connect();
  /** After COMMIT: run task automation for newly activated stage (advance/skip/reopen paths). */
  let automationAfterCommit = null;
  try {
    await client.query('BEGIN');
    const service = await orderServiceRepo.findById(client, serviceId);
    if (!service) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    const stage = await orderServiceStageRepo.findById(client, stageId);
    if (!stage || stage.orderServiceId !== serviceId) {
      const err = new Error('Stage not found for order service');
      err.statusCode = 404;
      throw err;
    }
    const activeStage = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);
    if (!activeStage || activeStage.id !== stageId) {
      const err = new Error('Only active stage can be transitioned');
      err.statusCode = 400;
      throw err;
    }
    if (!['advance', 'reject', 'skip', 'reopen'].includes(action)) {
      const err = new Error('Unsupported action. Allowed: advance, reject, skip, reopen');
      err.statusCode = 400;
      throw err;
    }

    let templateId = service.templateId ?? null;
    if (!templateId && stage.stageTemplateId) {
      const tmplStepRes = await client.query(
        `SELECT template_id FROM service_stage_template_steps WHERE id = $1 LIMIT 1`,
        [stage.stageTemplateId]
      );
      templateId = tmplStepRes.rows[0]?.template_id ?? null;
    }
    const allowedNextStageKeys = templateId
      ? await serviceStageTemplateRepo.listAllowedTransitions(
          client,
          templateId,
          stage.stageKey,
          action
        )
      : [];

    if (action !== 'reopen' && allowedNextStageKeys.length === 0) {
      if (action === 'advance') {
        await orderServiceStageRepo.markCompleted(client, stageId, performedByUserId ?? null);
        await orderServiceRepo.updateStatus(client, serviceId, 'completed');
        await orderServiceRepo.updateCurrentStage(client, serviceId, null);
        await orderServiceStageEventRepo.create(client, {
          orderServiceId: serviceId,
          fromStageId: stageId,
          toStageId: null,
          action,
          note: note ?? 'Terminal stage completed',
          metadata: metadata ?? null,
          performedByUserId: performedByUserId ?? null,
        });
        await scheduleCommissionSync(client, serviceId, { voidLine: false });
      } else {
        const err = new Error('Transition is not allowed');
        err.statusCode = 400;
        throw err;
      }
    } else {
      let targetStage = null;
      for (const stageKey of allowedNextStageKeys) {
        if (action === 'reopen') {
          targetStage = await orderServiceStageRepo.findLastCompletedByStageKey(
            client,
            serviceId,
            stageKey
          );
        } else {
          targetStage = await orderServiceStageRepo.findPendingByStageKey(
            client,
            serviceId,
            stageKey
          );
        }
        if (targetStage) break;
      }
      if (!targetStage) {
        const err = new Error('No resolvable target stage for transition');
        err.statusCode = 400;
        throw err;
      }

      if (action === 'skip') {
        await orderServiceStageRepo.markSkipped(client, stageId, performedByUserId ?? null);
      } else {
        await orderServiceStageRepo.markCompleted(client, stageId, performedByUserId ?? null);
      }

      let activated = null;
      if (action === 'reopen') {
        await orderServiceStageRepo.markPending(client, stageId);
        activated = await orderServiceStageRepo.reopenCompletedToActive(client, targetStage.id);
      } else {
        activated = await orderServiceStageRepo.markActive(client, targetStage.id);
      }

      await orderServiceRepo.updateCurrentStage(client, serviceId, activated.id);
      await orderServiceRepo.updateStatus(client, serviceId, 'active');
      await logReturnedCroCompletedClientActivity(
        client,
        service,
        activated,
        note,
        metadata,
        performedByUserId
      );
      await applyActiveStageIsShownRules(client, serviceId, activated.stageKey);
      await orderServiceStageEventRepo.create(client, {
        orderServiceId: serviceId,
        fromStageId: stageId,
        toStageId: activated.id,
        action,
        note: note ?? null,
        metadata: metadata ?? null,
        performedByUserId: performedByUserId ?? null,
      });
      automationAfterCommit = {
        orderServiceId: serviceId,
        orderServiceStageId: activated.id,
        performedByUserId: performedByUserId ?? null,
      };
    }

    // Cache consistency safety: always repair current_stage_instance_id from actual active stage.
    const activeAfter = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);
    await orderServiceRepo.updateCurrentStage(client, serviceId, activeAfter?.id ?? null);

    if (activeAfter?.sequenceNo != null) {
      await orderServiceStageRepo.completePendingStagesBeforeSequence(
        client,
        serviceId,
        activeAfter.sequenceNo,
        performedByUserId ?? null
      );
    }

    if (activeAfter?.stageKey) {
      await maybeProvisionStandaloneSection137PortfolioOnJobCompleted(
        client,
        serviceId,
        activeAfter.stageKey
      );
    }

    await recomputeOrderStatus(client, service.orderId, { performedByUserId });
    await client.query('COMMIT');
    if (automationAfterCommit) {
      taskAutomationService.scheduleStageChangeAutomation(automationAfterCommit);
    }
    const serviceAfter = await orderServiceRepo.findById(client, serviceId);
    const stages = await listOrderServiceStagesForApi(client, serviceId, serviceAfter);
    return {
      service: serviceAfter,
      stages,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getOrderActivity(orderId) {
  const client = await pool.connect();
  try {
    return await orderServiceStageEventRepo.listByOrderId(client, orderId);
  } finally {
    client.release();
  }
}

function mapOrderStageEventToTimelineItem(ev) {
  if (!ev) return null;
  const meta =
    ev.metadata != null && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
      ? { ...ev.metadata }
      : {};
  const action = ev.action != null ? String(ev.action) : 'update';
  const createdAt = ev.createdAt ?? null;
  return {
    id: `order_stage_event:${ev.id}`,
    source: 'order_stage_event',
    clientId: null,
    activityType: 'order_service_stage',
    title: 'Order service stage',
    description: ev.note != null ? String(ev.note) : null,
    timestamp: createdAt,
    performedBy: ev.performedByUserId ?? null,
    userName: null,
    isInternal: true,
    createdAt,
    callDurationMinutes: null,
    activityTag: 'Internal',
    activityStatus: 'Completed',
    oldValue: null,
    newValue: null,
    metadata: {
      ...meta,
      orderServiceId: ev.orderServiceId ?? null,
      fromStageId: ev.fromStageId ?? null,
      toStageId: ev.toStageId ?? null,
      stageEventAction: action,
    },
    itemKind: 'system',
    referenceCode: null,
    dueAt: null,
    assignedToUserId: null,
    taskId: null,
    ui: {
      kind: 'system',
      referenceCode: null,
      dueAt: null,
      dueRelative: null,
      assignedToUserId: null,
      assignedToName: null,
      sentOn: createdAt,
      createdOn: createdAt,
      isPendingHighlight: false,
    },
  };
}

/**
 * Order Task & Activity timeline: client activities tagged with this order, tasks on this order,
 * and order-service stage events — same dateGroups shape as GET /clients/:id/activities.
 */
async function getOrderActivitiesForSection(orderId) {
  const oid = requireId(orderId, 'order_id');
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const [activityRows, taskDbRows, stageEvents] = await Promise.all([
      taskActivitiesClientRepo.listByOrderId(client, oid),
      taskRepo.listForOrderActivityTimeline(client, oid),
      orderServiceStageEventRepo.listByOrderId(client, oid),
    ]);
    const stageItems = stageEvents.map(mapOrderStageEventToTimelineItem).filter(Boolean);
    const mergedTasksAndActivities = clientActivityService.mergeAndSortTimeline(
      activityRows,
      taskDbRows
    );
    const merged = [...mergedTasksAndActivities, ...stageItems];
    merged.sort((a, b) => {
      const ta = new Date(a.createdAt || a.timestamp || 0).getTime();
      const tb = new Date(b.createdAt || b.timestamp || 0).getTime();
      return tb - ta;
    });
    return clientActivityService.groupActivitiesByDate(merged);
  } finally {
    client.release();
  }
}

const INCORPORATION_ADDITIONAL_INFO_SUBJECT =
  'Request for Additional Information – Company Incorporation';

const ONGOING_MISSING_INFO_EMAIL_SUBJECT = 'Request for Additional Information – Ongoing Service';

const ONGOING_RETURN_EMAIL_SUBJECT = 'Application Returned – Further Information Required';

/** CRO return / re-submission follow-up (see GET …/incorporation-cro-return-email). */
const INCORPORATION_CRO_RETURN_EMAIL_SUBJECT = 'Company Incorporation';
const CRO_RETURN_PPSN_IPN_CLIENT_NOTE_LINE = 'PPSN/IPN discrepancy';

const COMPANY_INCORPORATED_STAGE_KEY = 'company_incorporated';
const AML_RISK_LOW = 'low';
const AML_RISK_MEDIUM = 'medium';
const AML_RISK_HIGH = 'high';

function normalizeServiceTypeForOngoing(v) {
  return normalizeOrderServiceType(v) || '';
}

function addYearsIso(baseDateIso, years) {
  const d = new Date(baseDateIso);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString();
}

function detectAmlRiskBand(remoteClient) {
  const rc = remoteClient && typeof remoteClient === 'object' ? remoteClient : {};
  const lvlRaw =
    rc.riskLevel ??
    rc.risk_level ??
    rc.client?.riskLevel ??
    rc.client?.risk_level ??
    rc.risk?.level ??
    null;
  const lvl = String(lvlRaw || '')
    .trim()
    .toLowerCase();
  if (lvl.includes('high')) return AML_RISK_HIGH;
  if (lvl.includes('low')) return AML_RISK_LOW;
  if (lvl.includes('med')) return AML_RISK_MEDIUM;

  const scoreRaw =
    rc.riskScore ??
    rc.risk_score ??
    rc.client?.riskScore ??
    rc.client?.risk_score ??
    rc.risk?.score ??
    null;
  if (scoreRaw != null && scoreRaw !== '') {
    const s = String(scoreRaw).trim().toLowerCase();
    if (s === 'high' || s === 'h') return AML_RISK_HIGH;
    if (s === 'low' || s === 'l') return AML_RISK_LOW;
    if (s === 'medium' || s === 'med' || s === 'm') return AML_RISK_MEDIUM;
    const n = Number(s);
    if (Number.isFinite(n)) {
      if (n >= 70) return AML_RISK_HIGH;
      if (n <= 30) return AML_RISK_LOW;
      return AML_RISK_MEDIUM;
    }
  }
  return AML_RISK_MEDIUM;
}

async function runAmlAutoSyncOnCompanyIncorporated(client, { orderId, serviceId, updatedService }) {
  const orderRow = await orderRepo.findById(client, orderId);
  const clientId = orderRow?.clientId != null ? normalizeId(orderRow.clientId) : null;
  if (!clientId || !isValidId(clientId)) {
    return { triggered: false, reason: 'order_client_missing' };
  }

  const amlProfile = await amlProfileRepo.findByClientId(client, clientId);
  const extClientId =
    amlProfile?.externalClientId != null ? Number(amlProfile.externalClientId) : null;
  if (!extClientId || !Number.isFinite(extClientId)) {
    return { triggered: false, reason: 'aml_profile_or_external_client_missing' };
  }

  const services = await orderServiceRepo.listByOrderId(client, orderId);
  const hasOngoing = services.some((s) => {
    if (s?.isActive === false) return false;
    return isOngoingOrderServiceType(s?.serviceType);
  });

  const companyNumber =
    updatedService?.companyNo != null && String(updatedService.companyNo).trim() !== ''
      ? String(updatedService.companyNo).trim()
      : null;
  const incDate = updatedService?.dateOfIncorporation || null;

  const payload = {};
  if (companyNumber) payload.companyNumber = companyNumber;
  if (hasOngoing) {
    if (incDate) {
      const onboardDate = new Date(`${incDate}T00:00:00.000Z`).toISOString();
      const riskBand = detectAmlRiskBand(
        await withAmlRetry(() => amlService.getClient(extClientId), {
          label: 'order_company_incorporation_getClient',
          retries: 1,
        })
      );
      const years = riskBand === AML_RISK_HIGH ? 1 : riskBand === AML_RISK_LOW ? 5 : 3;
      const nextReviewDate = addYearsIso(onboardDate, years);
      payload.onboardDate = onboardDate;
      if (nextReviewDate) payload.nextReviewDate = nextReviewDate;
      payload.status = 'complete';
    } else {
      // Ongoing rules require incorporation date for onboarding/next review; still mark complete.
      payload.status = 'complete';
    }
  } else {
    payload.status = 'inactive';
  }

  await withAmlRetry(() => amlService.updateClient(extClientId, payload), {
    label: 'order_company_incorporation_updateClient',
    retries: 1,
  });

  return {
    triggered: true,
    external_client_id: extClientId,
    has_ongoing_services: hasOngoing,
    applied_status: payload.status || null,
    company_number_sent: companyNumber != null,
    onboard_date_sent: payload.onboardDate ?? null,
    next_review_date_sent: payload.nextReviewDate ?? null,
  };
}

/**
 * Accepts calendar date or ISO 8601 date-time. Returns YYYY-MM-DD (UTC calendar date) for Postgres DATE or null.
 * Supported: YYYY-MM-DD; ISO 8601 e.g. 2026-03-20T18:00:00.000Z; DD/MM/YYYY (European).
 */
function parseDateOfIncorporationInput(raw) {
  if (raw === undefined) return undefined;
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const isoDateTimeLike =
    /^\d{4}-\d{2}-\d{2}T/.test(s) ||
    /^\d{4}-\d{2}-\d{2} \d/.test(s) ||
    s.endsWith('Z') ||
    /[+-]\d{2}:?\d{2}$/.test(s);
  if (isoDateTimeLike) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString().slice(0, 10);
    }
  }
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const dd = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const yyyy = parseInt(m[3], 10);
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && yyyy >= 1900 && yyyy <= 2100) {
      return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }
  const err = new Error(
    'date_of_incorporation must be YYYY-MM-DD, ISO 8601 (e.g. 2026-03-20T18:00:00.000Z), or DD/MM/YYYY'
  );
  err.statusCode = 400;
  throw err;
}

/**
 * PATCH body: optional company_no, date_of_incorporation (snake or camel). At least one must be sent to update.
 * On success, activates workflow stage `company_incorporated` when present (non-cancelled).
 * Response includes `aml_ui`: when the order client's CRM AML profile is `completed` (not modified here),
 * `aml_ui.display_status` is `Completed` for client UI; `crm_aml_profile_status` is the actual DB value.
 */
async function updateOrderServiceCompanyIncorporation(orderId, serviceId, body, performedByUserId) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const b = body && typeof body === 'object' ? body : {};
  const hasCompany =
    Object.prototype.hasOwnProperty.call(b, 'company_no') ||
    Object.prototype.hasOwnProperty.call(b, 'companyNo');
  const hasDate =
    Object.prototype.hasOwnProperty.call(b, 'date_of_incorporation') ||
    Object.prototype.hasOwnProperty.call(b, 'dateOfIncorporation');
  if (!hasCompany && !hasDate) {
    const err = new Error('Provide at least one of company_no or date_of_incorporation');
    err.statusCode = 400;
    throw err;
  }

  const patch = {};
  if (hasCompany) {
    const v = b.company_no ?? b.companyNo;
    patch.companyNo = v;
  }
  if (hasDate) {
    const raw = b.date_of_incorporation ?? b.dateOfIncorporation;
    patch.dateOfIncorporation = parseDateOfIncorporationInput(raw);
  }

  const client = await pool.connect();
  try {
    const svc = await orderServiceRepo.findById(client, sid);
    if (!svc) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(svc.orderId, oid)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    let company_incorporated_stage = {
      activated: false,
      stage_id: null,
      stage_key: COMPANY_INCORPORATED_STAGE_KEY,
      stage_status: null,
      reason: null,
    };
    let skipIncStageAutomation = false;

    await client.query('BEGIN');
    let updated = await orderServiceRepo.updateCompanyIncorporationByOrderScope(
      client,
      oid,
      sid,
      patch
    );
    if (!updated) {
      const err = new Error('Order service not found for this order');
      err.statusCode = 404;
      throw err;
    }

    const incStage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      sid,
      COMPANY_INCORPORATED_STAGE_KEY
    );
    if (!incStage) {
      company_incorporated_stage.reason = 'stage_not_found';
    } else if (incStage.status === 'cancelled') {
      company_incorporated_stage = {
        ...company_incorporated_stage,
        stage_id: incStage.id,
        stage_status: incStage.status,
        reason: 'stage_cancelled',
      };
    } else {
      skipIncStageAutomation = incStage.status === 'active';
      await activateOrderServiceStageInTransaction(
        client,
        sid,
        incStage.id,
        performedByUserId ?? null
      );
      const after = await orderServiceStageRepo.findById(client, incStage.id);
      company_incorporated_stage = {
        activated: true,
        stage_id: after?.id ?? incStage.id,
        stage_key: COMPANY_INCORPORATED_STAGE_KEY,
        stage_status: after?.status ?? null,
        reason: null,
      };
    }

    const stageStatusNorm = String(company_incorporated_stage.stage_status || '').toLowerCase();
    const hasIncorporationDetails =
      (updated.companyNo != null && String(updated.companyNo).trim() !== '') ||
      (updated.dateOfIncorporation != null && String(updated.dateOfIncorporation).trim() !== '');
    const isCompanyIncorporated =
      hasIncorporationDetails ||
      company_incorporated_stage.activated === true ||
      stageStatusNorm === 'active' ||
      stageStatusNorm === 'completed';
    updated = await orderServiceRepo.updateCompanyIncorporationByOrderScope(client, oid, sid, {
      isCompanyIncorporated,
    });

    let aos_portfolios = { created: 0, reason: 'not_applicable' };
    if (isFormationOrderServiceKey(updated.serviceKey) && updated.isCompanyIncorporated === true) {
      try {
        aos_portfolios = await provisionAosPortfoliosAfterCompanyIncorporation(client, oid);
      } catch (e) {
        logger.warn('AOS portfolio provision after company incorporation failed', {
          orderId: oid,
          serviceId: sid,
          message: e?.message || String(e),
        });
        aos_portfolios = {
          created: 0,
          reason: 'provision_failed',
          error: e?.message || String(e),
        };
      }
    }

    await client.query('COMMIT');

    if (
      company_incorporated_stage.activated &&
      company_incorporated_stage.stage_id &&
      !skipIncStageAutomation
    ) {
      taskAutomationService.scheduleStageChangeAutomation({
        orderServiceId: sid,
        orderServiceStageId: company_incorporated_stage.stage_id,
        performedByUserId: performedByUserId ?? null,
      });
    }

    let amlUi = { display_status: null, crm_aml_profile_status: null };
    const orderRow = await orderRepo.findById(client, oid);
    const crmClientId = orderRow?.clientId != null ? normalizeId(orderRow.clientId) : null;
    if (crmClientId && isValidId(crmClientId)) {
      const amlProfile = await amlProfileRepo.findByClientId(client, crmClientId);
      const ps = amlProfile?.status != null ? String(amlProfile.status).toLowerCase() : '';
      amlUi = {
        display_status: ps === 'completed' ? 'Completed' : null,
        crm_aml_profile_status: amlProfile?.status ?? null,
      };
    }

    let amlAutoSync = { triggered: false, reason: 'not_company_incorporated' };
    if (updated.isCompanyIncorporated === true) {
      try {
        amlAutoSync = await runAmlAutoSyncOnCompanyIncorporated(client, {
          orderId: oid,
          serviceId: sid,
          updatedService: updated,
        });
      } catch (e) {
        logger.warn('Company incorporation AML auto-sync failed', {
          orderId: oid,
          serviceId: sid,
          message: e?.message || String(e),
        });
        amlAutoSync = {
          triggered: false,
          reason: 'aml_auto_sync_failed',
          error: e?.message || 'AML auto sync failed',
        };
      }
    }

    let formationComplianceReminders = null;
    if (updated.isCompanyIncorporated === true && isFormationOrderServiceKey(updated.serviceKey)) {
      try {
        formationComplianceReminders =
          await formationComplianceReminderService.getEligibilityByOrderId(oid);
      } catch (e) {
        logger.warn('Formation compliance reminder eligibility load failed', {
          orderId: oid,
          message: e?.message || String(e),
        });
      }
    }

    return {
      service: updated,
      company_no: updated.companyNo ?? null,
      date_of_incorporation: updated.dateOfIncorporation ?? null,
      is_company_incorporated: updated.isCompanyIncorporated === true,
      company_incorporated_stage,
      aml_ui: amlUi,
      aml_auto_sync: amlAutoSync,
      aos_portfolios: aos_portfolios ?? { created: 0 },
      formation_compliance_reminders: formationComplianceReminders,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * PATCH body: ipn (or ipn_number / ipnNumber). Required to set or clear (empty string clears).
 * Updates order_services.ipn scoped to order_id + service_id.
 */
function parseComplianceFeeServiceCostInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw =
    b.service_cost !== undefined
      ? b.service_cost
      : b.serviceCost !== undefined
        ? b.serviceCost
        : undefined;
  if (raw === undefined) {
    const err = new Error('Provide service_cost (non-negative number)');
    err.statusCode = 400;
    throw err;
  }
  if (raw === null || raw === '') {
    const err = new Error('service_cost is required');
    err.statusCode = 400;
    throw err;
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0) {
    const err = new Error('service_cost must be a non-negative number');
    err.statusCode = 400;
    throw err;
  }
  return Number(n.toFixed(2));
}

/**
 * PATCH Compliance Fee line item cost only; refreshes order header total_invoice.
 */
async function updateComplianceFeeServiceCost(orderId, serviceId, body) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const serviceCost = parseComplianceFeeServiceCostInput(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertOrderServiceOnOrder(client, oid, sid);
    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (serviceKey !== COMPLIANCE_FEE_KEY) {
      const err = new Error(
        'This endpoint is only for Compliance Fee order services (service_key = compliance_fee)'
      );
      err.statusCode = 400;
      throw err;
    }
    if (orderService.isActive === false) {
      const err = new Error('Order service is not active');
      err.statusCode = 400;
      throw err;
    }
    if (String(orderService.status || '').toLowerCase() === 'completed') {
      const err = new Error('Cannot change service_cost on a completed order service');
      err.statusCode = 409;
      throw err;
    }

    const prevCost =
      orderService.serviceCost != null && Number.isFinite(Number(orderService.serviceCost))
        ? Number(orderService.serviceCost)
        : null;

    const raw =
      orderService.rawSourceJson && typeof orderService.rawSourceJson === 'object'
        ? { ...orderService.rawSourceJson }
        : {};
    raw.amount = serviceCost;
    raw.service_cost = serviceCost;

    const updated = await orderServiceRepo.updateServiceCostByOrderScope(
      client,
      oid,
      sid,
      serviceCost,
      raw
    );
    if (!updated) {
      await client.query('ROLLBACK');
      const err = new Error('Order service not found for this order');
      err.statusCode = 404;
      throw err;
    }

    await recomputeOrderHeaderFromActiveServices(client, oid);
    const orderAfter = await orderRepo.findById(client, oid);

    await client.query('COMMIT');

    return {
      service: mapEmbeddedOrderService(updated),
      service_cost: updated.serviceCost,
      previous_service_cost: prevCost,
      order_id: String(oid),
      order_code: orderAfter?.orderCode ?? order.orderCode ?? null,
      total_invoice: orderAfter?.totalInvoice ?? null,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const ARD_FILING_DEADLINE_OFFSET_DAYS = 56;

function parseArdFromRequestBody(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = b.ard ?? b.annual_return_date ?? b.annualReturnDate;
  return servicePortfolioRepo.normalizeArdDateInput(raw);
}

/**
 * Record Annual Return Date (ARD) on `service_portfolios` for an additional one-off line with a portfolio.
 * Filing deadline (`ard_deadline`) is ARD + 56 days (DB trigger on `service_portfolios`).
 */
function parseIsPaidFromRequestBody(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = b.is_paid ?? b.isPaid ?? b.paid;
  if (raw === true || raw === false) return raw;
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return null;
}

/**
 * Update `service_portfolios.is_paid` for an additional one-off line with a portfolio.
 */
async function updateOrderServicePortfolioIsPaid(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (!shouldCreatePortfolioForAdditionalOneOffAosServiceKey(serviceKey)) {
      const err = new Error(
        'Payment status is only available for additional one-off services with a service portfolio (e.g. first or full annual return filing)'
      );
      err.statusCode = 400;
      throw err;
    }

    const isPaid = parseIsPaidFromRequestBody(body);
    if (isPaid === null) {
      const err = new Error('is_paid is required (boolean true or false)');
      err.statusCode = 400;
      throw err;
    }

    const existing = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const portfolio = await servicePortfolioRepo.updateIsPaidByOrderServiceId(
      client,
      serviceId,
      isPaid,
      {
        syncSource: 'order_service_is_paid_update',
        activityByUserId: performedByUserId ?? null,
      }
    );
    if (!portfolio) {
      const err = new Error('Failed to update payment status for this order service');
      err.statusCode = 500;
      throw err;
    }

    await client.query('COMMIT');

    return {
      order_id: normalizeId(orderId),
      order_code: order.orderCode ?? null,
      service_id: normalizeId(serviceId),
      service_key: orderService.serviceKey ?? null,
      portfolio_id: portfolio.id,
      is_paid: portfolio.isPaid === true,
      isPaid: portfolio.isPaid === true,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function submitOrderServiceArd(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (!shouldCreatePortfolioForAdditionalOneOffAosServiceKey(serviceKey)) {
      const err = new Error(
        'ARD submission is only available for additional one-off services with a service portfolio (e.g. first or full annual return filing)'
      );
      err.statusCode = 400;
      throw err;
    }

    const ard = parseArdFromRequestBody(body);
    if (!ard) {
      const err = new Error('ard is required (use YYYY-MM-DD, e.g. 2024-06-15)');
      err.statusCode = 400;
      throw err;
    }

    const existing = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const portfolio = await servicePortfolioRepo.updateArdByOrderServiceId(client, serviceId, ard, {
      ardSyncSource: 'order_ard_submit',
      activityByUserId: performedByUserId ?? null,
    });
    if (!portfolio) {
      const err = new Error('Failed to save ARD for this order service');
      err.statusCode = 500;
      throw err;
    }

    await client.query('COMMIT');

    return {
      order_id: normalizeId(orderId),
      order_code: order.orderCode ?? null,
      service_id: normalizeId(serviceId),
      service_key: orderService.serviceKey ?? null,
      portfolio_id: portfolio.id,
      ard: portfolio.ard,
      ard_deadline: portfolio.ardDeadline,
      late_flag: portfolio.lateFlag === true,
      filing_deadline_days: ARD_FILING_DEADLINE_OFFSET_DAYS,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function updateOrderServiceIpn(orderId, serviceId, body) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const b = body && typeof body === 'object' ? body : {};
  const hasIpn =
    Object.prototype.hasOwnProperty.call(b, 'ipn') ||
    Object.prototype.hasOwnProperty.call(b, 'ipn_number') ||
    Object.prototype.hasOwnProperty.call(b, 'ipnNumber');
  if (!hasIpn) {
    const err = new Error('Provide ipn (or ipn_number)');
    err.statusCode = 400;
    throw err;
  }

  const raw = b.ipn ?? b.ipn_number ?? b.ipnNumber;
  const patch = { ipn: raw };

  const client = await pool.connect();
  try {
    const svc = await orderServiceRepo.findById(client, sid);
    if (!svc) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(svc.orderId, oid)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const updated = await orderServiceRepo.updateIpnByOrderScope(client, oid, sid, patch);
    if (!updated) {
      const err = new Error('Order service not found for this order');
      err.statusCode = 404;
      throw err;
    }

    return {
      service: updated,
      ipn: updated.ipn ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * PATCH body: director_id (or directorId). Binds a shelf director to this order service.
 * Consumes one director slot (slots_used = inventory rows + order line assignments); does not change max_directorships / directorship_count.
 */
async function assignOrderServiceShelfDirector(orderId, serviceId, body) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const b = body && typeof body === 'object' ? body : {};
  const rawDir = b.director_id ?? b.directorId;
  if (rawDir == null || rawDir === '') {
    const err = new Error('director_id is required');
    err.statusCode = 400;
    throw err;
  }
  const newDirectorId = String(rawDir).trim();
  if (!newDirectorId) {
    const err = new Error('director_id is required');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const svc = await orderServiceRepo.lockOrderServiceRowForUpdate(client, oid, sid);
    if (!svc) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }

    const serviceKeyNorm = String(svc.serviceKey || '')
      .trim()
      .toLowerCase();
    if (!readymadeCompanyService.isOrderConfirmSoldEligibleServiceKey(serviceKeyNorm)) {
      const err = new Error(
        'This action only applies to readymade or express formation order services (service_key: readymade_formation or express_formation)'
      );
      err.statusCode = 400;
      throw err;
    }

    const prevId =
      svc.assignedShelfDirectorId != null && String(svc.assignedShelfDirectorId).trim() !== ''
        ? String(svc.assignedShelfDirectorId)
        : null;

    if (prevId === newDirectorId) {
      await client.query('COMMIT');
      return {
        service: svc,
        assigned_shelf_director_id: prevId,
        shelf_director_slots_used_before: null,
        shelf_director_slots_used_after: null,
        shelf_director_max_directorships: null,
        previous_shelf_director_slots_used_after: null,
        unchanged: true,
      };
    }

    await shelfDirectorRepo.lockDirectorsForUpdateOrdered(client, prevId, newDirectorId);

    const newLocked = await shelfDirectorRepo.lockRowForUpdate(client, newDirectorId);
    if (!newLocked || newLocked.is_active !== true) {
      const err = new Error(
        newLocked
          ? 'Shelf director is not active'
          : 'director_id does not reference a valid shelf director'
      );
      err.statusCode = 400;
      throw err;
    }

    const maxCap = Number(newLocked.max_directorships);
    const slotsBeforeAssign = await shelfDirectorRepo.countSlotsUsed(
      client,
      newDirectorId,
      null,
      sid
    );
    if (!Number.isFinite(maxCap) || maxCap < 1 || slotsBeforeAssign >= maxCap) {
      const err = new Error('Director has no available directorship slots');
      err.statusCode = 409;
      throw err;
    }

    const updated = await orderServiceRepo.updateAssignedShelfDirectorByOrderScope(
      client,
      oid,
      sid,
      newDirectorId
    );
    if (!updated) {
      const err = new Error('Order service not found for this order');
      err.statusCode = 404;
      throw err;
    }

    const slotsAfterNew = await shelfDirectorRepo.countSlotsUsed(client, newDirectorId, null, null);
    let previousShelfDirectorSlotsUsedAfter = null;
    if (prevId) {
      previousShelfDirectorSlotsUsedAfter = await shelfDirectorRepo.countSlotsUsed(
        client,
        prevId,
        null,
        null
      );
    }

    await client.query('COMMIT');
    return {
      service: updated,
      assigned_shelf_director_id: newDirectorId,
      previous_assigned_shelf_director_id: prevId,
      shelf_director_slots_used_before: slotsBeforeAssign,
      shelf_director_slots_used_after: slotsAfterNew,
      shelf_director_max_directorships: maxCap,
      previous_shelf_director_slots_used_after: previousShelfDirectorSlotsUsedAfter,
      unchanged: false,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Clears assigned shelf director for this order service (frees one slot_used; does not change max_directorships).
 */
async function releaseOrderServiceShelfDirector(orderId, serviceId) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const svc = await orderServiceRepo.lockOrderServiceRowForUpdate(client, oid, sid);
    if (!svc) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }

    const serviceKeyNorm = String(svc.serviceKey || '')
      .trim()
      .toLowerCase();
    if (!readymadeCompanyService.isOrderConfirmSoldEligibleServiceKey(serviceKeyNorm)) {
      const err = new Error(
        'This action only applies to readymade or express formation order services (service_key: readymade_formation or express_formation)'
      );
      err.statusCode = 400;
      throw err;
    }

    const prevId =
      svc.assignedShelfDirectorId != null && String(svc.assignedShelfDirectorId).trim() !== ''
        ? String(svc.assignedShelfDirectorId)
        : null;

    if (!prevId) {
      const err = new Error('No shelf director is assigned to this order service');
      err.statusCode = 400;
      throw err;
    }

    await shelfDirectorRepo.lockRowForUpdate(client, prevId);
    const slotsBeforeRelease = await shelfDirectorRepo.countSlotsUsed(client, prevId, null, null);

    const updated = await orderServiceRepo.updateAssignedShelfDirectorByOrderScope(
      client,
      oid,
      sid,
      null
    );
    if (!updated) {
      const err = new Error('Order service not found for this order');
      err.statusCode = 404;
      throw err;
    }

    const slotsAfterRelease = await shelfDirectorRepo.countSlotsUsed(client, prevId, null, null);

    await client.query('COMMIT');
    return {
      service: updated,
      released_shelf_director_id: prevId,
      shelf_director_slots_used_before: slotsBeforeRelease,
      shelf_director_slots_used_after: slotsAfterRelease,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

function deriveFirstNameFromClient(clientRow) {
  if (!clientRow) return 'there';
  const raw = String(clientRow.primaryContactName || clientRow.contactName || '').trim();
  if (!raw) return 'there';
  const token = raw.split(/\s+/).filter(Boolean)[0];
  return token || 'there';
}

/** Salutation for formal client emails (full contact name when available). */
function deriveClientSalutationName(clientRow) {
  if (!clientRow) return 'there';
  const raw = String(clientRow.primaryContactName || clientRow.contactName || '').trim();
  return raw || 'there';
}

function buildBulletBlockFromNoteText(noteText) {
  if (noteText == null || typeof noteText !== 'string') return '';
  return noteText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => `* ${l}`)
    .join('\n');
}

function buildIncorporationAdditionalInfoMessage(firstName, bulletBlock) {
  const trimmedBullets = typeof bulletBlock === 'string' ? bulletBlock.trim() : '';
  const bulletSection = trimmedBullets ? `\n${trimmedBullets}\n` : '\n';
  return `Dear ${firstName},

We are currently reviewing your company incorporation application and require some additional information to proceed.

To avoid any delays, please provide the following:${bulletSection}
If you have already sent this information, please disregard this message.

Kind regards,
Company Bureau – Formation Team`;
}

function buildOngoingMissingInfoMessage(firstName, bulletBlock, serviceDisplayName) {
  const trimmedBullets = typeof bulletBlock === 'string' ? bulletBlock.trim() : '';
  const bulletSection = trimmedBullets ? `\n${trimmedBullets}\n` : '\n';
  const ref =
    serviceDisplayName && String(serviceDisplayName).trim()
      ? ` for your "${String(serviceDisplayName).trim()}" service`
      : ' for your ongoing service';
  return `Dear ${firstName},

We are reviewing your order${ref} and require some further information before we can continue.

To avoid any delays, please provide the following:${bulletSection}
If you have already sent this information, please disregard this message.

Kind regards,
Company Bureau – Cosec Team`;
}

function normalizeCroReturnReason(raw) {
  const s = raw != null ? String(raw).trim().toLowerCase() : '';
  if (s === 'client') return 'client';
  if (
    s === 'ppsn/ipn_discrepancy' ||
    s === 'ppsn_ipn_discrepancy' ||
    s === 'ppsn-ipn-discrepancy'
  ) {
    return 'ppsn_ipn_discrepancy';
  }
  return null;
}

/** Ongoing “returned application” emails only support client follow-up (not CRO PPSN/IPN template). */
function normalizeOngoingReturnReason(raw) {
  const s = raw != null ? String(raw).trim().toLowerCase() : '';
  if (s === 'client') return 'client';
  return null;
}

function croReturnReasonForResponse(internal) {
  return internal === 'ppsn_ipn_discrepancy' ? 'ppsn/ipn_discrepancy' : internal;
}

function buildCroReturnPpsnIpnDiscrepancyMessage() {
  return `Dear,

Unfortunately, the above-named incorporation application has been returned by the Companies Registration Office for the following reason:

- One or more PPSNs / IPNs were invalid, or names or dates of birth did not match

Please note that the information included on the A1 for the director/s must correspond with the information held by the Department of Social Protection (DSP). Any anomaly will result in the incorporation being returned by the CRO. Please note that the Department of Social Protection (DSP) is the sole authority to be contacted for this matter. Enquiries directed to the Revenue or any other government body will not yield the correct verification of this information.

The directors must contact the DSP on (01) 704 3000 themselves to verify their details. Under the regulations of GDPR, we are not authorised to contact the DSP on behalf of the director.

Please ensure the director(s) information aligns with their DSP record:

First Name - Include any middle names registered with the DSP. If the name differs from the passport, provide the DSP-registered name.

Surname - If a maiden name is registered with the DSP but the passport shows a married name, supply the maiden name.

Date of Birth - Verify with the DSP to correct any discrepancies.

PPSN - Confirm with the DSP that the number matches the one provided on our order form, checking for any inaccuracies.

Nationality - If the director has dual nationality, list both.

Please note that there is no facility for us to test/check PPSN information with the CRO and the individual must contact the DSP directly for verification. Once DSP verification is obtained, we can proceed to update the A1 form accordingly and proceed with the application to incorporate the company.

Kind regards,
Company Bureau - Formation Team`;
}

function buildCroReturnIncorporationMessage(
  firstName,
  clientNoteContent,
  reasonInternal = 'client'
) {
  if (reasonInternal === 'ppsn_ipn_discrepancy') {
    return buildCroReturnPpsnIpnDiscrepancyMessage();
  }
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const middle =
    clientNoteContent != null && String(clientNoteContent).trim()
      ? `\n\n${String(clientNoteContent).trim()}\n\n`
      : '\n\n';
  return `Dear ${fn},

Your company application has been returned by the CRO and requires additional information before it can proceed.${middle}Once we receive the above, we will proceed with re-submission.

Kind regards,
Formation Team`;
}

function buildOngoingReturnClientMessage(firstName, clientNoteContent, serviceDisplayName) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const serviceRef =
    serviceDisplayName && String(serviceDisplayName).trim()
      ? ` for your "${String(serviceDisplayName).trim()}" service`
      : '';
  const middle =
    clientNoteContent != null && String(clientNoteContent).trim()
      ? `\n\n${String(clientNoteContent).trim()}\n\n`
      : '\n\n';
  return `Dear ${fn},

Your application${serviceRef} has been returned and requires additional information before we can proceed.${middle}Once we receive the above, we will proceed with re-lodgement.

Kind regards,
Company Bureau – Cosec Team`;
}

/**
 * Builds the incorporation “additional information” email using the latest client_note
 * for this order service (order_id + service_id on client_notes). Does not change workflow stages.
 */
async function getIncorporationAdditionalInfoEmailPreview(orderId, serviceId, firstNameOverride) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      orderId,
      serviceId
    );
    const bulletBlock =
      latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    const message = buildIncorporationAdditionalInfoMessage(firstName, bulletBlock);

    return {
      subject: INCORPORATION_ADDITIONAL_INFO_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      has_latest_note: Boolean(latestNote),
      latest_note_id: latestNote?.id ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Same inputs as {@link getIncorporationAdditionalInfoEmailPreview} (latest order+service `client_notes`
 * as bullet list), but **subject and body** are for ongoing/recurring “missing information” only.
 * Returns 400 unless `order_services.service_type` is `ongoing` or `recurring`.
 */
async function getOngoingMissingInfoEmailPreview(orderId, serviceId, firstNameOverride) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const st = normalizeServiceTypeForOngoing(orderService.serviceType);
    if (!isOngoingOrderServiceType(st)) {
      const err = new Error(
        'This endpoint is only for ongoing or recurring order services; use incorporation-additional-info-email for formation lines'
      );
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      orderId,
      serviceId
    );
    const bulletBlock =
      latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildOngoingMissingInfoMessage(firstName, bulletBlock, displayName);

    return {
      subject: ONGOING_MISSING_INFO_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      has_latest_note: Boolean(latestNote),
      latest_note_id: latestNote?.id ?? null,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * CRO return follow-up email preview. Query `return_reason`: `client` (latest order+service client_note
 * as bullet list for {{Client Note}}) or `ppsn/ipn_discrepancy` (fixed “PPSN/IPN discrepancy” text).
 * Does not change workflow stages.
 */
async function getIncorporationCroReturnEmailPreview(
  orderId,
  serviceId,
  firstNameOverride,
  returnReasonRaw
) {
  const reasonInternal = normalizeCroReturnReason(returnReasonRaw);
  if (!reasonInternal) {
    const err = new Error(
      'return_reason is required and must be "client" or "ppsn/ipn_discrepancy"'
    );
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    let latestNote = null;
    let clientNoteSection = '';
    if (reasonInternal === 'client') {
      latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
        client,
        orderId,
        serviceId
      );
      clientNoteSection =
        latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    } else {
      clientNoteSection = CRO_RETURN_PPSN_IPN_CLIENT_NOTE_LINE;
    }

    const message = buildCroReturnIncorporationMessage(
      firstName,
      clientNoteSection,
      reasonInternal
    );

    return {
      subject: INCORPORATION_CRO_RETURN_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      return_reason: croReturnReasonForResponse(reasonInternal),
      has_latest_note: reasonInternal === 'client' ? Boolean(latestNote) : false,
      latest_note_id: latestNote?.id ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Ongoing/recurring “returned application” email preview (same shape as {@link getIncorporationCroReturnEmailPreview}).
 * Query `return_reason` must be `client` (latest order+service `client_notes` as bullet list).
 * Returns 400 unless `order_services.service_type` is `ongoing` or `recurring`.
 */
async function getOngoingReturnEmailPreview(
  orderId,
  serviceId,
  firstNameOverride,
  returnReasonRaw
) {
  const reasonInternal = normalizeOngoingReturnReason(returnReasonRaw);
  if (!reasonInternal) {
    const err = new Error(
      'return_reason is required and must be "client" for ongoing return emails (use incorporation-cro-return-email for formation / ppsn/ipn_discrepancy)'
    );
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const st = normalizeServiceTypeForOngoing(orderService.serviceType);
    if (!isOngoingOrderServiceType(st)) {
      const err = new Error(
        'This endpoint is only for ongoing or recurring order services; use incorporation-cro-return-email for formation lines'
      );
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      orderId,
      serviceId
    );
    const clientNoteSection =
      latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildOngoingReturnClientMessage(firstName, clientNoteSection, displayName);

    return {
      subject: ONGOING_RETURN_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      return_reason: 'client',
      has_latest_note: Boolean(latestNote),
      latest_note_id: latestNote?.id ?? null,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/** Supplier inbox for company seal order email — set `COMPANY_SEAL_ORDER_EMAIL_TO` in `.env`. */
function getCompanySealOrderEmailTo() {
  const to = String(process.env.COMPANY_SEAL_ORDER_EMAIL_TO || '').trim();
  if (!to) {
    const err = new Error(
      'COMPANY_SEAL_ORDER_EMAIL_TO is not set — add it to your environment (e.g. .env)'
    );
    err.statusCode = 500;
    throw err;
  }
  return to;
}

const COMPANY_SEAL_ORDER_SUBJECT_TEMPLATE = 'Order Company Seal - {Shelby Corporation}';
const COMPANY_SEAL_SUBJECT_PLACEHOLDER = '{Shelby Corporation}';
const COMPANY_SEAL_BODY_PLACEHOLDER = '{{Company Name}}';
const COMPANY_SEAL_ORDER_MESSAGE_TEMPLATE = `Dear McGrath,
Please proceed with ordering the company seal for {{Company Name}}.
Let me know if you need any further details from our side.
Kind regards,
Formation Team`;
const COMPANY_SEAL_COMPANY_NAME_MAX_LEN = 500;
const SIGN_DOCS_STAGE_EMAIL_SUBJECT = 'Document Signature Required – Company Incorporation';
const ONGOING_SIGN_DOCS_SENT_EMAIL_SUBJECT = 'Documents for signature – Ongoing service';
const ADDITIONAL_ONE_OFF_SIGN_DOCS_SENT_EMAIL_SUBJECT_PREFIX = 'Documents for signature –';
const COMPLIANCE_FEE_DOCS_INVOICE_EMAIL_SUBJECT = 'Compliance Fee – Documents and payment';
const COMPLIANCE_FEE_DEMO_PAYMENT_LINK = 'https://www.companyformation.ie/demo-payment-link';

const ADDITIONAL_ONE_OFF_LATE_FEE_EMAIL_SUBJECT =
  'Action Required – CRO Late Filing Penalty Payment';
const ADDITIONAL_ONE_OFF_LATE_FEE_DEMO_PAYMENT_LINK =
  'https://www.companyformation.ie/demo-late-filing-payment-link';

const FULL_ANNUAL_RETURN_FILING_AOS_KEY = 'full_annual_return_filing_aos';

const ADDITIONAL_ONE_OFF_AB_QUESTIONNAIRE_DEMO_LINK =
  process.env.FULL_ANNUAL_AB_QUESTIONNAIRE_URL?.trim() ||
  'https://www.companybureau.ie/ab-questionnaire';

const ADDITIONAL_ONE_OFF_AUDITED_DORMANT_QUESTIONNAIRE_DEMO_LINK =
  process.env.FULL_ANNUAL_AUDITED_DORMANT_QUESTIONNAIRE_URL?.trim() ||
  'https://www.companybureau.ie/audited-dormant-questionnaire';

const ACCOUNTS_PATHWAY_EMAIL_META = {
  accounts_ready: {
    pathway_letter: 'A',
    pathway_label: 'Accounts Ready',
    subject_suffix: 'Accounts Required',
  },
  dormant_accounts: {
    pathway_letter: 'B',
    pathway_label: 'Dormant Accounts',
    subject_suffix: 'Information Required – Dormant Accounts',
  },
  dormant_audited_accounts: {
    pathway_letter: 'C',
    pathway_label: 'Audited Dormant Accounts',
    subject_suffix: 'Audited Dormant Questionnaire',
  },
  refer_local_accountant: {
    pathway_letter: 'D',
    pathway_label: 'Accountant Referral',
    subject_suffix: 'Accountant Referral Questionnaire',
  },
  other: {
    pathway_letter: null,
    pathway_label: 'Accounts pathway not specified',
    subject_suffix: 'Accounts – Further Information',
  },
};

function resolveAdditionalOneOffAbQuestionnaireLink(overrideUrl) {
  const explicit =
    overrideUrl != null && String(overrideUrl).trim() ? String(overrideUrl).trim() : '';
  return explicit || ADDITIONAL_ONE_OFF_AB_QUESTIONNAIRE_DEMO_LINK;
}

function resolveAdditionalOneOffAuditedDormantQuestionnaireLink(overrideUrl) {
  const explicit =
    overrideUrl != null && String(overrideUrl).trim() ? String(overrideUrl).trim() : '';
  return explicit || ADDITIONAL_ONE_OFF_AUDITED_DORMANT_QUESTIONNAIRE_DEMO_LINK;
}

async function resolveFullAnnualReturnAccountsPathway(client, orderService) {
  const sid = normalizeId(orderService.id);
  const snapshot = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, sid);
  if (snapshot) {
    const key = resolveFinancialStatementsPathwayKey(
      snapshot.financialStatementsPathway,
      snapshot.financialStatementsOption
    );
    if (key) {
      return {
        accountsPathway: key,
        financialStatementsOption: snapshot.financialStatementsOption ?? null,
        source: 'additional_one_off_service_snapshot',
      };
    }
  }

  const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, sid);
  if (portfolio?.accountsValue) {
    const key = resolveFinancialStatementsPathwayKey(null, portfolio.accountsValue);
    if (key) {
      return {
        accountsPathway: key,
        financialStatementsOption: portfolio.accountsValue,
        source: 'service_portfolio',
      };
    }
  }

  const raw = orderService?.rawSourceJson;
  if (raw && typeof raw === 'object') {
    const company =
      raw.company_details && typeof raw.company_details === 'object' ? raw.company_details : {};
    const option =
      company.financial_statements_option != null
        ? String(company.financial_statements_option).trim()
        : raw.financial_statements_option != null
          ? String(raw.financial_statements_option).trim()
          : '';
    const key = resolveFinancialStatementsPathwayKey(
      raw.financial_statements_pathway ?? raw.financialStatementsPathway,
      option
    );
    if (key) {
      return {
        accountsPathway: key,
        financialStatementsOption: option || null,
        source: 'order_service_raw_source',
      };
    }
  }

  return {
    accountsPathway: 'other',
    financialStatementsOption: null,
    source: null,
  };
}

function buildFullAnnualReturnAccountsPendingEmailBody(
  clientName,
  companyName,
  accountsPathway,
  links = {}
) {
  const name =
    clientName != null && String(clientName).trim() ? String(clientName).trim() : 'there';
  const co =
    companyName != null && String(companyName).trim()
      ? String(companyName).trim()
      : 'your company';

  if (accountsPathway === 'accounts_ready') {
    const uploadNote = links.accountsUploadUrl
      ? `\n\nPlease upload your accounts using the following link:\n${links.accountsUploadUrl}\n`
      : '\n\nPlease reply to this email with your accounts attached, or upload them through the secure link we have provided separately.\n';
    return `Dear ${name},

We are preparing the annual return filing for ${co}.

You indicated that your financial statements are already prepared and ready for submission. Please send us your completed accounts so we can review them and proceed with your annual return filing.${uploadNote}
If you have already sent your accounts, please disregard this message.

Kind regards,
Company Secretarial Team
Company Bureau`;
  }

  if (accountsPathway === 'dormant_accounts') {
    return `Dear ${name},

We are preparing the annual return filing for ${co}.

You selected our dormant accounts service. To prepare your dormant financial statements, we require the following information:

• Confirmation whether the company traded during the period
• Details of any assets or liabilities at the period end
• Bank statements for the period (if applicable)
• Details of any changes to directors, secretary, or registered office since incorporation
• Any other information relevant to the company's financial position

Please reply to this email with the above details at your earliest convenience so we can prepare your accounts without delay.

Kind regards,
Company Secretarial Team
Company Bureau`;
  }

  if (accountsPathway === 'dormant_audited_accounts') {
    const qLink = links.auditedDormantQuestionnaireUrl || ADDITIONAL_ONE_OFF_AUDITED_DORMANT_QUESTIONNAIRE_DEMO_LINK;
    return `Dear ${name},

We are preparing the annual return filing for ${co}.

You selected our audited dormant accounts service. Please complete the audited dormant questionnaire using the link below and return any supporting information requested:

Audited dormant questionnaire:
${qLink}

Once we receive your completed questionnaire and supporting documents, we will prepare your audited dormant accounts and proceed with your annual return filing.

Kind regards,
Company Secretarial Team
Company Bureau`;
  }

  if (accountsPathway === 'refer_local_accountant') {
    const abLink = links.abQuestionnaireUrl || ADDITIONAL_ONE_OFF_AB_QUESTIONNAIRE_DEMO_LINK;
    return `Dear ${name},

We are preparing the annual return filing for ${co}.

You asked us to refer you to a local accountant. Please complete the AB Questionnaire using the link below so we can match you with a suitable accountant and move your annual return forward:

AB Questionnaire:
${abLink}

If you have already completed the questionnaire, please disregard this message.

Kind regards,
Company Secretarial Team
Company Bureau`;
  }

  return `Dear ${name},

We are preparing the annual return filing for ${co}.

We need to confirm how you wish to proceed with your financial statements before we can continue. Please contact us or reply to this email so we can confirm the correct accounts pathway for your order.

Kind regards,
Company Secretarial Team
Company Bureau`;
}

function formatFullAnnualReturnAccountsPendingSubject(accountsPathway) {
  const meta = ACCOUNTS_PATHWAY_EMAIL_META[accountsPathway] || ACCOUNTS_PATHWAY_EMAIL_META.other;
  return `Full Annual Return Filing – ${meta.subject_suffix}`;
}
const PDF_PACK_SENT_EMAIL_SUBJECT = 'PDF Pack – Company Incorporation';

function buildCompanySealOrderEmailPayload(companyNameRaw) {
  const raw = companyNameRaw != null && companyNameRaw !== '' ? String(companyNameRaw).trim() : '';
  const companyName = raw.slice(0, COMPANY_SEAL_COMPANY_NAME_MAX_LEN);
  if (!companyName) {
    const err = new Error('company_name is required (query or client company_name)');
    err.statusCode = 400;
    throw err;
  }
  const subject = COMPANY_SEAL_ORDER_SUBJECT_TEMPLATE.replace(
    COMPANY_SEAL_SUBJECT_PLACEHOLDER,
    companyName
  );
  const messagePlain = COMPANY_SEAL_ORDER_MESSAGE_TEMPLATE.replace(
    COMPANY_SEAL_BODY_PLACEHOLDER,
    companyName
  );
  return {
    to: getCompanySealOrderEmailTo(),
    subject,
    ...toOrderEmailPreviewFields(messagePlain),
    company_name: companyName,
  };
}

/**
 * GET …/orders/:order_id/services/:service_id/company-seal-order-email
 * Builds supplier email text (no workflow stage changes).
 */
async function getCompanySealOrderEmailPreview(orderId, serviceId, companyNameOverride) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    const override =
      companyNameOverride != null && String(companyNameOverride).trim()
        ? String(companyNameOverride).trim()
        : '';
    const fromClient =
      clientRow?.companyName != null && String(clientRow.companyName).trim()
        ? String(clientRow.companyName).trim()
        : '';
    const resolvedName = override || fromClient;
    return buildCompanySealOrderEmailPayload(resolvedName);
  } finally {
    client.release();
  }
}

function resolveSignDocsCompanyTypeAbbrev(orderRow, clientRow) {
  const raw = orderRow?.companyType || clientRow?.companyType || '';
  const ab = extractCompanyTypeAbbrevFromLabel(raw);
  if (ab) return ab;
  const s = String(raw).toUpperCase();
  if (s.includes('CLG')) return 'CLG';
  if (s.includes('DAC')) return 'DAC';
  if (s.includes('LTD')) return 'LTD';
  return 'LTD';
}

function buildSignDocsBody(companyTypeAbbrev, includeBondOrOngoingBlock) {
  const isClgOrDac = companyTypeAbbrev === 'CLG' || companyTypeAbbrev === 'DAC';
  const objectivesLine = isClgOrDac
    ? '\nPage 1 of the Constitution - no signatures are required on this document. Please review the company objectives set out in clause 3 and let us know if any changes are required.'
    : '';
  const optionalDocLines = includeBondOrOngoingBlock
    ? '\nBond application form\nCompany Secretarial and/or Registered office Engagement letter'
    : '';
  const optionalInstructions = includeBondOrOngoingBlock
    ? '\n\nThe engagement letter should be signed where indicated.\n\nBond Application Form: Please arrange for the named company officers to sign where indicated on pages 2 and 3.'
    : '';
  const optionalBondParagraph = includeBondOrOngoingBlock
    ? '\n\nOnce you have signed the forms, simply scan them back to me and I will apply for the bond and once it is issued, I will file everything with the CRO. We will keep you informed as the application progresses through the relevant stages.'
    : '';

  return `Dear,

Thank you for your new company order.

Please find the following documents attached, the first two require signatures in order to form the company:

A1 CRO Application Form - please arrange for named company officers and subscribers to sign on pages 1, 2 and 3

Subscriber Page to Constitution - to be signed by the named shareholder(s) and the witness. The shareholders must sign their name on the dotted line to the right of their name. The subscriber page should be witnessed by someone other than a shareholder. Their signature, printed name, address and eircode must be included.${objectivesLine}${optionalDocLines}

Instructions for signing:

PLEASE FOLLOW THESE INSTRUCTIONS CAREFULLY - ANY MISTAKES OR OMMISSIONS WILL DELAY THE INCORPORATION OF YOUR COMPANY - NO MANUAL AMENDMENTS ARE TO BE MADE TO ANY OF THE ATTACHED DOCUMENTATION:

The A1 and subscriber page must be signed by hand and scanned to us in PDF. The CRO do not accept DocuSign or other digital signatures.

The scanned images you send to us must be clear and legible, otherwise the CRO may reject the application.

The barcode in the top right-hand corner of page 1 of the A1 must be intact as the CRO require this in order to retrieve company details from the system.

As these are legal documents, no manual amendments can be made by pen or PDF editor. Any amendments will not be included in the company set up and the CRO may reject the application. Please contact us if you wish to make changes as we will have to produce new documents for signature. Note that there may be a fee for this.

Please ensure all of the signing dates on the A1 are the same.${optionalInstructions}

Once we receive the signed A1 and subscriber page, we will review them and submit the application for the company formation with the Companies Registration Office. We will notify you by email as soon as the company is set up.${optionalBondParagraph}

Please be advised that when the application is lodged with the CRO, preliminary verification checks are carried out to ensure that the PPSN information provided to us corresponds with DEASP records. If the information does not correspond, the application will be returned to us which will delay the application.

Kind regards,
Company Bureau - Formation Team`;
}

function buildOngoingSignDocsSentBody(firstName, serviceDisplayName) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'your ongoing service';
  return `Dear ${fn},

Please find attached the documents relating to ${svc}. Where indicated, please sign and return clear scanned PDFs to us.

To avoid any delays, please provide the following:

If you have already sent this information, please disregard this message.

If anything is unclear, reply to this email.

Kind regards,
Company Bureau – Ongoing Services Team`;
}

/**
 * Generic “Sig Docs Sent” email for additional one-off (`*_aos`) order lines (annual return, etc.).
 * Only the service display name is dynamic; body matches portfolio Stage 2 automation intent.
 */
function buildAdditionalOneOffSignDocsSentBody(firstName, serviceDisplayName) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'your service';
  return `Dear ${fn},

Please find attached the documents relating to ${svc}. Where indicated, please sign and return clear scanned PDF copies to us.

Please follow any signing instructions included with the documents. If any detail is missing or unclear, reply to this email and we will assist you.

If you have already returned the signed documents, please disregard this message.

Kind regards,
Company Bureau – Company Secretarial Team`;
}

function formatAdditionalOneOffSignDocsSentSubject(serviceDisplayName) {
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Additional one-off service';
  return `${ADDITIONAL_ONE_OFF_SIGN_DOCS_SENT_EMAIL_SUBJECT_PREFIX} ${svc}`;
}

/**
 * Application lodged / submitted to CRO confirmation (additional one-off `*_aos` services).
 * Service display name and client salutation are dynamic.
 */
function buildAdditionalOneOffSubmittedToCroBody(clientName, serviceDisplayName) {
  const name =
    clientName != null && String(clientName).trim() ? String(clientName).trim() : 'there';
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'your application';
  return `Dear ${name},

We are pleased to confirm that your ${svc} has been successfully submitted to the Companies Registration Office (CRO).

We will notify you once the filing has been processed and registered.

Kind regards,
Company Bureau – Company Secretarial Team`;
}

function formatAdditionalOneOffSubmittedToCroSubject(serviceDisplayName) {
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Application';
  return `${svc} Successfully Submitted`;
}

/**
 * CRO registration complete confirmation (additional one-off `*_aos` services).
 * Service display name and client salutation are dynamic.
 */
function buildAdditionalOneOffRegisteredBody(clientName, serviceDisplayName) {
  const name =
    clientName != null && String(clientName).trim() ? String(clientName).trim() : 'there';
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'service';
  return `Dear ${name},

We are pleased to confirm that your ${svc} has been successfully registered by the CRO.

The service is now complete.

Thank you for choosing Company Bureau.

Kind regards,
Company Secretarial Team
Company Bureau`;
}

function formatAdditionalOneOffRegisteredSubject(serviceDisplayName) {
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Service';
  return `${svc} Successfully Registered`;
}

/** Additional one-off “returned” emails support client follow-up only (same as ongoing). */
function normalizeAdditionalOneOffReturnReason(raw) {
  const s = raw != null ? String(raw).trim().toLowerCase() : '';
  if (s === 'client') return 'client';
  return null;
}

function buildAdditionalOneOffMissingInfoMessage(firstName, bulletBlock, serviceDisplayName) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const trimmedBullets = typeof bulletBlock === 'string' ? bulletBlock.trim() : '';
  const bulletSection = trimmedBullets ? `\n${trimmedBullets}\n` : '\n';
  const ref =
    serviceDisplayName && String(serviceDisplayName).trim()
      ? ` for your "${String(serviceDisplayName).trim()}" service`
      : ' for your service';
  return `Dear ${fn},

We are reviewing your order${ref} and require some further information before we can continue.

To avoid any delays, please provide the following:${bulletSection}
If you have already sent this information, please disregard this message.

Kind regards,
Company Bureau – Company Secretarial Team`;
}

function buildAdditionalOneOffReturnClientMessage(firstName, clientNoteContent, serviceDisplayName) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const serviceRef =
    serviceDisplayName && String(serviceDisplayName).trim()
      ? ` for your "${String(serviceDisplayName).trim()}" service`
      : '';
  const middle =
    clientNoteContent != null && String(clientNoteContent).trim()
      ? `\n\n${String(clientNoteContent).trim()}\n\n`
      : '\n\n';
  return `Dear ${fn},

Your application${serviceRef} has been returned and requires additional information before we can proceed.${middle}Once we receive the above, we will proceed with re-lodgement.

Kind regards,
Company Bureau – Company Secretarial Team`;
}

function formatAdditionalOneOffMissingInfoSubject(serviceDisplayName) {
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Additional one-off service';
  return `Request for Additional Information – ${svc}`;
}

function formatAdditionalOneOffReturnSubject(serviceDisplayName) {
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Additional one-off service';
  return `Application Returned – ${svc}`;
}

function resolveAdditionalOneOffLatePaymentLink(overrideUrl) {
  const explicit =
    overrideUrl != null && String(overrideUrl).trim() ? String(overrideUrl).trim() : '';
  return explicit || ADDITIONAL_ONE_OFF_LATE_FEE_DEMO_PAYMENT_LINK;
}

function buildAdditionalOneOffLateFeeLinkMessage(firstName, companyName, latePaymentLink) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const cn =
    companyName != null && String(companyName).trim()
      ? String(companyName).trim()
      : 'your company';
  const link =
    latePaymentLink != null && String(latePaymentLink).trim()
      ? String(latePaymentLink).trim()
      : ADDITIONAL_ONE_OFF_LATE_FEE_DEMO_PAYMENT_LINK;
  return `Dear ${fn},

We are writing regarding your Annual Return filing for ${cn}.

As the filing deadline has now passed, the Companies Registration Office (CRO) requires a late filing penalty to be paid before the Annual Return can be completed and registered.

Please use the link below to make the required payment:

Payment Link:
${link}

Once payment has been completed, please send us confirmation of payment so that we can proceed with the submission of your Annual Return without further delay.

Please note that the filing cannot be completed until the CRO late filing penalty has been paid.

If you have any questions regarding the payment process or require assistance, please contact us and we will be happy to help.

Kind regards,
Company Secretarial Team
Company Bureau`;
}

async function resolveAdditionalOneOffCompanyNameForEmail(
  client,
  orderServiceId,
  clientRow,
  companyNameOverride
) {
  if (companyNameOverride != null && String(companyNameOverride).trim()) {
    return String(companyNameOverride).trim();
  }
  if (clientRow?.companyName != null && String(clientRow.companyName).trim()) {
    return String(clientRow.companyName).trim();
  }
  const sid = normalizeId(orderServiceId);
  const snapRes = await client.query(
    `SELECT company_name FROM public.additional_one_off_service_snapshots
     WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  const snapName = snapRes.rows[0]?.company_name;
  if (snapName != null && String(snapName).trim()) {
    return String(snapName).trim();
  }
  return null;
}

async function assertAdditionalOneOffAosOrderService(client, orderId, serviceId) {
  const { order, orderService } = await assertOrderServiceOnOrder(client, orderId, serviceId);
  const st = String(orderService.serviceType || '')
    .trim()
    .toLowerCase();
  if (st !== 'one_off') {
    const err = new Error(
      'This endpoint is only for additional one-off order services (service_type = one_off)'
    );
    err.statusCode = 400;
    throw err;
  }
  const serviceKey = String(orderService.serviceKey || '')
    .trim()
    .toLowerCase();
  if (!isAdditionalOneOffAosServiceKey(serviceKey)) {
    const err = new Error(
      'This endpoint is only for additional one-off services (service_key ending in _aos); use ongoing-missing-info-email or ongoing-return-email for ongoing services'
    );
    err.statusCode = 400;
    throw err;
  }
  return { order, orderService };
}

function formatComplianceFeeAmountForEmail(amount, currency = 'EUR') {
  if (amount == null || amount === '' || Number.isNaN(Number(amount))) return null;
  const n = Number(Number(amount).toFixed(2));
  const cur =
    String(currency || 'EUR')
      .trim()
      .toUpperCase() || 'EUR';
  if (cur === 'EUR') return `€${n.toFixed(2)}`;
  return `${cur} ${n.toFixed(2)}`;
}

/** Manual override via query, otherwise static demo link for preview. */
function resolveComplianceFeePaymentLink(overrideUrl) {
  const explicit =
    overrideUrl != null && String(overrideUrl).trim() ? String(overrideUrl).trim() : '';
  return explicit || COMPLIANCE_FEE_DEMO_PAYMENT_LINK;
}

function buildComplianceFeeDocsInvoiceBody(
  firstName,
  serviceDisplayName,
  amountLabel,
  paymentLink
) {
  const fn = firstName != null && String(firstName).trim() ? String(firstName).trim() : 'there';
  const svc =
    serviceDisplayName != null && String(serviceDisplayName).trim()
      ? String(serviceDisplayName).trim()
      : 'Compliance Fee';
  const amountLine =
    amountLabel != null && String(amountLabel).trim()
      ? `The fee for this service is ${String(amountLabel).trim()} (plus VAT where applicable).\n\n`
      : '';
  const paymentSection = `Please use the following link to view your invoice and complete payment:\n${paymentLink}\n\n`;
  return `Dear ${fn},

Please find attached the documents relating to your ${svc}.

${amountLine}${paymentSection}Where indicated on the documents, please sign and return clear scanned PDFs to us.

If you have already completed payment and returned the documents, please disregard this message.

If anything is unclear, reply to this email.

Kind regards,
Company Bureau – Compliance Team`;
}

async function assertOrderServiceOnOrder(client, orderId, serviceId) {
  const order = await orderRepo.findById(client, orderId);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = 404;
    throw err;
  }
  const orderService = await orderServiceRepo.findById(client, serviceId);
  if (!orderService) {
    const err = new Error('Order service not found');
    err.statusCode = 404;
    throw err;
  }
  if (!sameId(orderService.orderId, orderId)) {
    const err = new Error('Service does not belong to this order');
    err.statusCode = 400;
    throw err;
  }
  return { order, orderService };
}

async function getSignDocsSentToClientEmailPreview(orderId, serviceId) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const clientRow =
      order.clientId != null ? await clientRepo.findById(client, order.clientId) : null;
    const companyTypeAbbrev = resolveSignDocsCompanyTypeAbbrev(order, clientRow);
    const services = await orderServiceRepo.listByOrderId(client, orderId);
    const hasOngoingServices = services.some((s) => {
      if (s?.isActive === false) return false;
      return isOngoingOrderServiceType(s?.serviceType);
    });
    const hasBond = order?.bondRequired === true;
    const includeBondOrOngoingBlock = hasBond || hasOngoingServices;
    const message = buildSignDocsBody(companyTypeAbbrev, includeBondOrOngoingBlock);

    return {
      subject: SIGN_DOCS_STAGE_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      company_type_abbrev: companyTypeAbbrev,
      has_bond: hasBond,
      has_ongoing_services: hasOngoingServices,
      included_optional_bond_or_ongoing_sections: includeBondOrOngoingBlock,
    };
  } finally {
    client.release();
  }
}

/**
 * Short “sign and return” email for **ongoing/recurring** order lines only (formation uses
 * {@link getSignDocsSentToClientEmailPreview}).
 */
async function getOngoingSignDocsSentToClientEmailPreview(orderId, serviceId) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const st = normalizeServiceTypeForOngoing(orderService.serviceType);
    if (!isOngoingOrderServiceType(st)) {
      const err = new Error(
        'This endpoint is only for ongoing or recurring order services; use sign-docs-sent-to-client-email for formation'
      );
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }
    const firstName = deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildOngoingSignDocsSentBody(firstName, displayName);

    return {
      subject: ONGOING_SIGN_DOCS_SENT_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Short “sign and return” email for **additional one-off** (`*_aos`) order lines (portfolio / CoSec).
 * Formation uses {@link getSignDocsSentToClientEmailPreview}; ongoing uses
 * {@link getOngoingSignDocsSentToClientEmailPreview}.
 */
async function getAdditionalOneOffSignDocsSentToClientEmailPreview(orderId, serviceId) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }
    const firstName = deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildAdditionalOneOffSignDocsSentBody(firstName, displayName);
    const subject = formatAdditionalOneOffSignDocsSentSubject(displayName);

    return {
      subject,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Missing-information email for **additional one-off** (`*_aos`) lines (latest order+service client_note as bullets).
 */
async function getAdditionalOneOffMissingInfoEmailPreview(orderId, serviceId, firstNameOverride) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      orderId,
      serviceId
    );
    const bulletBlock =
      latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildAdditionalOneOffMissingInfoMessage(firstName, bulletBlock, displayName);

    return {
      subject: formatAdditionalOneOffMissingInfoSubject(displayName),
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      has_latest_note: Boolean(latestNote),
      latest_note_id: latestNote?.id ?? null,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Returned-application email for **additional one-off** (`*_aos`) lines.
 * Query `return_reason` must be `client` (latest order+service `client_notes` as bullet list).
 * When a returned stage exists on the line, activates it and reveals the application relodge cluster
 * (same pattern as late-fee-link email). Otherwise returns preview only (no workflow change).
 */
async function getAdditionalOneOffReturnEmailPreview(
  orderId,
  serviceId,
  firstNameOverride,
  returnReasonRaw,
  performedByUserId,
  stageHints = {}
) {
  const reasonInternal = normalizeAdditionalOneOffReturnReason(returnReasonRaw);
  if (!reasonInternal) {
    const err = new Error(
      'return_reason is required and must be "client" for additional one-off return emails (use incorporation-cro-return-email for formation / ppsn/ipn_discrepancy)'
    );
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  let automationPayload = null;
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );
    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const latestNote = await clientNotesRepo.findLatestByOrderIdAndServiceId(
      client,
      orderId,
      serviceId
    );
    const clientNoteSection =
      latestNote?.note != null ? buildBulletBlockFromNoteText(latestNote.note) : '';
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildAdditionalOneOffReturnClientMessage(
      firstName,
      clientNoteSection,
      displayName
    );

    const preview = {
      subject: formatAdditionalOneOffReturnSubject(displayName),
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      return_reason: 'client',
      has_latest_note: Boolean(latestNote),
      latest_note_id: latestNote?.id ?? null,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };

    const returnedStage = await findAdditionalOneOffReturnedCroStage(client, serviceId, serviceKey, {
      stageId: stageHints.stageId ?? null,
      stageKey: stageHints.stageKey ?? null,
    });
    if (!returnedStage) {
      return {
        ...preview,
        stage_activation_skipped: true,
        stage_skip_reason: 'returned_stage_not_found',
      };
    }
    if (returnedStage.status === 'cancelled') {
      const err = new Error('Returned (CRO) stage is cancelled');
      err.statusCode = 400;
      throw err;
    }

    const wasActiveBefore = returnedStage.status === 'active';
    await client.query('BEGIN');
    await activateOrderServiceStageInTransaction(
      client,
      serviceId,
      returnedStage.id,
      performedByUserId ?? null
    );
    const stageKeysToShow = await additionalOneOffReturnedClusterStageKeysToShow(
      client,
      serviceId,
      returnedStage.stageKey
    );
    await orderServiceStageRepo.setIsShownTrueForStageKeys(client, serviceId, stageKeysToShow);
    await client.query('COMMIT');

    if (!wasActiveBefore) {
      automationPayload = {
        orderServiceId: normalizeId(serviceId),
        orderServiceStageId: returnedStage.id,
        performedByUserId: performedByUserId ?? null,
      };
    }
    let automationResult = null;
    if (automationPayload) {
      try {
        automationResult = await taskAutomationService.runStageChangeAutomation(automationPayload);
      } catch (automationErr) {
        logger.warn('Additional one-off return email: stage automation failed', {
          orderId: normalizeId(orderId),
          serviceId: normalizeId(serviceId),
          stageId: returnedStage.id,
          message: automationErr?.message || String(automationErr),
        });
        automationResult = {
          processed: 0,
          skipped: 0,
          errors: [automationErr?.message || String(automationErr)],
        };
      }
    }

    const activatedStageRow = await orderServiceStageRepo.findById(client, returnedStage.id);
    const activeStageRow = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);
    const stages = await listOrderServiceStagesForApi(client, serviceId, orderService);
    const returnedIsCurrentActive =
      activatedStageRow?.status === 'active' &&
      activeStageRow != null &&
      sameId(activeStageRow.id, returnedStage.id);

    return {
      ...preview,
      stage_id: returnedStage.id,
      stage_key: activatedStageRow?.stageKey ?? returnedStage.stageKey ?? null,
      stage_status: activatedStageRow?.status ?? null,
      stage_activated: returnedIsCurrentActive,
      stage_activation_skipped: false,
      automation_scheduled: Boolean(automationPayload),
      automation_result: automationResult,
      current_stage_id: activeStageRow?.id ?? null,
      current_stage_key: activeStageRow?.stageKey ?? null,
      stages,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Late CRO penalty payment link email for **additional one-off** annual-return lines.
 * On success, activates the `late_fee_link_sent_*` / `late_payment_link_sent_*` stage (visible + active)
 * and reveals the companion `payment_received_*` stage in the checklist (visible, not activated).
 * Query: `late_payment_link`, `payment_link`, `first_name`, `company_name`.
 */
async function getAdditionalOneOffLateFeeLinkEmailPreview(
  orderId,
  serviceId,
  firstNameOverride,
  companyNameOverride,
  latePaymentLinkOverride,
  performedByUserId
) {
  const client = await pool.connect();
  let automationPayload = null;
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );
    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (!additionalOneOffAosSupportsLateFeeLinkEmail(serviceKey)) {
      const err = new Error(
        'Late fee link email is only available for first_annual_return_filing_aos and full_annual_return_filing_aos order services'
      );
      err.statusCode = 400;
      throw err;
    }

    const lateFeeStage = await findAdditionalOneOffLateFeeLinkSentStage(
      client,
      serviceId,
      serviceKey
    );
    if (!lateFeeStage) {
      const err = new Error('Late fee link sent stage not found for this order service');
      err.statusCode = 404;
      throw err;
    }
    if (lateFeeStage.status === 'cancelled') {
      const err = new Error('Late fee link sent stage is cancelled');
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const companyName = await resolveAdditionalOneOffCompanyNameForEmail(
      client,
      serviceId,
      clientRow,
      companyNameOverride
    );
    const paymentLink = resolveAdditionalOneOffLatePaymentLink(latePaymentLinkOverride);
    const message = buildAdditionalOneOffLateFeeLinkMessage(firstName, companyName, paymentLink);

    const wasActiveBefore = lateFeeStage.status === 'active';
    await activateOrderServiceStageInTransaction(
      client,
      serviceId,
      lateFeeStage.id,
      performedByUserId ?? null
    );
    const stageKeysToShow = await additionalOneOffLateFeeClusterStageKeysToShow(
      client,
      serviceId,
      serviceKey,
      lateFeeStage.stageKey
    );
    await orderServiceStageRepo.setIsShownTrueForStageKeys(client, serviceId, stageKeysToShow);

    await client.query(
      `UPDATE public.service_portfolios
       SET late_fee_link_sent_at = COALESCE(late_fee_link_sent_at, NOW()),
           current_stage = COALESCE($2, current_stage),
           updated_at = clock_timestamp()
       WHERE order_service_id = $1::uuid`,
      [normalizeId(serviceId), lateFeeStage.stageKey]
    );

    await client.query('COMMIT');

    if (!wasActiveBefore) {
      automationPayload = {
        orderServiceId: normalizeId(serviceId),
        orderServiceStageId: lateFeeStage.id,
        performedByUserId: performedByUserId ?? null,
      };
    }
    if (automationPayload) {
      taskAutomationService.scheduleStageChangeAutomation(automationPayload);
    }

    const stageRows = await orderServiceStageRepo.listByOrderServiceId(client, serviceId);
    const activatedStage = stageRows.find((s) => sameId(s.id, lateFeeStage.id));

    return {
      subject: ADDITIONAL_ONE_OFF_LATE_FEE_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      company_name: companyName,
      late_payment_link: paymentLink,
      late_payment_link_is_demo: !(
        latePaymentLinkOverride != null && String(latePaymentLinkOverride).trim()
      ),
      stage_id: lateFeeStage.id,
      stage_key: lateFeeStage.stageKey ?? null,
      stage_status: activatedStage?.status ?? 'active',
      stage_activated: true,
      stages: formatStagesForApiResponse(stageRows),
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Accounts Pending email for **full annual return filing** (`full_annual_return_filing_aos`).
 * Body varies by order-form financial statements pathway (A–D).
 */
async function getAdditionalOneOffAccountsPendingEmailPreview(
  orderId,
  serviceId,
  options = {}
) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (serviceKey !== FULL_ANNUAL_RETURN_FILING_AOS_KEY) {
      const err = new Error(
        'This endpoint is only for Full Annual Return Filing order services (service_key = full_annual_return_filing_aos)'
      );
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let clientName = deriveClientSalutationName(clientRow);
    if (options.clientNameOverride != null && String(options.clientNameOverride).trim()) {
      clientName = String(options.clientNameOverride).trim();
    }

    const firstName = deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const pathwayResolved = await resolveFullAnnualReturnAccountsPathway(client, orderService);
    let accountsPathway = pathwayResolved.accountsPathway;
    if (options.accountsPathwayOverride != null && String(options.accountsPathwayOverride).trim()) {
      const forced = resolveFinancialStatementsPathwayKey(
        options.accountsPathwayOverride,
        options.accountsPathwayOverride
      );
      if (forced) accountsPathway = forced;
    }

    const companyName = await resolveAdditionalOneOffCompanyNameForEmail(
      client,
      serviceId,
      clientRow,
      options.companyNameOverride
    );

    const links = {
      abQuestionnaireUrl: resolveAdditionalOneOffAbQuestionnaireLink(
        options.abQuestionnaireUrlOverride
      ),
      auditedDormantQuestionnaireUrl: resolveAdditionalOneOffAuditedDormantQuestionnaireLink(
        options.auditedDormantQuestionnaireUrlOverride
      ),
      accountsUploadUrl:
        options.accountsUploadUrlOverride != null &&
        String(options.accountsUploadUrlOverride).trim()
          ? String(options.accountsUploadUrlOverride).trim()
          : null,
    };

    const pathwayMeta = ACCOUNTS_PATHWAY_EMAIL_META[accountsPathway] || ACCOUNTS_PATHWAY_EMAIL_META.other;
    const message = buildFullAnnualReturnAccountsPendingEmailBody(
      clientName,
      companyName,
      accountsPathway,
      links
    );
    const subject = formatFullAnnualReturnAccountsPendingSubject(accountsPathway);

    return {
      subject,
      ...toOrderEmailPreviewFields(message),
      client_name: clientName,
      first_name: firstName,
      to,
      company_name: companyName,
      accounts_pathway: accountsPathway,
      accounts_pathway_letter: pathwayMeta.pathway_letter,
      accounts_pathway_label: pathwayMeta.pathway_label,
      financial_statements_option: pathwayResolved.financialStatementsOption,
      pathway_resolution_source: pathwayResolved.source,
      ab_questionnaire_link:
        accountsPathway === 'refer_local_accountant' ? links.abQuestionnaireUrl : null,
      audited_dormant_questionnaire_link:
        accountsPathway === 'dormant_audited_accounts'
          ? links.auditedDormantQuestionnaireUrl
          : null,
      accounts_upload_link:
        accountsPathway === 'accounts_ready' ? links.accountsUploadUrl : null,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
      stage_key: 'accounts_pending_full_annual_return_filing_aos',
    };
  } finally {
    client.release();
  }
}

/**
 * VIF Form Sent email for **IPN Application** (`ipn_application_aos`).
 * Includes dynamic VIF PDF link from `brochure_files` (aml-documents).
 */
async function getIpnApplicationVifFormSentEmailPreview(orderId, serviceId, clientNameOverride) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    const serviceKey = String(orderService.serviceKey || '').trim().toLowerCase();
    if (serviceKey !== IPN_APPLICATION_AOS_KEY) {
      const err = new Error(
        'This endpoint is only for IPN Application order services (service_key = ipn_application_aos)'
      );
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let clientName = deriveClientSalutationName(clientRow);
    if (clientNameOverride != null && String(clientNameOverride).trim()) {
      clientName = String(clientNameOverride).trim();
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const vifBrochure = await resolveVifFormBrochureFile(client);
    if (!vifBrochure?.fileUrl) {
      const err = new Error(
        'VIF form file not found in brochure_files (folder: aml-documents). Upload VIF Form.pdf first.'
      );
      err.statusCode = 404;
      throw err;
    }

    const vifFormUrl = String(vifBrochure.fileUrl).trim();
    const message = buildIpnApplicationVifFormSentEmailBody(
      clientName,
      vifFormUrl,
      vifBrochure.fileName
    );
    const stage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      normalizeId(serviceId),
      VIF_FORM_SENT_STAGE_KEY
    );

    return {
      subject: IPN_APPLICATION_VIF_FORM_SENT_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      client_name: clientName,
      first_name: deriveFirstNameFromClient(clientRow),
      to,
      vif_form_url: vifFormUrl,
      vif_form_file_name: vifBrochure.fileName ?? null,
      vif_form_brochure_id: vifBrochure.id ?? null,
      stage_id: stage?.id ?? null,
      stage_key: VIF_FORM_SENT_STAGE_KEY,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * CRO registration complete email for **additional one-off** (`*_aos`) order lines (Registered stage).
 */
async function getAdditionalOneOffRegisteredEmailPreview(orderId, serviceId, clientNameOverride) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let clientName = deriveClientSalutationName(clientRow);
    if (clientNameOverride != null && String(clientNameOverride).trim()) {
      clientName = String(clientNameOverride).trim();
    }

    const firstName = deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildAdditionalOneOffRegisteredBody(clientName, displayName);
    const subject = formatAdditionalOneOffRegisteredSubject(displayName);

    return {
      subject,
      ...toOrderEmailPreviewFields(message),
      client_name: clientName,
      first_name: firstName,
      to,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * CRO submission confirmation for **additional one-off** (`*_aos`) order lines (Submitted stage).
 */
async function getAdditionalOneOffSubmittedToCroEmailPreview(orderId, serviceId) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertAdditionalOneOffAosOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }
    const clientName = deriveClientSalutationName(clientRow);
    const firstName = deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;
    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : orderService.serviceKey || null;
    const message = buildAdditionalOneOffSubmittedToCroBody(clientName, displayName);
    const subject = formatAdditionalOneOffSubmittedToCroSubject(displayName);

    return {
      subject,
      ...toOrderEmailPreviewFields(message),
      client_name: clientName,
      first_name: firstName,
      to,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Compliance Fee only: documents + invoice / payment link email preview.
 * Query: `payment_url` or `payment_link` (override), `first_name` (override).
 */
async function getComplianceFeeDocsInvoiceEmailPreview(
  orderId,
  serviceId,
  firstNameOverride,
  paymentUrlOverride
) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertOrderServiceOnOrder(client, orderId, serviceId);
    const serviceKey = String(orderService.serviceKey || '')
      .trim()
      .toLowerCase();
    if (serviceKey !== COMPLIANCE_FEE_KEY) {
      const err = new Error(
        'This endpoint is only for Compliance Fee order services (service_key = compliance_fee)'
      );
      err.statusCode = 400;
      throw err;
    }
    if (orderService.isActive === false) {
      const err = new Error('Order service is not active');
      err.statusCode = 400;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let firstName = 'there';
    if (firstNameOverride != null && String(firstNameOverride).trim()) {
      firstName = String(firstNameOverride).trim();
    } else if (clientRow) {
      firstName = deriveFirstNameFromClient(clientRow);
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const displayName =
      orderService.serviceName != null && String(orderService.serviceName).trim()
        ? String(orderService.serviceName).trim()
        : 'Compliance Fee';

    const currency =
      orderService.rawSourceJson &&
      typeof orderService.rawSourceJson === 'object' &&
      orderService.rawSourceJson.currency
        ? String(orderService.rawSourceJson.currency)
        : 'EUR';

    const amountLabel = formatComplianceFeeAmountForEmail(orderService.serviceCost, currency);
    const paymentLink = resolveComplianceFeePaymentLink(paymentUrlOverride);
    const message = buildComplianceFeeDocsInvoiceBody(
      firstName,
      displayName,
      amountLabel,
      paymentLink
    );

    return {
      subject: COMPLIANCE_FEE_DOCS_INVOICE_EMAIL_SUBJECT,
      ...toOrderEmailPreviewFields(message),
      first_name: firstName,
      to,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
      service_cost: orderService.serviceCost ?? null,
      amount_label: amountLabel,
      currency,
      payment_link: paymentLink,
      order_code: order.orderCode ?? null,
      payment_link_is_demo: !paymentUrlOverride,
    };
  } finally {
    client.release();
  }
}

function escapeHtmlEmail(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function linkifyEscapedHtml(escaped) {
  return escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );
}

function convertPlainTextFragmentToHtml(text) {
  if (!text) return '';
  const paragraphs = String(text).split(/\n{2,}/);
  return paragraphs
    .map((para) => {
      const lines = para.split(/\n/).map((line) => line.replace(/\s+$/, ''));
      const nonEmpty = lines.filter((line) => line.length > 0);
      if (!nonEmpty.length) return '';

      const chunks = [];
      let bulletBuffer = [];
      let textBuffer = [];

      const flushBullets = () => {
        if (!bulletBuffer.length) return;
        chunks.push(
          `<ul>${bulletBuffer
            .map(
              (line) =>
                `<li>${linkifyEscapedHtml(escapeHtmlEmail(line.replace(/^[*•]\s+/, '')))}</li>`
            )
            .join('')}</ul>`
        );
        bulletBuffer = [];
      };

      const flushText = () => {
        if (!textBuffer.length) return;
        const inner = textBuffer.map((line) => linkifyEscapedHtml(escapeHtmlEmail(line))).join('<br>');
        chunks.push(`<p>${inner}</p>`);
        textBuffer = [];
      };

      for (const line of lines) {
        if (!line) continue;
        if (/^[*•]\s+/.test(line)) {
          flushText();
          bulletBuffer.push(line);
        } else {
          flushBullets();
          textBuffer.push(line);
        }
      }
      flushBullets();
      flushText();
      return chunks.join('');
    })
    .join('');
}

function wrapOrderEmailHtml(innerHtml) {
  const body = innerHtml || '<p></p>';
  if (/<!DOCTYPE\s+html/i.test(body) || /<html[\s>]/i.test(body)) {
    return body;
  }
  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
${body}
</body>
</html>`;
}

/** Convert dynamic order email plain text (or partial HTML) for API preview fields. */
function plainTextEmailToHtml(plainText) {
  const raw = String(plainText || '');
  if (!raw.trim()) return wrapOrderEmailHtml('');

  if (/<(?:p|div|ul|ol|li|br|html|body)\b/i.test(raw)) {
    return wrapOrderEmailHtml(raw);
  }

  if (/<a\s[\s\S]*?<\/a>/i.test(raw)) {
    const parts = raw.split(/(<a\s[\s\S]*?<\/a>)/gi);
    const converted = parts
      .map((part) => (/^<a\s/i.test(part) ? part : convertPlainTextFragmentToHtml(part)))
      .join('');
    return wrapOrderEmailHtml(converted);
  }

  return wrapOrderEmailHtml(convertPlainTextFragmentToHtml(raw));
}

function toOrderEmailPreviewFields(plainBody) {
  const messageHtml = plainTextEmailToHtml(plainBody);
  return {
    message: messageHtml,
    message_body: messageHtml,
  };
}

function formationServiceLabelFromOrderFormValue(raw) {
  if (raw == null || raw === '') return '';
  const s = String(raw).trim();
  if (!s) return '';
  const pipe = s.indexOf('|');
  return (pipe >= 0 ? s.slice(0, pipe) : s).trim();
}

/** Company formation portal option `formation_service` (e.g. "Digital Package + Company Seal-€205"). */
function isDigitalPackFromFormationService(rawFormationService) {
  const label = formationServiceLabelFromOrderFormValue(rawFormationService).toLowerCase();
  if (!label) return null;
  return label.includes('digital package') || label.includes('digital pack');
}

function findActiveCompanyFormationService(servicesForOrder) {
  const list = Array.isArray(servicesForOrder) ? servicesForOrder : [];
  return (
    list.find(
      (s) =>
        s &&
        String(s.serviceKey || '').trim().toLowerCase() === 'company_formation' &&
        s.isActive !== false
    ) || null
  );
}

function resolveFormationServiceFromCompanyFormationOrderForm(servicesForOrder, latestRevision) {
  const companyFormationSvc = findActiveCompanyFormationService(servicesForOrder);
  const snap =
    latestRevision?.metaJsonSnapshot && typeof latestRevision.metaJsonSnapshot === 'object'
      ? latestRevision.metaJsonSnapshot
      : null;
  return (
    snap?.formation_service ?? companyFormationSvc?.rawSourceJson?.formation_service ?? null
  );
}

function resolveCompanyFormationPdfPack(orderRow, servicesForOrder, latestRevision) {
  const companyFormationSvc = findActiveCompanyFormationService(servicesForOrder);
  if (!companyFormationSvc) {
    return { isDigitalPack: orderRow?.isDigitalPack ?? null, pdfPackSentType: null };
  }

  const formationServiceRaw = resolveFormationServiceFromCompanyFormationOrderForm(
    servicesForOrder,
    latestRevision
  );
  const fromFormationService = isDigitalPackFromFormationService(formationServiceRaw);
  if (fromFormationService === true) {
    return { isDigitalPack: true, pdfPackSentType: 'PDF Pack Sent- Digital' };
  }
  if (fromFormationService === false) {
    return { isDigitalPack: false, pdfPackSentType: 'PDF Pack Sent- Standard' };
  }

  const isDigitalPack = resolvePdfPackIsDigital(orderRow, companyFormationSvc, formationServiceRaw);
  return {
    isDigitalPack,
    pdfPackSentType: isDigitalPack ? 'PDF Pack Sent- Digital' : 'PDF Pack Sent- Standard',
  };
}

function resolvePdfPackIsDigital(orderRow, orderServiceRow, formationServiceRaw) {
  if (orderRow?.isDigitalPack === true) return true;
  if (orderRow?.isDigitalPack === false) return false;

  const fsRaw =
    formationServiceRaw ??
    (orderServiceRow?.rawSourceJson && typeof orderServiceRow.rawSourceJson === 'object'
      ? orderServiceRow.rawSourceJson.formation_service
      : null);
  const fromFormationService = isDigitalPackFromFormationService(fsRaw);
  if (fromFormationService === true) return true;
  if (fromFormationService === false) return false;

  const raw = orderServiceRow?.rawSourceJson;
  if (raw && typeof raw === 'object') {
    if (raw.is_digital_pack === true || raw.isDigitalPack === true) return true;
    if (raw.is_digital_pack === false || raw.isDigitalPack === false) return false;
  }
  const st = String(orderRow?.serviceType || orderServiceRow?.serviceType || '')
    .trim()
    .toLowerCase();
  if (st === 'digital') return true;
  return false;
}

function buildPdfPackStandardHtml(firstName) {
  const fn = firstName || 'there';
  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
<p>Dear ${fn},</p>
<p>Further to our email, please find attached a PDF copy of the following documents for the above named company:</p>
<ul>
  <li>Certificate of Incorporation</li>
  <li>Company Constitution</li>
  <li>Company Registers</li>
</ul>
<p>Please note that digital certificates have replaced paper certificates.</p>
<p>The original hard copies of the Certificate of Incorporation, Company Constitution, Board Meeting Minutes, Share/Member Certificate(s) and the Company Seal will be forwarded to the address listed on your original order by Express Post.</p>
<p>Please note that the Certificate is a very important document and ensure you save it accordingly. The PDF document contains a coloured banner at the top of the screen which confirms that it has been digitally signed as certified by the CRO. This assures the recipient that the document is authentic, comes from a source (CRO) that has been independently verified, and has not been tampered with.</p>
<p>Please note that the company's first annual return is due exactly 6 months after the date of incorporation. Please take note of this important deadline as failure to do so will result in penalty fees and possible involuntary strike off of the company. The Directors are encouraged to update the contact email address of the company on CORE.ie to ensure no Annual Return Reminders or other electronic CRO correspondence are missed.</p>
<p>All newly incorporated companies have 5 months from their incorporation date to file their beneficial ownership information with the Register of Beneficial Ownership and Company Bureau can assist you with this filing. Please find more information and link to order this service online <a href="https://www.companyformations.ie/company-secretarial/filing-of-beneficial-owners-with-crbo/" target="_blank" rel="noopener noreferrer">here</a>.</p>
<p>Kind regards,<br>Company Bureau - Formation Team</p>
</body>
</html>`;
}

function buildPdfPackDigitalHtml(firstName) {
  const fn = firstName || 'there';
  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
<p>Dear ${fn},</p>
<p>I am pleased to enclose the following documents relating to the formation of the above company:</p>
<ul>
  <li>Copy of Certificate of Incorporation</li>
  <li>A Copy of the Company Constitution</li>
  <li>Share Certificate(s)</li>
  <li>Minutes of Directors First Board Meeting</li>
</ul>
<p>Please note that digital certificates have replaced paper certificates.</p>
<p>Please note that the Certificate is a very important document and ensure you save it accordingly. The PDF document contains a coloured banner at the top of the screen which confirms that it has been digitally signed as certified by the CRO. This assures the recipient that the document is authentic, comes from a source (CRO) that has been independently verified, and has not been tampered with.</p>
<p>Please note that your company is required under the Companies Act 2014 to have a seal, which can be ordered directly via our website <a href="https://www.companyformations.ie/" target="_blank" rel="noopener noreferrer">here</a>.</p>
<p>Please note that the company's first annual return is due exactly 6 months after the date of incorporation. Please take note of this important deadline as failure to do so will result in penalty fees and possible involuntary strike off of the company. The Directors are encouraged to update the contact email address of the company on CORE.ie to ensure no Annual Return Reminders or other electronic CRO correspondence are missed.</p>
<p>All newly incorporated companies have 5 months from their incorporation date to file their beneficial ownership information with the Register of Beneficial Ownership and Company Bureau can assist you with this filing. Please find more information and link to order this service online <a href="https://www.companyformations.ie/company-secretarial/filing-of-beneficial-owners-with-crbo/" target="_blank" rel="noopener noreferrer">here</a>.</p>
<p>I trust that the above is to your satisfaction, but should you have any further queries please do not hesitate to contact me. May I also take this opportunity to thank you for doing business with Company Bureau.</p>
<p>If you've had a positive experience with us, we'd really appreciate a quick review. It only takes a couple of minutes-just visit our <a href="https://ie.trustpilot.com/review/www.companyformations.ie" target="_blank" rel="noopener noreferrer">Trustpilot</a> or <a href="https://g.page/r/CWKoS2Xszl5REAE/review" target="_blank" rel="noopener noreferrer">Google</a> listing and click "Write a review."</p>
<p>Your feedback helps us continue providing the best possible service. Thank you in advance!</p>
<p>Kind regards,<br>Company Bureau - Formation Team</p>
</body>
</html>`;
}

async function getPdfPackSentEmailPreview(orderId, serviceId, firstNameOverride) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, orderId)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }
    const clientRow =
      order.clientId != null ? await clientRepo.findById(client, order.clientId) : null;
    const firstName =
      firstNameOverride != null && String(firstNameOverride).trim()
        ? String(firstNameOverride).trim()
        : deriveFirstNameFromClient(clientRow);
    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;
    const [services, latestRevision] = await Promise.all([
      orderServiceRepo.listByOrderId(client, orderId),
      orderFormRevisionHistoryRepo.findLatestByOrderId(client, orderId),
    ]);
    const pdfPack = resolveCompanyFormationPdfPack(order, services, latestRevision);
    const isDigitalPack =
      pdfPack.isDigitalPack != null
        ? pdfPack.isDigitalPack
        : resolvePdfPackIsDigital(order, orderService);
    const messageHtml = isDigitalPack
      ? buildPdfPackDigitalHtml(firstName)
      : buildPdfPackStandardHtml(firstName);
    return {
      subject: PDF_PACK_SENT_EMAIL_SUBJECT,
      pack_type: isDigitalPack ? 'digital' : 'standard',
      is_digital_pack: isDigitalPack,
      first_name: firstName,
      to,
      message: messageHtml,
      message_body: messageHtml,
      message_html: messageHtml,
    };
  } finally {
    client.release();
  }
}

async function getOrderKpis(period, startDateParam, endDateParam) {
  const resolved = resolveKpiDateRange(period, startDateParam, endDateParam);
  if (resolved.error) {
    const err = new Error(resolved.error);
    err.statusCode = 400;
    throw err;
  }
  const { startDate, endDate } = resolved;
  const client = await pool.connect();
  try {
    const counts = await orderRepo.getKpiCounts(client, startDate, endDate);
    const numberOfDays = Math.round((startOfDay(endDate) - startDate) / DAY_MS) + 1;
    return {
      allOrders: counts.allOrders || 0,
      inProgressOrders: counts.inProgressOrders || 0,
      notStartedOrders: counts.notStartedOrders || 0,
      completedOrders: counts.completedOrders || 0,
      cancelledOrders: counts.cancelledOrders || 0,
      numberOfDays,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
    };
  } finally {
    client.release();
  }
}

module.exports = {
  getById,
  getByIdWithClient,
  getListStyleOrderById,
  transferOrderToClient,
  list,
  search,
  listForEmailCampaignSearch,
  listByClientId,
  getServices,
  addServicesToOrder,
  listAvailableSubServicesForOrder,
  getOrderAmlSummary,
  getOrderAmlComplianceState,
  getServiceStages,
  assignService,
  activateOrderServiceStage,
  activateOrderServiceStageInTransaction,
  applyStageAction,
  getOrderActivity,
  getOrderActivitiesForSection,
  getOrderKpis,
  getIncorporationAdditionalInfoEmailPreview,
  getOngoingMissingInfoEmailPreview,
  getIncorporationCroReturnEmailPreview,
  getOngoingReturnEmailPreview,
  getCompanySealOrderEmailPreview,
  getSignDocsSentToClientEmailPreview,
  getOngoingSignDocsSentToClientEmailPreview,
  getAdditionalOneOffSignDocsSentToClientEmailPreview,
  getAdditionalOneOffSubmittedToCroEmailPreview,
  getAdditionalOneOffRegisteredEmailPreview,
  getAdditionalOneOffMissingInfoEmailPreview,
  getAdditionalOneOffReturnEmailPreview,
  getAdditionalOneOffLateFeeLinkEmailPreview,
  getAdditionalOneOffAccountsPendingEmailPreview,
  getIpnApplicationVifFormSentEmailPreview,
  getComplianceFeeDocsInvoiceEmailPreview,
  getAutoTasksByOrderServiceStage,
  getPdfPackSentEmailPreview,
  updateOrderServiceCompanyIncorporation,
  submitOrderServiceArd,
  updateOrderServicePortfolioIsPaid,
  updateComplianceFeeServiceCost,
  updateOrderServiceIpn,
  assignOrderServiceShelfDirector,
  releaseOrderServiceShelfDirector,
};