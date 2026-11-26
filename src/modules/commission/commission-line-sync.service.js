const orderServiceRepo = require('../../database/repositories/order-service.repository');
const catalogServiceRepo = require('../../database/repositories/catalog-service.repository');
const commissionLineItemRepo = require('../../database/repositories/commission-line-item.repository');
const commissionMonthlySummaryRepo = require('../../database/repositories/commission-monthly-summary.repository');
const commissionSettingsRepo = require('../../database/repositories/commission-settings.repository');
const commissionParticipantRepo = require('../../database/repositories/commission-participant.repository');
const {
  computeCommissionAmounts,
  aggregateLineItems,
  computeMonthlyCommission,
  monthKeyFromDate,
} = require('./commission-calculation.util');
const { normalizeId } = require('../../shared/utils/id.util.js');
const logger = require('../../infrastructure/logger/logger');

async function findUserCommissionContext(db, userId) {
  if (!userId) return null;
  const res = await db.query(
    `SELECT u.id, u.department_id FROM users u WHERE u.id = $1`,
    [normalizeId(userId)]
  );
  const row = res.rows[0];
  if (!row) return null;
  const optedOut = await commissionParticipantRepo.isExplicitlyOptedOut(db, row.id);
  return { ...row, is_participant: !optedOut };
}

function isDepartmentEligible(settings, departmentId) {
  const eligible = settings?.eligibleDepartmentIds || [];
  if (!eligible.length) return false;
  if (!departmentId) return false;
  return eligible.some((id) => String(id) === String(departmentId));
}

async function recomputeMonthlySummaryForUser(db, salespersonUserId, monthKey) {
  if (!salespersonUserId) return null;
  const settings = await commissionSettingsRepo.getSingleton(db);
  const lineItems = await commissionLineItemRepo.listBySalespersonMonth(
    db,
    salespersonUserId,
    monthKey
  );
  const totals = aggregateLineItems(lineItems);
  const { commissionRatePercent, commissionEarned } = computeMonthlyCommission(
    totals,
    settings.unitSlabs
  );

  return commissionMonthlySummaryRepo.upsert(db, {
    salespersonUserId,
    monthKey,
    totalUnits: totals.totalUnits,
    grossSales: totals.grossSales,
    vatTotal: totals.vatTotal,
    outlayTotal: totals.outlayTotal,
    netSales: totals.netSales,
    commissionRatePercent,
    commissionEarned,
  });
}

async function recordCommissionForCompletedOrderService(db, orderServiceId) {
  const service = await orderServiceRepo.findById(db, orderServiceId);
  if (!service || service.status !== 'completed') return null;

  const existing = await commissionLineItemRepo.findActiveByOrderServiceId(db, orderServiceId);
  if (existing) return existing;

  const settings = await commissionSettingsRepo.getSingleton(db);
  const salespersonId = service.assignedToUserId;
  const userCtx = await findUserCommissionContext(db, salespersonId);

  const catalog =
    (await catalogServiceRepo.findByWorkflowServiceKey(db, service.serviceKey)) || null;

  const saleAmountRaw =
    service.serviceCost != null && Number.isFinite(Number(service.serviceCost))
      ? Number(service.serviceCost)
      : catalog?.standardPrice ?? 0;

  const amounts = computeCommissionAmounts({ saleAmountRaw, catalog });
  const eligibleCatalog = catalog?.isCommissionEligible !== false;
  const eligibleDept = isDepartmentEligible(settings, userCtx?.department_id);
  const commissionEligible = Boolean(
    salespersonId && eligibleCatalog && eligibleDept && userCtx?.is_participant !== false
  );
  const countsAsUnit = commissionEligible;

  const completedAt = new Date();
  const monthKey = monthKeyFromDate(completedAt);

  const line = await commissionLineItemRepo.create(db, {
    orderId: service.orderId,
    orderServiceId: service.id,
    salespersonUserId: salespersonId,
    catalogServiceId: catalog?.id ?? null,
    serviceKey: service.serviceKey,
    serviceName: service.serviceName,
    productCode: catalog?.serviceCode ?? null,
    saleAmount: amounts.saleAmount,
    vatAmount: amounts.vatAmount,
    outlay: amounts.outlay,
    netAmount: amounts.netAmount,
    isCommissionEligible: commissionEligible,
    countsAsUnit,
    completedAt,
    monthKey,
  });

  if (salespersonId) {
    await recomputeMonthlySummaryForUser(db, salespersonId, monthKey);
  }

  return line;
}

async function voidCommissionForOrderService(db, orderServiceId) {
  const voided = await commissionLineItemRepo.voidByOrderServiceId(db, orderServiceId);
  const months = new Set(voided.map((v) => v.monthKey).filter(Boolean));
  const users = new Set(voided.map((v) => v.salespersonUserId).filter(Boolean));

  for (const userId of users) {
    for (const monthKey of months) {
      await recomputeMonthlySummaryForUser(db, userId, monthKey);
    }
  }
  return voided;
}

function scheduleCommissionSync(db, orderServiceId, { voidLine = false } = {}) {
  const run = async () => {
    try {
      if (voidLine) {
        await voidCommissionForOrderService(db, orderServiceId);
      } else {
        await recordCommissionForCompletedOrderService(db, orderServiceId);
      }
    } catch (err) {
      logger.error('Commission sync failed', {
        orderServiceId,
        voidLine,
        message: err.message,
      });
    }
  };

  if (db && typeof db.query === 'function') {
    return run();
  }
  return run();
}

module.exports = {
  recordCommissionForCompletedOrderService,
  voidCommissionForOrderService,
  recomputeMonthlySummaryForUser,
  scheduleCommissionSync,
};
