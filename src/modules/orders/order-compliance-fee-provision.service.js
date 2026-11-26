/**
 * Auto-provision Compliance Fee on existing orders when AML risk is High.
 */
const logger = require('../../infrastructure/logger/logger');
const amlService = require('../../integrations/aml/aml.service');
const { withAmlRetry } = require('../aml/aml-api-retry');
const { detectAmlRiskBand, AML_RISK_HIGH } = require('../aml/aml-risk-band.util');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const assignmentRuleService = require('../assignment-rules/assignment-rule.service');
const amlComplianceFeeRuleRepo = require('../../database/repositories/aml-compliance-fee-rule.repository');
const orderServiceProvisionRepo = require('../../database/repositories/order-service-provision.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const { materializeOrderServiceLineFromTemplate } = require('./order-service-materialize.helper');
const { normalizeId, idKey } = require('../../shared/utils/id.util.js');

const COMPLIANCE_FEE_KEY = 'compliance_fee';
const PROVISION_SOURCE = 'aml_risk_auto';
const ORDER_HEADER_SERVICE_TYPE_SEP = '\u001e';

function extractRiskFieldsForProvision(remote) {
  if (!remote || typeof remote !== 'object') return { riskLevel: null, riskScore: null };
  const c = remote.client ?? remote.Client ?? remote;
  const riskLevelRaw = c.riskLevel ?? c.RiskLevel ?? remote.riskLevel ?? remote.risk_level;
  const riskScoreRaw = c.riskScore ?? c.RiskScore ?? remote.riskScore ?? remote.risk_score;
  let riskScore = null;
  if (riskScoreRaw != null && riskScoreRaw !== '') {
    const n = Number(riskScoreRaw);
    if (Number.isFinite(n)) riskScore = n;
  }
  return {
    riskLevel:
      riskLevelRaw != null && String(riskLevelRaw).trim() !== ''
        ? String(riskLevelRaw).trim()
        : null,
    riskScore,
  };
}

async function recomputeOrderHeaderFromActiveServices(client, orderId) {
  const lines = await orderServiceRepo.listByOrderId(client, orderId);
  const active = (lines || []).filter(
    (l) => l && l.isActive !== false && String(l.status || '').toLowerCase() !== 'cancelled'
  );
  const total = active.reduce((sum, l) => {
    const c = l.serviceCost != null ? Number(l.serviceCost) : 0;
    return sum + (Number.isFinite(c) ? c : 0);
  }, 0);
  const names = active.map((l) => l.serviceName).filter(Boolean);
  const serviceTypeLine = names.length ? names.join(ORDER_HEADER_SERVICE_TYPE_SEP) : null;
  const totalInvoice = active.length ? Number(total.toFixed(2)) : null;
  await client.query(
    `UPDATE orders
     SET total_invoice = $2,
         service_type = $3,
         updated_at = NOW()
     WHERE id = $1`,
    [orderId, totalInvoice, serviceTypeLine]
  );
}

/**
 * Orders for client with a trigger formation line and no active compliance_fee yet.
 */
async function listEligibleOrderTriggers(client, clientId, triggerServiceKeys) {
  const keys = (triggerServiceKeys || []).map((k) => String(k || '').trim()).filter(Boolean);
  if (!keys.length) return [];
  const res = await client.query(
    `SELECT o.id AS order_id,
            os.id AS trigger_order_service_id,
            os.service_key AS trigger_service_key
     FROM orders o
     INNER JOIN order_services os ON os.order_id = o.id
     WHERE o.client_id = $1
       AND os.service_key = ANY($2::text[])
       AND os.is_active IS NOT FALSE
       AND os.status = 'active'
       AND NOT EXISTS (
         SELECT 1
         FROM order_services cf
         WHERE cf.order_id = o.id
           AND cf.service_key = $3
           AND cf.is_active IS NOT FALSE
           AND cf.status <> 'cancelled'
       )
     ORDER BY o.id ASC, os.id ASC`,
    [clientId, keys, COMPLIANCE_FEE_KEY]
  );
  const seen = new Set();
  const out = [];
  for (const row of res.rows) {
    const orderKey = idKey(row.order_id);
    if (!orderKey || seen.has(orderKey)) continue;
    seen.add(orderKey);
    out.push({
      orderId: normalizeId(row.order_id),
      triggerOrderServiceId: normalizeId(row.trigger_order_service_id),
      triggerServiceKey: row.trigger_service_key,
    });
  }
  return out;
}

/**
 * Assignee/team for auto-provisioned Compliance Fee:
 * 1) assignment rule for `compliance_fee`, 2) AML trigger line, 3) order header assignee.
 */
async function resolveComplianceFeeLineAssignment(client, orderId, triggerLine) {
  const orderRow = await orderRepo.findById(client, orderId);
  const ruleHit = await assignmentRuleService.resolveAssignmentForOrderFormSubmitInTransaction(
    client,
    {
      metaJson: {
        service_type: COMPLIANCE_FEE_KEY,
        provision_source: PROVISION_SOURCE,
        trigger_service_key: triggerLine?.serviceKey ?? null,
      },
      submissionServices: [{ serviceKey: COMPLIANCE_FEE_KEY }],
      targetServiceKey: COMPLIANCE_FEE_KEY,
    }
  );

  const assignedToUserId =
    ruleHit?.assignedToUserId != null
      ? ruleHit.assignedToUserId
      : triggerLine?.assignedToUserId != null
        ? triggerLine.assignedToUserId
        : orderRow?.assignedToUserId ?? null;

  const teamId =
    ruleHit?.departmentId != null
      ? ruleHit.departmentId
      : triggerLine?.teamId != null
        ? triggerLine.teamId
        : null;

  return { assignedToUserId, teamId };
}

async function recordProvisionSkip(client, ctx, skipReason) {
  const existing = await orderServiceProvisionRepo.findByOrderKeyAndSource(
    client,
    ctx.orderId,
    COMPLIANCE_FEE_KEY,
    PROVISION_SOURCE
  );
  if (existing) return existing;
  return orderServiceProvisionRepo.create(client, {
    orderId: ctx.orderId,
    clientId: ctx.clientId,
    serviceKey: COMPLIANCE_FEE_KEY,
    provisionSource: PROVISION_SOURCE,
    amlProfileId: ctx.amlProfileId,
    riskBand: ctx.riskBand,
    riskLevel: ctx.riskLevel,
    riskScore: ctx.riskScore,
    feeAmount: ctx.feeAmount,
    feeRuleId: ctx.feeRuleId,
    triggeredByOrderServiceId: ctx.triggerOrderServiceId,
    status: 'skipped',
    skipReason,
  });
}

async function provisionComplianceFeeForOrder(client, ctx) {
  const prior = await orderServiceProvisionRepo.findByOrderKeyAndSource(
    client,
    ctx.orderId,
    COMPLIANCE_FEE_KEY,
    PROVISION_SOURCE
  );
  if (prior?.status === 'created' && prior.orderServiceId) {
    return { skipped: true, reason: 'already_provisioned', provision: prior };
  }
  if (prior?.status === 'skipped' && prior.skipReason !== 'provision_failed') {
    return { skipped: true, reason: 'prior_skip', provision: prior };
  }

  const triggerLine = ctx.triggerOrderServiceId
    ? await orderServiceRepo.findById(client, ctx.triggerOrderServiceId)
    : null;

  const template = await serviceStageTemplateRepo.findActiveByServiceKey(client, COMPLIANCE_FEE_KEY);
  const serviceName = template?.name || 'Compliance Fee';
  const rawSourceJson = {
    provisionSource: PROVISION_SOURCE,
    riskBand: ctx.riskBand,
    riskLevel: ctx.riskLevel,
    riskScore: ctx.riskScore,
    feeRuleId: ctx.feeRuleId,
    amount: ctx.feeAmount,
    triggerServiceKey: ctx.triggerServiceKey,
    triggeredAt: new Date().toISOString(),
  };

  const { assignedToUserId, teamId } = await resolveComplianceFeeLineAssignment(
    client,
    ctx.orderId,
    triggerLine
  );

  const orderService = await materializeOrderServiceLineFromTemplate(client, {
    orderId: ctx.orderId,
    serviceKey: COMPLIANCE_FEE_KEY,
    serviceName,
    serviceType: 'one_off',
    teamId,
    assignedToUserId,
    template,
    serviceCost: ctx.feeAmount,
    rawSourceJson,
    provisionSource: PROVISION_SOURCE,
    triggeredByOrderServiceId: ctx.triggerOrderServiceId,
    performedByUserId: null,
    stageActivationNote: 'Compliance Fee auto-added (High AML risk)',
    stageActivationMetadata: {
      serviceKey: COMPLIANCE_FEE_KEY,
      provisionSource: PROVISION_SOURCE,
      riskBand: ctx.riskBand,
    },
  });

  await recomputeOrderHeaderFromActiveServices(client, ctx.orderId);

  let provision = prior;
  if (!provision) {
    provision = await orderServiceProvisionRepo.create(client, {
      orderId: ctx.orderId,
      clientId: ctx.clientId,
      serviceKey: COMPLIANCE_FEE_KEY,
      provisionSource: PROVISION_SOURCE,
      amlProfileId: ctx.amlProfileId,
      riskBand: ctx.riskBand,
      riskLevel: ctx.riskLevel,
      riskScore: ctx.riskScore,
      feeAmount: ctx.feeAmount,
      feeRuleId: ctx.feeRuleId,
      triggeredByOrderServiceId: ctx.triggerOrderServiceId,
      orderServiceId: orderService.id,
      status: 'created',
    });
  } else {
    provision = await orderServiceProvisionRepo.updateAfterProvision(client, provision.id, {
      orderServiceId: orderService.id,
      status: 'created',
      skipReason: null,
    });
  }

  await clientActivityService.logClientActivity(
    ctx.clientId,
    {
      activityType: 'order_service',
      title: 'Compliance Fee added',
      description: `Compliance Fee (€${ctx.feeAmount}) auto-added to order after High AML risk.`,
      isInternal: true,
      activityTag: 'Internal',
      activityStatus: 'Completed',
      metadata: {
        orderId: ctx.orderId,
        orderServiceId: orderService.id,
        provisionSource: PROVISION_SOURCE,
        riskBand: ctx.riskBand,
        riskLevel: ctx.riskLevel,
      },
    },
    client
  );

  logger.info('Compliance Fee auto-provisioned', {
    clientId: ctx.clientId,
    orderId: ctx.orderId,
    orderServiceId: orderService.id,
    feeAmount: ctx.feeAmount,
  });

  return { skipped: false, orderService, provision };
}

/**
 * After AML profile reaches completed, add Compliance Fee to eligible orders when risk is High.
 * @param {import('pg').PoolClient} client
 * @param {object} profile - aml profile row
 * @param {object|null} remoteClientPayload - AML HQ GET /clients payload when available
 */
async function maybeProvisionComplianceFeeForHighRiskClient(client, profile, remoteClientPayload = null) {
  if (!profile?.clientId) return { provisioned: 0, skipped: true, reason: 'no_client' };
  const profileStatus = String(profile.status || '').toLowerCase();
  if (profileStatus !== 'completed') {
    return { provisioned: 0, skipped: true, reason: 'profile_not_completed' };
  }

  let remote = remoteClientPayload;
  if (!remote && profile.externalClientId) {
    if (String(process.env.AML_UI_SKIP_REMOTE_CLIENT_FETCH || '').toLowerCase() === 'true') {
      return { provisioned: 0, skipped: true, reason: 'remote_fetch_disabled' };
    }
    try {
      remote = await withAmlRetry(() => amlService.getClient(profile.externalClientId), {
        label: 'compliance_fee_getClient',
        retries: 1,
      });
    } catch (e) {
      logger.warn('Compliance Fee provision: AML HQ getClient failed', {
        clientId: profile.clientId,
        err: e?.message,
      });
      return { provisioned: 0, skipped: true, reason: 'remote_fetch_failed' };
    }
  }
  if (!remote) {
    return { provisioned: 0, skipped: true, reason: 'no_remote_client' };
  }

  const riskBand = detectAmlRiskBand(remote);
  if (riskBand !== AML_RISK_HIGH) {
    return { provisioned: 0, skipped: true, reason: 'risk_not_high', riskBand };
  }

  const rule = await amlComplianceFeeRuleRepo.findActiveByRiskBand(client, AML_RISK_HIGH);
  if (!rule?.amount || !Number.isFinite(Number(rule.amount)) || Number(rule.amount) <= 0) {
    logger.warn('Compliance Fee provision: no active high-risk rule', { clientId: profile.clientId });
    return { provisioned: 0, skipped: true, reason: 'no_active_rule' };
  }
  const requiredProfileStatus = String(rule.requiresAmlProfileStatus || 'completed')
    .trim()
    .toLowerCase();
  if (profileStatus !== requiredProfileStatus) {
    return { provisioned: 0, skipped: true, reason: 'profile_status_mismatch' };
  }

  const { riskLevel, riskScore } = extractRiskFieldsForProvision(remote);
  const clientId = normalizeId(profile.clientId);
  const triggerServiceKeys = await serviceStageTemplateRepo.listActiveServiceKeysRequiringAml(client);
  if (!triggerServiceKeys.length) {
    logger.warn('Compliance Fee provision: no AML service templates flagged', { clientId });
    return { provisioned: 0, skipped: true, reason: 'no_aml_service_templates' };
  }
  const triggers = await listEligibleOrderTriggers(client, clientId, triggerServiceKeys);
  if (!triggers.length) {
    return { provisioned: 0, skipped: true, reason: 'no_eligible_orders' };
  }

  let provisioned = 0;
  for (const t of triggers) {
    const ctx = {
      orderId: t.orderId,
      clientId,
      amlProfileId: profile.id,
      riskBand: AML_RISK_HIGH,
      riskLevel,
      riskScore,
      feeAmount: Number(rule.amount),
      feeRuleId: rule.id,
      triggerOrderServiceId: t.triggerOrderServiceId,
      triggerServiceKey: t.triggerServiceKey,
    };
    try {
      const result = await provisionComplianceFeeForOrder(client, ctx);
      if (!result.skipped) provisioned += 1;
    } catch (e) {
      logger.error('Compliance Fee provision failed for order', {
        orderId: t.orderId,
        clientId,
        err: e?.message,
      });
      await recordProvisionSkip(client, ctx, e?.message || 'provision_failed').catch(() => {});
    }
  }

  return { provisioned, skipped: provisioned === 0, riskBand };
}

module.exports = {
  maybeProvisionComplianceFeeForHighRiskClient,
  recomputeOrderHeaderFromActiveServices,
  COMPLIANCE_FEE_KEY,
  PROVISION_SOURCE,
};
