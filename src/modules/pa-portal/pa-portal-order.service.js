const crypto = require('crypto');
const { pool } = require('../../config/database');
const { normalizeId, isValidId, requireId } = require('../../shared/utils/id.util');
const orderFormRepo = require('../../database/repositories/order-form.repository');
const orderFormRequestRepo = require('../../database/repositories/order-form-request.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');
const {
  appendTokenToLink,
} = require('../order-form-requests/order-form-request.service');
const {
  normalizeOrderFormFormationType,
  isAllowedOrderFormFormationType,
} = require('../order-form-requests/formation-type.constants');

const DEFAULT_FORMATION_TYPE = 'company';

function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

/**
 * PA portal: create tokenised order form request for a new or existing managed client.
 */
async function createPaPortalOrderFormRequest(paClientId, payload) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pid = requireId(paClientId, 'pa_client_id');
    const paClient = await paClientRepo.findById(client, pid);
    if (!paClient) {
      const err = new Error('PA client not found');
      err.statusCode = 404;
      throw err;
    }
    if (!paClient.leadId) {
      const err = new Error('PA client has no linked lead');
      err.statusCode = 400;
      throw err;
    }

    const managedClientIdRaw = payload.managed_client_id ?? payload.managedClientId;
    let managedClientId = null;
    if (managedClientIdRaw != null && managedClientIdRaw !== '') {
      managedClientId = normalizeId(managedClientIdRaw);
      const mc = await paManagedClientRepo.findByIdForPaClient(client, managedClientId, pid);
      if (!mc) {
        const err = new Error('Managed client not found');
        err.statusCode = 404;
        throw err;
      }
    }

    const formIds = Array.isArray(payload.form_id)
      ? payload.form_id
      : [payload.form_id ?? payload.formId];
    const normalizedIds = formIds
      .filter((id) => id != null && id !== '')
      .map((id) => normalizeId(id))
      .filter((id) => isValidId(id));
    if (normalizedIds.length === 0) {
      const err = new Error('form_id is required');
      err.statusCode = 400;
      throw err;
    }

    const selectedForms = await orderFormRepo.findByIds(client, normalizedIds);
    if (!selectedForms.length) {
      const err = new Error('Order form not found');
      err.statusCode = 404;
      throw err;
    }

    let formationType = DEFAULT_FORMATION_TYPE;
    if (payload.formation_type != null && String(payload.formation_type).trim() !== '') {
      const n = normalizeOrderFormFormationType(payload.formation_type);
      if (!isAllowedOrderFormFormationType(n)) {
        const err = new Error('Invalid formation_type');
        err.statusCode = 400;
        throw err;
      }
      formationType = n;
    }

    await orderFormRequestRepo.expireActiveByLead(client, paClient.leadId, formationType);

    const token = generateToken();
    const formVersion = String(payload.form_version || 'v1').trim() || 'v1';
    const requestRow = await orderFormRequestRepo.create(client, {
      leadId: paClient.leadId,
      email: paClient.email,
      formationType,
      token,
      expiresAt: null,
      createdByUserId: null,
      formVersion,
      paClientId: pid,
      requestType: 'order_form',
      source: 'pa_portal',
      managedClientId,
    });

    await paActivityLogRepo.create(client, {
      paClientId: pid,
      managedClientId,
      action: managedClientId ? 'additional_order_requested' : 'new_order_requested',
      newValue: requestRow.id,
      performedByPaClientId: pid,
    });

    await client.query('COMMIT');

    return {
      orderFormRequestId: requestRow.id,
      token,
      formationType,
      managedClientId,
      links: selectedForms.map((f) => ({
        id: f.id,
        name: f.name,
        link: appendTokenToLink(f.link, token),
      })),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { createPaPortalOrderFormRequest };
