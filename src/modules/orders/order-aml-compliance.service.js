const { normalizeId, isValidId, idKey } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderFormRevisionHistoryRepo = require('../../database/repositories/order-form-revision-history.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const clientRepo = require('../../database/repositories/client.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const amlProfileRepo = require('../../database/repositories/aml-profile.repository');
const logger = require('../../infrastructure/logger/logger');
const { hasAmlHqCredentials } = require('../../config/aml-hq-credentials');
const {
  parseAmlComplianceRequiredInput,
  isAmlComplianceRequiredForOrder,
  isAmlComplianceWaivedForOrder,
  isOrderAmlNotRequired,
  buildAmlNotRequiredUiSummary,
  buildMetaJsonForOrderAml,
  extractPaAmlSnapshotFromMeta,
  resolveOrderAmlListStatus,
  resolveAmlComplianceRequiredForListDisplay,
  hasFirstOrderFormRevisionSummary,
  isOrderAmlEligibleForList,
} = require('./order-aml-compliance.helper');
const {
  orderActiveServicesRequireAmlProfile,
  loadActiveTemplateRequiresAmlMap,
  batchServicesRequireAmlProfileForOrders,
} = require('./order-aml-requires-profile.util');

function activeOrderServiceLines(lines) {
  return (lines || []).filter(
    (line) => line && line.isActive !== false && String(line.status || '').toLowerCase() !== 'cancelled'
  );
}

function computeServiceMixFromLines(lines) {
  const active = activeOrderServiceLines(lines);
  const hasOngoingOrderServices = active.some((line) =>
    ['ongoing', 'recurring'].includes(String(line.serviceType || '').toLowerCase())
  );
  const hasOneOffOrderServices = active.some(
    (line) => String(line.serviceType || '').toLowerCase() === 'one_off'
  );
  return { hasOngoingOrderServices, hasOneOffOrderServices };
}

/**
 * Load order-scoped meta for AML (revision snapshot + pa_aml on order row).
 */
async function loadOrderAmlContext(dbClient, orderId) {
  const oid = normalizeId(orderId);
  const order = await orderRepo.findById(dbClient, oid);
  if (!order) return null;

  const revision = await orderFormRevisionHistoryRepo.findLatestByOrderId(dbClient, oid);
  let revisionMeta = revision?.metaJsonSnapshot ?? null;
  if (!revisionMeta && order.leadId) {
    const submission = await orderFormSubmissionRepo.findLatestByLead(dbClient, order.leadId);
    revisionMeta = submission?.metaJson ?? null;
  }

  const metaJson = buildMetaJsonForOrderAml(revisionMeta, order.paAmlSnapshotJson);
  const lines = await orderServiceRepo.listByOrderId(dbClient, oid);
  const mix = computeServiceMixFromLines(lines);

  let clientRow = null;
  let leadFull = null;
  if (order.clientId) {
    clientRow = await clientRepo.findById(dbClient, order.clientId);
  }
  if (order.leadId) {
    leadFull = await leadRepo.findById(dbClient, order.leadId);
  }

  return {
    order,
    metaJson,
    clientRow,
    leadFull,
    ...mix,
  };
}

/**
 * Build ensureAmlProfileForClient context for a specific order.
 */
async function buildAmlEnsureContextForOrder(dbClient, orderId, source = 'order_aml_compliance') {
  const ctx = await loadOrderAmlContext(dbClient, orderId);
  if (!ctx?.order?.clientId) {
    const err = new Error('Order has no linked client');
    err.statusCode = 400;
    throw err;
  }
  return {
    metaJson: ctx.metaJson,
    leadId: ctx.order.leadId ?? null,
    orderId: ctx.order.id,
    contactEmail: ctx.leadFull?.email || ctx.clientRow?.email || null,
    source,
    hasOngoingOrderServices: ctx.hasOngoingOrderServices,
    hasOneOffOrderServices: ctx.hasOneOffOrderServices,
  };
}

async function waiveAmlComplianceForOrder(dbClient, orderId) {
  await orderRepo.setAmlSyncedAfterFirstOrderFormRevision(dbClient, orderId, true);
}

/**
 * Run AML ensure when staff marked compliance required for this order.
 */
async function triggerAmlEnsureForOrderIfEligible(orderId, userId, source = 'order_aml_compliance') {
  const oid = normalizeId(orderId);
  if (!oid || !isValidId(oid)) {
    const err = new Error('order_id is required and must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }
  if (!hasAmlHqCredentials()) {
    return { triggered: false, reason: 'aml_credentials_missing' };
  }

  const dbClient = await pool.connect();
  let shouldRun = false;
  let clientId = null;
  let amlContext = null;
  try {
    const order = await orderRepo.findById(dbClient, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }
    if (!isAmlComplianceRequiredForOrder(order)) {
      return { triggered: false, reason: 'aml_not_required_for_order' };
    }

    const servicesRequireAml = await orderActiveServicesRequireAmlProfile(dbClient, oid);
    if (!servicesRequireAml) {
      return { triggered: false, reason: 'services_do_not_require_aml' };
    }

    if (order.amlSyncedAfterFirstOrderFormRevision === true) {
      return { triggered: false, reason: 'aml_already_synced_for_order' };
    }
    if (!order.clientId) {
      return { triggered: false, reason: 'order_has_no_client' };
    }
    shouldRun = true;
    clientId = normalizeId(order.clientId);
    amlContext = await buildAmlEnsureContextForOrder(dbClient, oid, source);
  } finally {
    dbClient.release();
  }

  if (!shouldRun || !clientId) {
    return { triggered: false, reason: 'not_eligible' };
  }

  const amlOrchestration = require('../aml/aml-orchestration.service');
  const result = await amlOrchestration.ensureAmlProfileForClient(clientId, amlContext);

  const markClient = await pool.connect();
  try {
    await orderRepo.setAmlSyncedAfterFirstOrderFormRevision(markClient, oid, true);
  } finally {
    markClient.release();
  }

  return { triggered: true, clientId, result };
}

async function getOrderAmlComplianceState(orderIdInput) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a valid UUID');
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
    const ctx = await loadOrderAmlContext(client, orderId);
    const servicesRequireAml = await orderActiveServicesRequireAmlProfile(client, orderId);
    const amlNotRequired = isOrderAmlNotRequired(order, servicesRequireAml);
    return {
      orderId: order.id,
      orderCode: order.orderCode,
      clientId: order.clientId ?? null,
      servicesRequireAml,
      amlNotRequired,
      amlComplianceRequired: order.amlComplianceRequired ?? null,
      amlComplianceDecidedAt: order.amlComplianceDecidedAt ?? null,
      amlComplianceDecidedByUserId: order.amlComplianceDecidedByUserId ?? null,
      deferAmlUntilFirstOrderFormEdit: order.deferAmlUntilFirstOrderFormEdit === true,
      amlSyncedAfterFirstOrderFormRevision: order.amlSyncedAfterFirstOrderFormRevision === true,
      paAmlSnapshot: order.paAmlSnapshotJson ?? extractPaAmlSnapshotFromMeta(ctx?.metaJson),
      isAmlComplianceWaived: isAmlComplianceWaivedForOrder(order),
      isAmlComplianceRequired: isAmlComplianceRequiredForOrder(order),
    };
  } finally {
    client.release();
  }
}

async function getOrderAmlSummary(orderIdInput, options = {}) {
  const orderId = normalizeId(orderIdInput);
  if (!orderId || !isValidId(orderId)) {
    const err = new Error('order_id is required and must be a valid UUID');
    err.statusCode = 400;
    throw err;
  }

  const amlOrchestration = require('../aml/aml-orchestration.service');
  const syncIdvQuery = options.syncIdvQuery ?? options.sync_idv;
  const raw = await amlOrchestration.getAmlSummaryForOrder(orderId, { syncIdvQuery });

  if (raw?.orderContext?.amlNotRequired === true) {
    return amlOrchestration.formatAmlSummaryForClientApi(raw, buildAmlNotRequiredUiSummary());
  }

  return amlOrchestration.formatAmlSummaryForClientApi(raw);
}

/**
 * Persist order-form PA AML snapshot when an order row is created from submission meta.
 */
async function persistPaAmlSnapshotOnOrder(dbClient, orderId, metaJson) {
  const snap = extractPaAmlSnapshotFromMeta(metaJson);
  if (!snap) return;
  await orderRepo.setPaAmlSnapshotJson(dbClient, orderId, snap);
}

/**
 * Apply staff AML compliance choice during order-form revision (optional body field).
 */
async function applyAmlComplianceFromRevisionBody(dbClient, orderId, rawBody, userId) {
  if (!rawBody || typeof rawBody !== 'object') return null;
  const required = parseAmlComplianceRequiredInput(
    rawBody.aml_compliance_required ?? rawBody.amlComplianceRequired
  );
  if (required === null) return null;

  await orderRepo.setAmlComplianceRequired(dbClient, orderId, required, userId ?? null);
  if (required === false) {
    await waiveAmlComplianceForOrder(dbClient, orderId);
  }
  return required;
}

/**
 * Whether first revision should trigger AML (requires_aml templates + staff required).
 */
function shouldTriggerAmlOnFirstRevision(orderRow, servicesRequireAml) {
  if (servicesRequireAml !== true) return false;
  if (!orderRow || orderRow.amlSyncedAfterFirstOrderFormRevision === true) return false;
  if (isAmlComplianceWaivedForOrder(orderRow)) return false;
  return isAmlComplianceRequiredForOrder(orderRow);
}

/**
 * True when AML was required for this order, sync completed, and a client aml_profiles row exists.
 * @param {import('pg').PoolClient} dbClient
 * @param {object} orderRow
 * @param {boolean} servicesRequireAml
 */
async function orderHasAmlComplianceProfile(dbClient, orderRow, servicesRequireAml) {
  if (isOrderAmlNotRequired(orderRow, servicesRequireAml)) return false;
  if (orderRow?.amlComplianceRequired !== true) return false;
  if (orderRow?.amlSyncedAfterFirstOrderFormRevision !== true) return false;
  if (!orderRow?.clientId) return false;
  const profile = await amlProfileRepo.findByClientId(dbClient, orderRow.clientId);
  return Boolean(profile?.id);
}

/**
 * Attach simplified AML list status to order search/list rows.
 * @param {import('pg').PoolClient} dbClient
 * @param {object[]} orders — raw repo rows (pre-API map)
 * @param {Map<string, object[]>} servicesByOrderId — idKey(orderId) → order service lines
 */
async function enrichOrdersWithAmlListStatus(dbClient, orders, servicesByOrderId) {
  if (!Array.isArray(orders) || !orders.length) return [];

  const orderIds = orders.map((o) => o.id).filter(Boolean);
  const [revisionByOrder, templateRequiresAmlMap] = await Promise.all([
    orderFormRevisionHistoryRepo.getRevisionSummaryByOrderIds(dbClient, orderIds),
    loadActiveTemplateRequiresAmlMap(dbClient),
  ]);

  const servicesRequireAmlByOrder = batchServicesRequireAmlProfileForOrders(
    servicesByOrderId,
    templateRequiresAmlMap
  );

  const clientIdsForProfiles = [];
  for (const order of orders) {
    const oid = idKey(order.id);
    const revisionSummary = revisionByOrder.get(oid);
    const servicesRequireAml = servicesRequireAmlByOrder.get(oid) === true;
    if (
      isOrderAmlEligibleForList(order, servicesRequireAml) &&
      hasFirstOrderFormRevisionSummary(revisionSummary) &&
      order.clientId
    ) {
      clientIdsForProfiles.push(order.clientId);
    }
  }

  const profilesByClientId = await amlProfileRepo.findByClientIds(dbClient, clientIdsForProfiles);

  return orders.map((order) => {
    const oid = idKey(order.id);
    const revisionSummary = revisionByOrder.get(oid);
    const servicesRequireAml = servicesRequireAmlByOrder.get(oid) === true;
    const amlProfile = order.clientId ? profilesByClientId.get(idKey(order.clientId)) ?? null : null;
    const amlListStatus = resolveOrderAmlListStatus(order, {
      servicesRequireAml,
      hasFirstRevisionSummary: hasFirstOrderFormRevisionSummary(revisionSummary),
      amlProfile,
    });
    return {
      ...order,
      ...amlListStatus,
      amlComplianceRequired: resolveAmlComplianceRequiredForListDisplay(
        order,
        amlListStatus.amlStatusKey
      ),
    };
  });
}

module.exports = {
  loadOrderAmlContext,
  buildAmlEnsureContextForOrder,
  waiveAmlComplianceForOrder,
  triggerAmlEnsureForOrderIfEligible,
  getOrderAmlComplianceState,
  getOrderAmlSummary,
  persistPaAmlSnapshotOnOrder,
  applyAmlComplianceFromRevisionBody,
  shouldTriggerAmlOnFirstRevision,
  orderHasAmlComplianceProfile,
  enrichOrdersWithAmlListStatus,
  parseAmlComplianceRequiredInput,
};
