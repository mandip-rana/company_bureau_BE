const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const { normalizeId, parseRouteId } = require('../../shared/utils/id.util.js');
const catalogServiceRepo = require('../../database/repositories/catalog-service.repository');
const catalogServiceClientPriceRepo = require('../../database/repositories/catalog-service-client-price.repository');
const catalogServicePriceHistoryRepo = require('../../database/repositories/catalog-service-price-history.repository');
const clientRepo = require('../../database/repositories/client.repository');
const {
  enrichServicePricingFields,
  resolveServicePrice,
} = require('./service-pricing.util');
const {
  formatPriceHistoryResponse,
  collectClientIdsFromHistoryRows,
} = require('./catalog-service-price-history.mapper');
const {
  validateCreateService,
  validateUpdateService,
  validateClientPriceBody,
  validateResolvePriceQuery,
} = require('./catalog-services.validation');

const TRACKED_SERVICE_FIELDS = [
  'serviceId',
  'serviceName',
  'serviceCode',
  'workflowServiceKey',
  'xeroProductName',
  'xeroAccountName',
  'standardPrice',
  'paPrice',
  'vatPercent',
  'isVatIncluded',
  'isActive',
  'outlay',
  'isCommissionEligible',
];

function validationError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function pickTrackedServiceSnapshot(service) {
  if (!service) return null;
  const snap = {};
  for (const key of TRACKED_SERVICE_FIELDS) {
    if (service[key] !== undefined) snap[key] = service[key];
  }
  return snap;
}

async function logServiceFieldChanges(
  db,
  { catalogServiceId, before, after, userId, changeType = 'service_global' }
) {
  const oldSnap = pickTrackedServiceSnapshot(before);
  const newSnap = pickTrackedServiceSnapshot(after);
  const changes = {};
  for (const key of TRACKED_SERVICE_FIELDS) {
    const oldVal = oldSnap?.[key];
    const newVal = newSnap?.[key];
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      changes[key] = { from: oldVal ?? null, to: newVal ?? null };
    }
  }
  if (!Object.keys(changes).length) return null;

  return catalogServicePriceHistoryRepo.insert(db, {
    catalogServiceId,
    changeType,
    summary: `Updated service fields: ${Object.keys(changes).join(', ')}`,
    oldValue: oldSnap,
    newValue: newSnap,
    changedByUserId: userId,
  });
}

async function listServices(query = {}) {
  const client = await pool.connect();
  try {
    const result = await catalogServiceRepo.list(client, query);
    return {
      ...result,
      items: result.items.map(enrichServicePricingFields),
    };
  } finally {
    client.release();
  }
}

async function getServiceById(idInput) {
  const id = parseRouteId(idInput, 'service_id');
  const client = await pool.connect();
  try {
    const row = await catalogServiceRepo.findById(client, id);
    if (!row) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);
    return enrichServicePricingFields(row);
  } finally {
    client.release();
  }
}

