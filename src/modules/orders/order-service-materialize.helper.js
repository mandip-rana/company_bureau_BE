/**
 * Shared order_services + workflow stage materialization (order form and AML auto-provision).
 */
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceStageEventRepo = require('../../database/repositories/order-service-stage-event.repository');
const orderServiceAssignmentRepo = require('../../database/repositories/order-service-assignment.repository');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');

/**
 * @param {import('pg').PoolClient} client
 * @param {object} opts
 */
async function materializeOrderServiceLineFromTemplate(client, opts) {
  const {
    orderId,
    serviceKey,
    serviceName,
    serviceType,
    teamId,
    assignedToUserId,
    template,
    serviceCost,
    rawSourceJson,
    provisionSource,
    triggeredByOrderServiceId,
    performedByUserId,
    stageActivationNote,
    stageActivationMetadata,
  } = opts;

  const orderService = await orderServiceRepo.create(client, {
    orderId,
    serviceKey,
    serviceName,
    serviceType,
    teamId: teamId ?? null,
    assignedToUserId: assignedToUserId ?? null,
    templateId: template?.id ?? null,
    templateVersion: 1,
    serviceCost: serviceCost ?? null,
    status: 'active',
    rawSourceJson: rawSourceJson ?? null,
    provisionSource: provisionSource ?? 'order_form',
    triggeredByOrderServiceId: triggeredByOrderServiceId ?? null,
  });

  if (assignedToUserId != null) {
    await orderServiceAssignmentRepo.create(client, {
      orderServiceId: orderService.id,
      assignedToUserId,
      assignedBy: performedByUserId ?? null,
    });
  }

  if (template?.id) {
    const steps = await serviceStageTemplateRepo.listSteps(client, template.id);
    if (steps.length > 0) {
      const stageInstances = await orderServiceStageRepo.bulkCreateFromTemplateSteps(
        client,
        orderService.id,
        steps
      );
      const activeStage = stageInstances.find((s) => s.status === 'active') || stageInstances[0];
      if (activeStage) {
        await orderServiceRepo.updateCurrentStage(client, orderService.id, activeStage.id);
        await orderServiceStageEventRepo.create(client, {
          orderServiceId: orderService.id,
          fromStageId: null,
          toStageId: activeStage.id,
          action: 'activate',
          note: stageActivationNote || 'Initial stage activated',
          metadata: stageActivationMetadata || { serviceKey },
          performedByUserId: performedByUserId ?? null,
        });
      }
    }
  }

  return orderService;
}

module.exports = {
  materializeOrderServiceLineFromTemplate,
};
