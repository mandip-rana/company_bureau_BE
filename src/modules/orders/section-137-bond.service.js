const { pool } = require('../../config/database');
const { normalizeId, requireId } = require('../../shared/utils/id.util.js');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const clientRepo = require('../../database/repositories/client.repository');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const { orderIncludesFormationService } = require('../order-form-requests/additional-one-off-aos.util');
const {
  APPLICATION_FORM_SENT_STAGE_KEY,
  loadBondDocsBrochureIndex,
  composeSection137BondApplicationFormSentEmailPackage,
} = require('./section-137-bond-application-form-email.builder');
const {
  APPLICATION_LODGED_WITH_AVIVA_STAGE_KEY,
  composeSection137BondAvivaLodgedEmailPackage,
} = require('./section-137-bond-aviva-lodged-email.builder');

const SECTION_137_BOND_AOS_KEY = 'section_137_bond_aos';

function deriveClientSalutationName(clientRow) {
  if (!clientRow) return 'there';
  const raw = String(clientRow.primaryContactName || clientRow.contactName || '').trim();
  return raw || 'there';
}

function deriveFirstNameFromClient(clientRow) {
  if (!clientRow) return 'there';
  const raw = String(clientRow.primaryContactName || clientRow.contactName || '').trim();
  if (!raw) return 'there';
  const token = raw.split(/\s+/).filter(Boolean)[0];
  return token || 'there';
}

function parseBondStartDateInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  for (const key of ['bond_start_date', 'bondStartDate', 'bond_start']) {
    const raw = b[key];
    if (raw == null || String(raw).trim() === '') continue;
    const normalized = servicePortfolioRepo.normalizeArdDateInput(raw);
    if (normalized) return normalized;
  }
  return null;
}

async function assertSection137BondOrderService(client, orderId, serviceId) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');

  const order = await orderRepo.findById(client, oid);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = 404;
    throw err;
  }

  const orderService = await orderServiceRepo.findById(client, sid);
  if (!orderService || normalizeId(orderService.orderId) !== oid) {
    const err = new Error('Order service not found for this order');
    err.statusCode = 404;
    throw err;
  }

  const st = String(orderService.serviceType || '')
    .trim()
    .toLowerCase();
  if (st !== 'one_off') {
    const err = new Error(
      'This endpoint is only for additional one-off order services (service_type = one_off)'
    );
    err.statusCode = 400;
    throw err;
  }

  const serviceKey = String(orderService.serviceKey || '')
    .trim()
    .toLowerCase();
  if (serviceKey !== SECTION_137_BOND_AOS_KEY) {
    const err = new Error(
      'This endpoint is only for Section 137 Bond order services (service_key = section_137_bond_aos)'
    );
    err.statusCode = 400;
    throw err;
  }

  return { order, orderService };
}

function formatClientContact(clientRow) {
  if (!clientRow) return null;
  const name =
    [clientRow.contactName, clientRow.primaryContactName].find(
      (v) => v != null && String(v).trim() !== ''
    ) ?? null;
  const email = clientRow.email != null && String(clientRow.email).trim() ? clientRow.email : null;
  const phone = clientRow.phone != null && String(clientRow.phone).trim() ? clientRow.phone : null;
  if (!name && !email && !phone) return null;
  return { name, email, phone };
}

function formatBondDatesSaveResponse({ order, orderService, portfolio, clientRow }) {
  const clientContact = formatClientContact(clientRow);
  return {
    order_id: normalizeId(order.id),
    order_code: order.orderCode ?? null,
    service_id: normalizeId(orderService.id),
    service_key: orderService.serviceKey ?? null,
    portfolio_id: portfolio.id,
    company_name: portfolio.companyName ?? null,
    cro_number: portfolio.companyNumber ?? null,
    company_number: portfolio.companyNumber ?? null,
    bond_start_date: portfolio.bondStartDate ?? null,
    bond_expiry_date: portfolio.bondExpiryDate ?? null,
    bond_expiry_days: servicePortfolioRepo.SECTION_137_BOND_EXPIRY_DAYS,
    client_contact: clientContact,
    clientContact,
  };
}