async function createService(body, userId = null) {
  const { data, errors } = validateCreateService(body);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (data.serviceId) {
      const dup = await catalogServiceRepo.findByServiceId(client, data.serviceId);
      if (dup) throw validationError('service_id is already in use', constants.HTTP_STATUS.CONFLICT);
    }

    const created = await catalogServiceRepo.create(client, { ...data, userId });
    await catalogServicePriceHistoryRepo.insert(client, {
      catalogServiceId: created.id,
      changeType: 'created',
      summary: `Created service "${created.serviceName}"`,
      newValue: pickTrackedServiceSnapshot(created),
      changedByUserId: userId,
    });
    await client.query('COMMIT');
    return enrichServicePricingFields(created);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function updateService(idInput, body, userId = null) {
  const id = parseRouteId(idInput, 'service_id');
  const { data, errors } = validateUpdateService(body);
  if (errors.length) throw validationError(errors.join('; '));
  if (!Object.keys(data).length) throw validationError('No valid fields to update');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const before = await catalogServiceRepo.findById(client, id);
    if (!before) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);

    if (data.serviceId) {
      const dup = await catalogServiceRepo.findByServiceId(client, data.serviceId, id);
      if (dup) throw validationError('service_id is already in use', constants.HTTP_STATUS.CONFLICT);
    }

    const updated = await catalogServiceRepo.update(client, id, { ...data, userId });
    await logServiceFieldChanges(client, {
      catalogServiceId: id,
      before,
      after: updated,
      userId,
      changeType: 'service_global',
    });
    await client.query('COMMIT');
    return enrichServicePricingFields(updated);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function deleteService(idInput, userId = null) {
  const id = parseRouteId(idInput, 'service_id');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const before = await catalogServiceRepo.findById(client, id);
    if (!before) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);

    await catalogServicePriceHistoryRepo.insert(client, {
      catalogServiceId: id,
      changeType: 'deleted',
      summary: `Deleted service "${before.serviceName}"`,
      oldValue: pickTrackedServiceSnapshot(before),
      changedByUserId: userId,
    });
    const deleted = await catalogServiceRepo.deleteById(client, id);
    await client.query('COMMIT');
    return deleted;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function listClientPrices(serviceIdInput, query = {}) {
  const catalogServiceId = parseRouteId(serviceIdInput, 'service_id');
  const client = await pool.connect();
  try {
    const service = await catalogServiceRepo.findById(client, catalogServiceId);
    if (!service) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);
    const items = await catalogServiceClientPriceRepo.listByServiceId(client, catalogServiceId, query);
    return {
      catalogServiceId,
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      items: items.map((row) => ({
        ...row,
        resolved: resolveServicePrice({
          service,
          client: { id: row.clientId, clientType: row.clientType },
          clientOverride: row,
        }),
      })),
    };
  } finally {
    client.release();
  }
}

async function createClientPrice(serviceIdInput, body, userId = null) {
  const catalogServiceId = parseRouteId(serviceIdInput, 'service_id');
  const { data, errors } = validateClientPriceBody(body, { partial: false });
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const service = await catalogServiceRepo.findById(client, catalogServiceId);
    if (!service) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);

    const clientRow = await clientRepo.findById(client, data.clientId);
    if (!clientRow) throw validationError('Client not found', constants.HTTP_STATUS.NOT_FOUND);

    const existing = await catalogServiceClientPriceRepo.findByServiceAndClient(
      client,
      catalogServiceId,
      data.clientId
    );
    if (existing) {
      throw validationError(
        'Client-specific price already exists for this service',
        constants.HTTP_STATUS.CONFLICT
      );
    }

    const created = await catalogServiceClientPriceRepo.create(client, {
      catalogServiceId,
      ...data,
      userId,
    });

    await catalogServicePriceHistoryRepo.insert(client, {
      catalogServiceId,
      catalogServiceClientPriceId: created.id,
      changeType: 'client_override_created',
      summary: `Client override for ${clientRow.companyName || clientRow.clientCode || data.clientId}`,
      newValue: {
        clientId: created.clientId,
        price: created.price,
        vatPercent: created.vatPercent,
      },
      changedByUserId: userId,
    });

    await client.query('COMMIT');
    return {
      ...created,
      resolved: resolveServicePrice({
        service,
        client: clientRow,
        clientOverride: created,
      }),
    };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function updateClientPrice(serviceIdInput, overrideIdInput, body, userId = null) {
  const catalogServiceId = parseRouteId(serviceIdInput, 'service_id');
  const overrideId = parseRouteId(overrideIdInput, 'client_price_id');
  const { data, errors } = validateClientPriceBody(body, { partial: true });
  if (errors.length) throw validationError(errors.join('; '));
  if (!Object.keys(data).length) throw validationError('No valid fields to update');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const service = await catalogServiceRepo.findById(client, catalogServiceId);
    if (!service) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);

    const before = await catalogServiceClientPriceRepo.findById(client, overrideId);
    if (!before || before.catalogServiceId !== catalogServiceId) {
      throw validationError('Client-specific price not found', constants.HTTP_STATUS.NOT_FOUND);
    }

    const updated = await catalogServiceClientPriceRepo.update(client, overrideId, { ...data, userId });
    await catalogServicePriceHistoryRepo.insert(client, {
      catalogServiceId,
      catalogServiceClientPriceId: overrideId,
      changeType: 'client_override_updated',
      summary: `Updated client override for ${updated.clientCompanyName || updated.clientId}`,
      oldValue: { price: before.price, vatPercent: before.vatPercent, notes: before.notes },
      newValue: { price: updated.price, vatPercent: updated.vatPercent, notes: updated.notes },
      changedByUserId: userId,
    });

    await client.query('COMMIT');
    const clientRow = await clientRepo.findById(client, updated.clientId);
    return {
      ...updated,
      resolved: resolveServicePrice({
        service,
        client: clientRow,
        clientOverride: updated,
      }),
    };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function deleteClientPrice(serviceIdInput, overrideIdInput, userId = null) {
  const catalogServiceId = parseRouteId(serviceIdInput, 'service_id');
  const overrideId = parseRouteId(overrideIdInput, 'client_price_id');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const before = await catalogServiceClientPriceRepo.findById(client, overrideId);
    if (!before || before.catalogServiceId !== catalogServiceId) {
      throw validationError('Client-specific price not found', constants.HTTP_STATUS.NOT_FOUND);
    }

    await catalogServicePriceHistoryRepo.insert(client, {
      catalogServiceId,
      catalogServiceClientPriceId: overrideId,
      changeType: 'client_override_deleted',
      summary: `Removed client override for ${before.clientCompanyName || before.clientId}`,
      oldValue: { clientId: before.clientId, price: before.price, vatPercent: before.vatPercent },
      changedByUserId: userId,
    });

    const deleted = await catalogServiceClientPriceRepo.deleteById(client, overrideId);
    await client.query('COMMIT');
    return deleted;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function getServicePriceHistory(serviceIdInput, query = {}) {
  const catalogServiceId = parseRouteId(serviceIdInput, 'service_id');
  const client = await pool.connect();
  try {
    const service = await catalogServiceRepo.findById(client, catalogServiceId);
    if (!service) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);
    const listResult = await catalogServicePriceHistoryRepo.listByServiceId(
      client,
      catalogServiceId,
      query
    );
    const clientIds = collectClientIdsFromHistoryRows(listResult.items);
    const clientRows = clientIds.length ? await clientRepo.findByIds(client, clientIds) : [];
    return formatPriceHistoryResponse(service, listResult, clientRows);
  } finally {
    client.release();
  }
}

