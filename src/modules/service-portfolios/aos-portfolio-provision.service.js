const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const additionalOneOffSnapshotRepo = require('../../database/repositories/additional-one-off-service-snapshot.repository');
const { normalizeId, isValidId } = require('../../shared/utils/id.util');
const {
  isFormationOrderServiceKey,
  orderIncludesFormationService,
  pickAosCompanyRegistrationNumber,
  shouldCreatePortfolioForAdditionalOneOffAosServiceKey,
} = require('../order-form-requests/additional-one-off-aos.util');

const SECTION_137_BOND_AOS_KEY = 'section_137_bond_aos';
const SECTION_137_JOB_COMPLETED_STAGE_KEY = 'job_completed_section_137_bond_aos';

function isFormationServiceIncorporated(service) {
  if (!service || !isFormationOrderServiceKey(service.serviceKey)) return false;
  if (service.isCompanyIncorporated === true) return true;
  const hasNo = service.companyNo != null && String(service.companyNo).trim() !== '';
  const hasDate =
    service.dateOfIncorporation != null && String(service.dateOfIncorporation).trim() !== '';
  return hasNo && hasDate;
}

function enrichSnapshotMetaWithIncorporation(metaJson, formationService) {
  const base = metaJson && typeof metaJson === 'object' ? { ...metaJson } : {};
  const companyNo =
    formationService?.companyNo != null && String(formationService.companyNo).trim() !== ''
      ? String(formationService.companyNo).trim()
      : null;
  const incDate = formationService?.dateOfIncorporation ?? null;
  const company = base.company_details && typeof base.company_details === 'object'
    ? { ...base.company_details }
    : {};
  if (companyNo) {
    base.company_registration_number = companyNo;
    company.company_registration_number = companyNo;
    company.company_number = companyNo;
  }
  if (incDate) {
    base.company_incorporation_date = incDate;
    company.company_incorporation_date = incDate;
  }
  if (Object.keys(company).length > 0) {
    base.company_details = company;
  }
  return base;
}

/**
 * Standalone Section 137 Bond only: create portfolio when `job_completed_section_137_bond_aos` activates.
 * Formation-bundled lines keep using `provisionAosPortfoliosAfterCompanyIncorporation`.
 */
async function maybeProvisionStandaloneSection137PortfolioOnJobCompleted(
  client,
  orderServiceId,
  stageKey
) {
  const sid = normalizeId(orderServiceId);
  const stage = String(stageKey || '')
    .trim()
    .toLowerCase();
  if (!isValidId(sid) || stage !== SECTION_137_JOB_COMPLETED_STAGE_KEY) return null;

  const service = await orderServiceRepo.findById(client, sid);
  if (!service || service.isActive === false) return null;
  if (
    String(service.serviceKey || '')
      .trim()
      .toLowerCase() !== SECTION_137_BOND_AOS_KEY
  ) {
    return null;
  }

  const orderServices = await orderServiceRepo.listByOrderId(client, service.orderId);
  if (orderIncludesFormationService(null, orderServices)) return null;

  const existingPortfolio = await servicePortfolioRepo.findByOrderServiceId(client, sid);
  if (existingPortfolio) return existingPortfolio;

  const orderRow = await orderRepo.findById(client, service.orderId);
  const clientId = orderRow?.clientId != null ? normalizeId(orderRow.clientId) : null;
  if (!clientId || !isValidId(clientId)) return null;

  const snapshot = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, sid);
  const metaJson = snapshot?.metaJson || service.rawSourceJson || {};

  return servicePortfolioRepo.upsertFromOrderService(client, {
    orderServiceId: sid,
    clientId,
    orderId: normalizeId(service.orderId),
    serviceKey: service.serviceKey,
    currentStage: SECTION_137_JOB_COMPLETED_STAGE_KEY,
    status: 'active',
    workflowBranch: null,
    metaJson,
    companyNumber:
      snapshot?.companyRegistrationNumber || pickAosCompanyRegistrationNumber(metaJson) || null,
    assignedOwnerUserId: service.assignedToUserId ?? null,
  });
}

/**
 * Create `service_portfolios` rows for AOS lines on an order once company formation is incorporated.
 * Idempotent: skips lines that already have a portfolio.
 */
async function provisionAosPortfoliosAfterCompanyIncorporation(client, orderId) {
  const oid = normalizeId(orderId);
  if (!isValidId(oid)) {
    return { created: 0, reason: 'invalid_order_id' };
  }

  const orderRow = await orderRepo.findById(client, oid);
  const clientId = orderRow?.clientId != null ? normalizeId(orderRow.clientId) : null;
  if (!clientId || !isValidId(clientId)) {
    return { created: 0, reason: 'order_client_missing' };
  }

  const services = await orderServiceRepo.listByOrderId(client, oid);
  const formationSvc = services.find(
    (s) => s && s.isActive !== false && isFormationServiceIncorporated(s)
  );
  if (!formationSvc) {
    return { created: 0, reason: 'formation_not_incorporated' };
  }

  const companyNo =
    formationSvc.companyNo != null && String(formationSvc.companyNo).trim() !== ''
      ? String(formationSvc.companyNo).trim()
      : null;
  const incDate = formationSvc.dateOfIncorporation ?? null;

  let created = 0;
  const portfolioIds = [];

  for (const svc of services) {
    if (!svc || svc.isActive === false) continue;
    if (!shouldCreatePortfolioForAdditionalOneOffAosServiceKey(svc.serviceKey)) continue;

    const existingPortfolio = await servicePortfolioRepo.findByOrderServiceId(client, svc.id);
    if (existingPortfolio) continue;

    const snapshot = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, svc.id);
    const metaJson = enrichSnapshotMetaWithIncorporation(
      snapshot?.metaJson || svc.rawSourceJson || {},
      formationSvc
    );

    if (snapshot) {
      await additionalOneOffSnapshotRepo.upsertFromOrderService(client, {
        orderServiceId: svc.id,
        clientId,
        orderId: oid,
        serviceKey: svc.serviceKey,
        serviceTypeInput: snapshot.serviceTypeInput || svc.serviceKey,
        metaJson,
      });
    }

    const portfolio = await servicePortfolioRepo.upsertFromOrderService(client, {
      orderServiceId: svc.id,
      clientId,
      orderId: oid,
      serviceKey: svc.serviceKey,
      currentStage: 'service_ordered',
      status: 'active',
      workflowBranch: null,
      metaJson,
      companyNumber:
        companyNo ||
        pickAosCompanyRegistrationNumber(metaJson) ||
        snapshot?.companyRegistrationNumber ||
        null,
      assignedOwnerUserId: svc.assignedToUserId ?? null,
      activityByUserId: null,
    });

    if (portfolio?.id) {
      await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, svc.id);
      created += 1;
      portfolioIds.push(portfolio.id);
    }
  }

  return {
    created,
    portfolio_ids: portfolioIds,
    formation_service_id: formationSvc.id,
    company_no: companyNo,
    date_of_incorporation: incDate,
  };
}

module.exports = {
  isFormationServiceIncorporated,
  maybeProvisionStandaloneSection137PortfolioOnJobCompleted,
  provisionAosPortfoliosAfterCompanyIncorporation,
};