async function saveSection137BondDates(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { order, orderService } = await assertSection137BondOrderService(
      client,
      orderId,
      serviceId
    );

    const bondStartDate = parseBondStartDateInput(body);
    if (!bondStartDate) {
      const err = new Error('bond_start_date is required (use YYYY-MM-DD, e.g. 2024-06-15)');
      err.statusCode = 400;
      throw err;
    }

    const existing = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const portfolio = await servicePortfolioRepo.updateSection137BondDatesByOrderServiceId(
      client,
      serviceId,
      bondStartDate,
      {
        activityType: 'section_137_bond_dates_saved',
        activityNote: 'Bond start and expiry dates recorded',
        activityByUserId: performedByUserId ?? null,
      }
    );
    if (!portfolio) {
      const err = new Error('Failed to save bond dates for this order service');
      err.statusCode = 500;
      throw err;
    }

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    await client.query('COMMIT');

    return formatBondDatesSaveResponse({ order, orderService, portfolio, clientRow });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Application Form Sent email preview for Section 137 Bond (`section_137_bond_aos`).
 * Document checklist defaults depend on bundled vs standalone order context.
 */
async function getSection137BondApplicationFormSentEmailPreview(
  orderId,
  serviceId,
  { clientNameOverride = null, query = {} } = {}
) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertSection137BondOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let clientName = deriveClientSalutationName(clientRow);
    if (clientNameOverride != null && String(clientNameOverride).trim()) {
      clientName = String(clientNameOverride).trim();
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const orderServices = await orderServiceRepo.listByOrderId(client, order.id);
    const isBundledWithFormation = orderIncludesFormationService(null, orderServices);

    const brochureByFileName = await loadBondDocsBrochureIndex(client);
    const composed = composeSection137BondApplicationFormSentEmailPackage({
      clientName,
      isBundledWithFormation,
      query,
      brochureByFileName,
    });

    const stage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      normalizeId(serviceId),
      APPLICATION_FORM_SENT_STAGE_KEY
    );

    return {
      ...composed,
      client_name: clientName,
      first_name: deriveFirstNameFromClient(clientRow),
      to,
      stage_id: stage?.id ?? null,
      stage_key: APPLICATION_FORM_SENT_STAGE_KEY,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Application Lodged with Aviva email preview for Section 137 Bond (`section_137_bond_aos`).
 */
async function getSection137BondAvivaLodgedEmailPreview(
  orderId,
  serviceId,
  { clientNameOverride = null } = {}
) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertSection137BondOrderService(
      client,
      orderId,
      serviceId
    );

    let clientRow = null;
    if (order.clientId != null) {
      clientRow = await clientRepo.findById(client, order.clientId);
    }

    let clientName = deriveClientSalutationName(clientRow);
    if (clientNameOverride != null && String(clientNameOverride).trim()) {
      clientName = String(clientNameOverride).trim();
    }

    const to =
      clientRow?.email != null && String(clientRow.email).trim()
        ? String(clientRow.email).trim()
        : null;

    const composed = composeSection137BondAvivaLodgedEmailPackage(clientName);

    const stage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      normalizeId(serviceId),
      APPLICATION_LODGED_WITH_AVIVA_STAGE_KEY
    );

    return {
      ...composed,
      client_name: clientName,
      first_name: deriveFirstNameFromClient(clientRow),
      to,
      stage_id: stage?.id ?? null,
      stage_key: APPLICATION_LODGED_WITH_AVIVA_STAGE_KEY,
      service_key: orderService.serviceKey ?? null,
      service_type: orderService.serviceType ?? null,
    };
  } finally {
    client.release();
  }
}

module.exports = {
  SECTION_137_BOND_AOS_KEY,
  saveSection137BondDates,
  getSection137BondApplicationFormSentEmailPreview,
  getSection137BondAvivaLodgedEmailPreview,
};