async function resolvePriceForClient(query = {}) {
  const { catalogServiceId, externalServiceId, clientId, errors } = validateResolvePriceQuery(query);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    let service = null;
    if (catalogServiceId) {
      service = await catalogServiceRepo.findById(client, catalogServiceId);
    } else if (externalServiceId) {
      service = await catalogServiceRepo.findByServiceId(client, externalServiceId);
    }
    if (!service) throw validationError('Service not found', constants.HTTP_STATUS.NOT_FOUND);

    const clientRow = await clientRepo.findById(client, clientId);
    if (!clientRow) throw validationError('Client not found', constants.HTTP_STATUS.NOT_FOUND);

    const override = await catalogServiceClientPriceRepo.findByServiceAndClient(
      client,
      service.id,
      clientId
    );
    const resolved = resolveServicePrice({
      service,
      client: clientRow,
      clientOverride: override,
    });

    return {
      service: enrichServicePricingFields(service),
      client: {
        id: normalizeId(clientRow.id),
        companyName: clientRow.companyName,
        clientType: clientRow.clientType,
      },
      clientOverride: override,
      pricing: resolved,
    };
  } finally {
    client.release();
  }
}

/** Stub until live Xero catalog sync is implemented. */
function listXeroCatalogOptions() {
  return {
    xeroProducts: [],
    xeroAccounts: [],
    source: 'stub',
    message:
      'Xero catalog sync is not configured. Map xero_product_name and xero_account_name on each service; options will populate when Xero integration is enabled.',
  };
}

module.exports = {
  listServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
  listClientPrices,
  createClientPrice,
  updateClientPrice,
  deleteClientPrice,
  getServicePriceHistory,
  resolvePriceForClient,
  listXeroCatalogOptions,
  resolveServicePrice,
};
