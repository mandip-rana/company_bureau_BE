/**
 * Resolve / persist tasks.order_service_id for order-scoped tasks.
 */

const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');

function parsePositiveInt(value) {
  if (value == null || value === '') return NaN;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

function isLodgeStageKey(stageKey) {
  const sk = String(stageKey ?? '')
    .trim()
    .toLowerCase();
  if (!sk || sk.startsWith('job_completed')) return false;
  return sk.startsWith('service_lodge_') || sk.includes('lodge') || sk.includes('lodged');
}

/**
 * Pick order service for a new/updated task on an order.
 * @param {number} orderId
 * @param {number|null} preferredOrderServiceId
 */
async function resolveOrderServiceIdForOrder(client, orderId, preferredOrderServiceId = null) {
  const oid = parsePositiveInt(orderId);
  if (!Number.isFinite(oid)) return null;

  const preferred = parsePositiveInt(preferredOrderServiceId);
  if (Number.isFinite(preferred)) {
    const svc = await orderServiceRepo.findById(client, preferred);
    if (svc && Number(svc.orderId) === oid) {
      return preferred;
    }
  }

  const services = await orderServiceRepo.listByOrderId(client, oid);
  const active = services.filter(
    (s) => s && s.isActive !== false && String(s.status || '').toLowerCase() !== 'cancelled'
  );
  if (!active.length) return null;
  if (active.length === 1) return Number(active[0].id);

  for (const svc of active) {
    const sid = Number(svc.id);
    const stage = await orderServiceStageRepo.findActiveByOrderServiceId(client, sid);
    if (stage && isLodgeStageKey(stage.stageKey)) {
      return sid;
    }
  }

  return Number(active[0].id);
}

module.exports = {
  parsePositiveInt,
  resolveOrderServiceIdForOrder,
};
