const { pool } = require('../../config/database');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const serviceClientDocumentRequirementRepo = require('../../database/repositories/service-client-document-requirement.repository');
const constants = require('../../shared/constants');

async function listSubservices() {
  const rows = await serviceStageTemplateRepo.listActiveTemplates(pool);
  return rows.map((r) => ({
    service_id: r.id,
    service_key: r.serviceKey,
    service_name: r.name,
  }));
}

async function listStagesByServiceKey(serviceKeyRaw) {
  const serviceKey = serviceKeyRaw != null ? String(serviceKeyRaw).trim() : '';
  if (!serviceKey) {
    const err = new Error('service_key is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const template = await serviceStageTemplateRepo.findActiveByServiceKey(pool, serviceKey);
  if (!template) return [];

  const steps = await serviceStageTemplateRepo.listSteps(pool, template.id);
  return steps.map((s) => ({
    stage_id: s.id,
    stage_key: s.stageKey,
    stage_name: s.stageName,
  }));
}

async function listClientDocumentRequirementsByServiceKey(serviceKeyRaw) {
  const serviceKey = serviceKeyRaw != null ? String(serviceKeyRaw).trim() : '';
  if (!serviceKey) {
    const err = new Error('service_key is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const rows = await serviceClientDocumentRequirementRepo.listActiveByServiceKey(pool, serviceKey);
  return rows.map((r) => ({
    id: r.id,
    requirement_key: r.requirementKey,
    document_name: r.documentName,
    requirement_kind: r.requirementKind,
    stage_key: r.stageKey,
    sequence_no: r.sequenceNo,
  }));
}

module.exports = {
  listSubservices,
  listStagesByServiceKey,
  listClientDocumentRequirementsByServiceKey,
};
