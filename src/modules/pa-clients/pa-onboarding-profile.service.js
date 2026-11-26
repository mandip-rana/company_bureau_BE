const clientRepo = require('../../database/repositories/client.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const {
  mapPaOnboardingToCrmClientPatch,
  mapPaOnboardingToPaClientPatch,
  hasPaOnboardingShape,
  applyPaClientProfileBodyToMetaJson,
  mapPaClientProfilePayloadToPatches,
} = require('./pa-onboarding-client.mapper');

async function updatePaClientProfile(client, paClientId, patch) {
  if (!paClientId || !patch || typeof patch !== 'object') return null;
  const fields = [];
  const params = [];
  let i = 1;
  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };

  if (patch.firmName !== undefined) push('firm_name', patch.firmName);
  if (patch.contactName !== undefined) push('contact_name', patch.contactName);
  if (patch.phone !== undefined) push('phone', patch.phone);

  if (!fields.length) return null;
  params.push(paClientId);
  const res = await client.query(
    `UPDATE pa_clients
     SET ${fields.join(', ')}, updated_at = NOW()
     WHERE id = $${params.length}::uuid
     RETURNING *`,
    params
  );
  return res.rows[0] ?? null;
}

/**
 * Apply PA onboarding meta_json to CRM client + PA portal account rows.
 */
async function applyPaOnboardingMeta(client, { crmClientId, paClientId, metaJson }) {
  if (!hasPaOnboardingShape(metaJson)) {
    return { applied: false, reason: 'not_pa_onboarding' };
  }

  let crmUpdated = false;
  let paUpdated = false;

  const crmPatch = mapPaOnboardingToCrmClientPatch(metaJson);
  if (crmClientId && Object.keys(crmPatch).length > 0) {
    await clientRepo.update(client, crmClientId, crmPatch);
    crmUpdated = true;
  }

  const paPatch = mapPaOnboardingToPaClientPatch(metaJson);
  if (paClientId && Object.keys(paPatch).length > 0) {
    await updatePaClientProfile(client, paClientId, paPatch);
    paUpdated = true;
  }

  return {
    applied: crmUpdated || paUpdated,
    crmUpdated,
    paUpdated,
  };
}

async function applyFromLeadOnboarding(client, { leadId, crmClientId, paClientId }) {
  const submission = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(client, leadId);
  if (!submission?.metaJson) {
    return { applied: false, reason: 'no_submission' };
  }
  return applyPaOnboardingMeta(client, {
    crmClientId,
    paClientId,
    metaJson: submission.metaJson,
  });
}

/**
 * CRM edit of PA Client Profile (Professional Advisor UI).
 * Updates clients, pa_clients, and onboarding submission meta_json when present.
 */
async function updatePaClientCrmProfile(client, { crmClientId, paClient, body }) {
  const { client: clientPatch, paClient: paPatch, hasClient, hasPaClient } =
    mapPaClientProfilePayloadToPatches(body);

  let submission =
    paClient.leadId != null
      ? await orderFormSubmissionRepo.findLatestOnboardingByLeadId(client, paClient.leadId)
      : await orderFormSubmissionRepo.findLatestOnboardingByPaClientId(client, paClient.id);

  let metaTouched = false;
  if (submission?.id) {
    const nextMeta = applyPaClientProfileBodyToMetaJson(submission.metaJson || {}, body);
    await orderFormSubmissionRepo.updateMetaJsonById(client, submission.id, nextMeta);
    metaTouched = true;
  }

  if (hasClient && Object.keys(clientPatch).length) {
    await clientRepo.update(client, crmClientId, clientPatch);
  }
  if (hasPaClient && Object.keys(paPatch).length) {
    await updatePaClientProfile(client, paClient.id, paPatch);
  }

  if (!hasClient && !hasPaClient && !metaTouched) {
    const err = new Error('No valid fields to update');
    err.statusCode = 400;
    throw err;
  }

  return { updated: true };
}

module.exports = {
  applyPaOnboardingMeta,
  applyFromLeadOnboarding,
  updatePaClientProfile,
  updatePaClientCrmProfile,
};
