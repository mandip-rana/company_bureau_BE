/**
 * Order / service completion rules (single source of truth):
 *
 * 1. Service completion — active stage is the final actionable stage AND no pending stage exists after it
 *    → order_services.status = 'completed'
 *
 * 2. Order completion — every line with is_active = true has status = 'completed'
 *    → orders.status = 'completed' (via recompute_order_status_from_services)
 *
 * 3. Order reopen — a new or reactivated active line is not completed (e.g. order-form revision adds a service)
 *    → orders.status = in_progress (DB recompute; client activity when status flips completed → in_progress)
 */

const { normalizeId } = require('../../shared/utils/id.util.js');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceStageEventRepo = require('../../database/repositories/order-service-stage-event.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const { scheduleCommissionSync } = require('../commission/commission-line-sync.service');

/** Stages that participate in workflow progression (skipped/cancelled are ignored for "final actionable"). */
function isActionableStage(stage) {
  if (!stage) return false;
  const st = String(stage.status || '').toLowerCase();
  if (st === 'cancelled' || st === 'skipped') return false;
  return st === 'pending' || st === 'active' || st === 'completed';
}

function getFinalActionableSequenceNo(stages) {
  const actionable = (stages || []).filter(isActionableStage);
  if (!actionable.length) return null;
  return Math.max(...actionable.map((s) => Number(s.sequenceNo) || 0));
}

function hasPendingStageAfter(stages, afterSequenceNo) {
  const after = Number(afterSequenceNo);
  if (Number.isNaN(after)) return false;
  return (stages || []).some(
    (s) => s && String(s.status || '').toLowerCase() === 'pending' && Number(s.sequenceNo) > after
  );
}

/**
 * Service completion rule: active stage is the last actionable step and nothing pending follows.
 */
function isServiceAtFinalActiveStage(stages, activeStage) {
  if (!activeStage || String(activeStage.status || '').toLowerCase() !== 'active') {
    return false;
  }
  const activeSeq = Number(activeStage.sequenceNo);
  if (Number.isNaN(activeSeq)) return false;
  const finalSeq = getFinalActionableSequenceNo(stages);
  if (finalSeq == null || activeSeq !== finalSeq) return false;
  return !hasPendingStageAfter(stages, activeSeq);
}

async function syncOrderServiceCompletionFromStages(client, serviceId, performedByUserId = null) {
  const service = await orderServiceRepo.findById(client, serviceId);
  if (!service || service.isActive === false || service.status === 'cancelled') {
    return { changed: false, service };
  }

  const stages = await orderServiceStageRepo.listByOrderServiceId(client, serviceId);
  const activeStage = stages.find((s) => String(s.status || '').toLowerCase() === 'active') || null;
  const atFinal = isServiceAtFinalActiveStage(stages, activeStage);

  if (atFinal && service.status !== 'completed') {
    await orderServiceRepo.updateStatus(client, serviceId, 'completed');
    await orderServiceStageEventRepo.create(client, {
      orderServiceId: serviceId,
      fromStageId: activeStage?.id ?? null,
      toStageId: activeStage?.id ?? null,
      action: 'service_completed',
      note: 'Service marked completed (final actionable stage active, no pending stages after)',
      metadata: {
        stageKey: activeStage?.stageKey ?? null,
        stageName: activeStage?.stageName ?? null,
        sequenceNo: activeStage?.sequenceNo ?? null,
      },
      performedByUserId: performedByUserId ?? null,
    });
    const updated = await orderServiceRepo.findById(client, serviceId);
    await scheduleCommissionSync(client, serviceId, { voidLine: false });
    return { changed: true, becameCompleted: true, service: updated };
  }

  // Re-open line only when work resumed on a non-final active stage (not when completed via terminal advance with no active stage).
  if (!atFinal && service.status === 'completed' && activeStage) {
    await orderServiceRepo.updateStatus(client, serviceId, 'active');
    await scheduleCommissionSync(client, serviceId, { voidLine: true });
    const updated = await orderServiceRepo.findById(client, serviceId);
    return { changed: true, revertedToActive: true, service: updated };
  }

  return { changed: false, service };
}

async function syncAllOrderServicesCompletionForOrder(client, orderId, performedByUserId = null) {
  const services = await orderServiceRepo.listByOrderId(client, orderId);
  let anyChanged = false;
  for (const svc of services) {
    if (!svc || svc.isActive === false) continue;
    const r = await syncOrderServiceCompletionFromStages(client, svc.id, performedByUserId);
    if (r.changed) anyChanged = true;
  }
  return anyChanged;
}

function toOrderStatusKey(raw) {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (['not_started', 'in_progress', 'completed', 'cancelled'].includes(s)) return s;
  return s || 'in_progress';
}

function listActiveOrderServices(services) {
  return (services || []).filter((s) => s && s.isActive !== false);
}

async function logOrderStatusChangeClientActivity(
  client,
  orderId,
  previousStatusKey,
  newStatusKey,
  performedByUserId
) {
  const order = await orderRepo.findById(client, orderId);
  if (!order?.clientId) return;

  const clientId = normalizeId(order.clientId);
  const orderCode =
    order.orderCode != null && String(order.orderCode).trim()
      ? String(order.orderCode).trim()
      : null;
  const orderLabel = orderCode || `Order #${orderId}`;

  const activeServices = listActiveOrderServices(
    await orderServiceRepo.listByOrderId(client, orderId)
  );
  const serviceNames = activeServices
    .map((s) => s.serviceName || s.serviceKey)
    .filter(Boolean)
    .join(', ');

  const serviceMeta = activeServices.map((s) => ({
    id: s.id,
    serviceKey: s.serviceKey,
    serviceName: s.serviceName,
    status: s.status,
  }));

  if (previousStatusKey !== 'completed' && newStatusKey === 'completed') {
    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'order_completed',
        itemKind: 'system',
        referenceCode: orderCode || orderLabel,
        title: 'Order completed',
        description: serviceNames
          ? `${orderLabel} completed. All active services finished: ${serviceNames}.`
          : `${orderLabel} completed.`,
        performedBy: performedByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        oldValue: 'In Progress',
        newValue: 'Completed',
        metadata: { orderId: normalizeId(orderId), orderCode, services: serviceMeta },
      },
      client
    );
    return;
  }

  if (previousStatusKey === 'completed' && newStatusKey === 'in_progress') {
    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'order_reopened',
        itemKind: 'system',
        referenceCode: orderCode || orderLabel,
        title: 'Order in progress',
        description: serviceNames
          ? `${orderLabel} reopened — active services in progress: ${serviceNames}.`
          : `${orderLabel} reopened for further work.`,
        performedBy: performedByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        oldValue: 'Completed',
        newValue: 'In Progress',
        metadata: { orderId: normalizeId(orderId), orderCode, services: serviceMeta },
      },
      client
    );
  }
}

/**
 * Apply service + order completion rules for one order (call after stage changes or order-form service changes).
 */
async function recomputeOrderStatusFromServices(
  client,
  orderId,
  { performedByUserId = null, logStatusChange = true } = {}
) {
  await syncAllOrderServicesCompletionForOrder(client, orderId, performedByUserId);

  const before = await orderRepo.findById(client, orderId);
  const beforeKey = toOrderStatusKey(before?.status);

  await client.query(`SELECT recompute_order_status_from_services($1)`, [orderId]);

  const after = await orderRepo.findById(client, orderId);
  const afterKey = toOrderStatusKey(after?.status);

  if (logStatusChange && beforeKey !== afterKey) {
    await logOrderStatusChangeClientActivity(
      client,
      orderId,
      beforeKey,
      afterKey,
      performedByUserId
    );
  }

  return { beforeKey, afterKey, order: after };
}

module.exports = {
  isActionableStage,
  isServiceAtFinalActiveStage,
  syncOrderServiceCompletionFromStages,
  syncAllOrderServicesCompletionForOrder,
  recomputeOrderStatusFromServices,
};
