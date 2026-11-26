/**
 * Auto tasks for an order service stage (tasks.order_service_id + order_service_stage_id).
 */
const { normalizeId, sameId, isValidId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const taskRepo = require('../../database/repositories/task.repository');
const taskChecklistRepo = require('../../database/repositories/task-checklist.repository');

function buildTaskManagementBaseUrl() {
  const base = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (!base) return null;
  return `${base}/task-management`;
}

function buildTaskRedirectUrl(taskId) {
  const base = buildTaskManagementBaseUrl();
  if (!base || taskId == null) return null;
  return `${base}?taskId=${encodeURIComponent(String(taskId))}`;
}

function buildChecklistSummary(items) {
  const total = Array.isArray(items) ? items.length : 0;
  const completed = Array.isArray(items) ? items.filter((x) => x && x.isCompleted === true).length : 0;
  return {
    total,
    completed,
    pending: Math.max(total - completed, 0),
  };
}

function attachChecklistFields(task, checklistItems) {
  const summary = buildChecklistSummary(checklistItems);
  return {
    ...task,
    checklistItems,
    checklistSummary: summary,
    checklistDoneCount: summary.completed,
    checklistPendingCount: summary.pending,
  };
}

async function enrichAutoTasksWithChecklist(client, autoTasks) {
  if (!Array.isArray(autoTasks) || autoTasks.length === 0) return autoTasks;
  const taskIds = autoTasks.map((t) => t?.id).filter((x) => x != null);
  const checklistByTaskId = await taskChecklistRepo.listByTaskIds(client, taskIds);
  return autoTasks.map((task) => {
    const key = task?.id != null ? normalizeId(task.id) : null;
    const checklistItems = key && checklistByTaskId.has(key) ? checklistByTaskId.get(key) : [];
    return attachChecklistFields(task, checklistItems);
  });
}

function mapAutoTaskRow(row) {
  const task = taskRepo.toRow(row);
  if (!task) return null;
  const assigneeName = [row.assigned_to_first_name, row.assigned_to_last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  return {
    id: task.id != null ? String(task.id) : null,
    taskCode: task.taskCode ?? null,
    subject: task.subject ?? null,
    description: task.description ?? null,
    note: task.note ?? task.description ?? null,
    status: task.status ?? null,
    taskType: task.taskType ?? null,
    activityType: task.activityType ?? null,
    source: task.source ?? null,
    automationRuleId: task.automationRuleId ?? null,
    orderServiceId: task.orderServiceId != null ? String(task.orderServiceId) : null,
    orderServiceStageId:
      task.orderServiceStageId != null ? String(task.orderServiceStageId) : null,
    assignedToUserId: task.assignedToUserId ?? null,
    assignedToName: assigneeName || null,
    startAt: task.startAt ?? null,
    endAt: task.endAt ?? null,
    createdAt: task.createdAt ?? null,
    updatedAt: task.updatedAt ?? null,
    redirectUrl: buildTaskRedirectUrl(task.id),
  };
}

/**
 * GET auto tasks scoped to order_service_id + order_service_stage_id.
 */
async function getAutoTasksByOrderServiceStage(orderId, serviceId, stageId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const stid = normalizeId(stageId);
  if (!oid || !isValidId(oid) || !sid || !isValidId(sid) || !stid || !isValidId(stid)) {
    const err = new Error('Invalid order_id, service_id, or stage_id');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }

    const orderService = await orderServiceRepo.findById(client, sid);
    if (!orderService) {
      const err = new Error('Order service not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(orderService.orderId, oid)) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = 400;
      throw err;
    }

    const stage = await orderServiceStageRepo.findById(client, stid);
    if (!stage) {
      const err = new Error('Order service stage not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(stage.orderServiceId, sid)) {
      const err = new Error('Stage does not belong to this order service');
      err.statusCode = 400;
      throw err;
    }

    const taskRows = await taskRepo.listAutoTasksByOrderServiceAndStage(client, sid, stid);
    const mapped = taskRows.map(mapAutoTaskRow).filter(Boolean);
    const autoTasks = await enrichAutoTasksWithChecklist(client, mapped);

    return {
      orderId: String(oid),
      orderCode: order.orderCode ?? null,
      orderServiceId: String(sid),
      orderServiceStageId: String(stid),
      serviceKey: orderService.serviceKey ?? null,
      serviceName: orderService.serviceName ?? null,
      stageKey: stage.stageKey ?? null,
      stageName: stage.stageName ?? null,
      stageStatus: stage.status ?? null,
      taskManagementUrl: buildTaskManagementBaseUrl(),
      autoTasks,
    };
  } finally {
    client.release();
  }
}

module.exports = {
  getAutoTasksByOrderServiceStage,
};
