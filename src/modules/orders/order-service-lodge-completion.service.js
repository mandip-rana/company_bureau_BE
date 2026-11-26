/**
 * Application Lodge → Job Completed when all automation checklist tasks on an
 * order service line are completed or cancelled.
 */

const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const taskRepo = require('../../database/repositories/task.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const { normalizeId, isValidId } = require('../../shared/utils/id.util.js');

const JOB_COMPLETED_STAGE_PREFIX = 'job_completed';
const OPEN_STATUSES = ['TODO', 'IN_PROGRESS'];

const CHECKLIST_TASK_SQL = `(
  LOWER(TRIM(COALESCE(t.source::text, ''))) = 'auto'
  OR t.automation_rule_id IS NOT NULL
)`;

function normKey(v) {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function isLodgeStageKey(stageKey) {
  const sk = normKey(stageKey);
  if (!sk || sk.startsWith(JOB_COMPLETED_STAGE_PREFIX)) return false;
  if (sk.startsWith('service_activated') || sk === 'service_activated') return false;
  return (
    sk.startsWith('service_lodge_') ||
    sk === 'service_lodge' ||
    sk === 'application_lodged' ||
    sk === 'application_lodge' ||
    sk.startsWith('application_lodge') ||
    sk.includes('lodge') ||
    sk.includes('lodged')
  );
}

function buildJobCompletedStageKeyCandidates(serviceKey, sourceStageKey) {
  const candidates = [];
  const add = (key) => {
    const k = key != null ? normKey(key) : '';
    if (k && !candidates.includes(k)) candidates.push(k);
  };
  const src = sourceStageKey != null ? normKey(sourceStageKey) : '';
  if (src.startsWith('service_lodge_')) {
    add(src.replace(/^service_lodge_/, `${JOB_COMPLETED_STAGE_PREFIX}_`));
  }
  const sk = serviceKey != null ? normKey(serviceKey) : '';
  if (sk) {
    add(`${JOB_COMPLETED_STAGE_PREFIX}_${sk}`);
    if (sk.endsWith('_service')) {
      add(`${JOB_COMPLETED_STAGE_PREFIX}_${sk.replace(/_service$/, '')}`);
    }
  }
  return candidates;
}

async function resolveJobCompletedStage(client, orderServiceId, { serviceKey, lodgeStageKey }) {
  const keyCandidates = buildJobCompletedStageKeyCandidates(serviceKey, lodgeStageKey);
  for (const candidate of keyCandidates) {
    const row = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      orderServiceId,
      candidate
    );
    if (row) return row;
  }

  const jobCompletedRows = await orderServiceStageRepo.listByOrderServiceIdAndStageKeyPrefix(
    client,
    orderServiceId,
    JOB_COMPLETED_STAGE_PREFIX
  );
  if (!jobCompletedRows.length) return null;
  if (jobCompletedRows.length === 1) return jobCompletedRows[0];
  for (const candidate of keyCandidates) {
    const match = jobCompletedRows.find((r) => normKey(r.stageKey) === normKey(candidate));
    if (match) return match;
  }
  return jobCompletedRows[0];
}

async function resolveLodgeOrderService(client, { orderServiceId, orderId }) {
  const osid = normalizeId(orderServiceId);
  if (osid && isValidId(osid)) {
    const service = await orderServiceRepo.findById(client, osid);
    if (!service) return null;
    const active = await orderServiceStageRepo.findActiveByOrderServiceId(client, osid);
    if (!active || !isLodgeStageKey(active.stageKey)) return null;
    return {
      orderServiceId: osid,
      orderId: normalizeId(service.orderId),
      lodgeStage: active,
      serviceKey: service.serviceKey ?? null,
    };
  }

  const oid = normalizeId(orderId);
  if (!oid || !isValidId(oid)) return null;

  const servicesRes = await client.query(
    `SELECT id, service_key
     FROM order_services
     WHERE order_id = $1 AND (is_active IS DISTINCT FROM false) AND status <> 'cancelled'
     ORDER BY id ASC`,
    [oid]
  );

  const lodgeMatches = [];
  for (const row of servicesRes.rows || []) {
    const sid = normalizeId(row.id);
    if (!sid || !isValidId(sid)) continue;
    const active = await orderServiceStageRepo.findActiveByOrderServiceId(client, sid);
    if (active && isLodgeStageKey(active.stageKey)) {
      lodgeMatches.push({
        orderServiceId: sid,
        orderId: oid,
        lodgeStage: active,
        serviceKey: row.service_key ?? null,
      });
    }
  }

  if (lodgeMatches.length === 1) return lodgeMatches[0];
  return null;
}

async function countOpenChecklistTasks(client, orderServiceId) {
  const res = await client.query(
    `SELECT COUNT(*)::int AS c
     FROM tasks t
     WHERE t.order_service_id = $1
       AND ${CHECKLIST_TASK_SQL}
       AND t.status = ANY($2::text[])`,
    [orderServiceId, OPEN_STATUSES]
  );
  return res.rows[0] ? Number(res.rows[0].c) : 0;
}

/**
 * @param {{ taskId?: string, orderServiceId?: string, orderId?: string, performedByUserId?: string|null }} input
 */
async function tryActivateJobCompletedAfterChecklistDone(input = {}) {
  const client = await pool.connect();
  try {
    let orderServiceId = normalizeId(input.orderServiceId);
    let orderId = normalizeId(input.orderId);

    const taskId = normalizeId(input.taskId);
    if ((!orderServiceId || !isValidId(orderServiceId)) && taskId && isValidId(taskId)) {
      const task = await taskRepo.findById(client, taskId);
      if (task) {
        orderServiceId = normalizeId(task.orderServiceId);
        orderId = normalizeId(task.orderId);
      }
    }

    const ctx = await resolveLodgeOrderService(client, { orderServiceId, orderId });
    if (!ctx) return;

    if (String(ctx.lodgeStage.status) !== 'active') return;

    const openCount = await countOpenChecklistTasks(client, ctx.orderServiceId);
    if (openCount > 0) return;

    const targetStage = await resolveJobCompletedStage(client, ctx.orderServiceId, {
      serviceKey: ctx.serviceKey,
      lodgeStageKey: ctx.lodgeStage.stageKey,
    });
    if (!targetStage) {
      logger.warn('Lodge checklist done but job_completed stage not found', {
        orderServiceId: ctx.orderServiceId,
        lodgeStageKey: ctx.lodgeStage.stageKey,
      });
      return;
    }

    if (String(targetStage.status) === 'active' || String(targetStage.status) === 'cancelled') {
      return;
    }

    const orderService = require('./order.service');
    await orderService.activateOrderServiceStage(
      ctx.orderServiceId,
      targetStage.id,
      input.performedByUserId ?? null
    );
    logger.info('Activated job_completed after lodge checklist', {
      orderServiceId: ctx.orderServiceId,
      targetStageKey: targetStage.stageKey,
    });
  } catch (e) {
    logger.error('Lodge → job_completed activation failed', {
      message: e?.message || String(e),
      taskId: input.taskId,
      orderServiceId: input.orderServiceId,
    });
  } finally {
    client.release();
  }
}

module.exports = {
  tryActivateJobCompletedAfterChecklistDone,
};
