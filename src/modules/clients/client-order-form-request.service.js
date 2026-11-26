const crypto = require('crypto');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const { normalizeId, isValidId, requireId } = require('../../shared/utils/id.util');
const clientRepo = require('../../database/repositories/client.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const orderFormRepo = require('../../database/repositories/order-form.repository');
const orderFormRequestRepo = require('../../database/repositories/order-form-request.repository');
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

async function resolveLeadForClientOrderForm(dbClient, clientId) {
  const cid = requireId(clientId, 'client_id');
  const rows = await leadRepo.listAssociatedSummariesByClientId(dbClient, cid);
  if (rows.length > 0) {
    return normalizeId(rows[0].id);
  }

  const clientRow = await clientRepo.findById(dbClient, cid);
  if (clientRow?.enquiryId) {
    const byEnquiry = await leadRepo.findByEnquiryId(dbClient, clientRow.enquiryId);
    if (byEnquiry?.id) return normalizeId(byEnquiry.id);
  }

  const err = new Error('Client has no associated lead for order form');
  err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
  throw err;
}

function resolveRequestEmail(clientRow, leadFull) {
  const fromClient = (clientRow?.email || '').trim();
  if (fromClient) return fromClient;
  const fromLead = (leadFull?.email || leadFull?.clientEmail || '').trim();
  if (fromLead) return fromLead;
  const err = new Error('Client has no email address for order form request');
  err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
  throw err;
}

/**
 * CRM: create tokenised order form request for an existing client (additional order).
 * On submit, the standard order-form pipeline creates a new order under the same client.
 */
async function createClientOrderFormRequest(clientId, payload, userId) {
  if (!userId) {
    const err = new Error('Unauthorized');
    err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cid = requireId(clientId, 'client_id');
    const clientRow = await clientRepo.findById(client, cid);
    if (!clientRow) {
      const err = new Error('Client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const leadId = await resolveLeadForClientOrderForm(client, cid);
    const leadFull = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!leadFull) {
      const err = new Error('Associated lead not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const toEmail = resolveRequestEmail(clientRow, leadFull);

    const formIds = Array.isArray(payload.form_id)
      ? payload.form_id
      : [payload.form_id ?? payload.formId];
    const normalizedIds = formIds
      .filter((id) => id != null && id !== '')
      .map((id) => normalizeId(id))
      .filter((id) => isValidId(id));
    if (normalizedIds.length === 0) {
      const err = new Error('form_id is required');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const selectedForms = await orderFormRepo.findByIds(client, normalizedIds);
    if (!selectedForms.length) {
      const err = new Error('Order form not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    let formationType = DEFAULT_FORMATION_TYPE;
    if (payload.formation_type != null && String(payload.formation_type).trim() !== '') {
      const n = normalizeOrderFormFormationType(payload.formation_type);
      if (!isAllowedOrderFormFormationType(n)) {
        const err = new Error('Invalid formation_type');
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      formationType = n;
    }

    await orderFormRequestRepo.expireActiveByLead(client, leadId, formationType);

    const token = generateToken();
    const formVersion = String(payload.form_version || payload.formVersion || 'v1').trim() || 'v1';
    const requestRow = await orderFormRequestRepo.create(client, {
      leadId,
      email: toEmail,
      formationType,
      token,
      expiresAt: null,
      createdByUserId: userId,
      formVersion,
      requestType: 'order_form',
      source: 'crm',
      clientId: cid,
    });

    await client.query('COMMIT');

    return {
      clientId: cid,
      leadId,
      orderFormRequestId: requestRow.id,
      token,
      formationType,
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

module.exports = {
  createClientOrderFormRequest,
};
