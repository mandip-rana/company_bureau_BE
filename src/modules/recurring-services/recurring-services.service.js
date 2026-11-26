const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const { parseRouteId, sameId } = require('../../shared/utils/id.util.js');
const recurringServiceRepo = require('../../database/repositories/recurring-service.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const clientRepo = require('../../database/repositories/client.repository');
const userRepo = require('../../database/repositories/user.repository');
const { validateUpdateRecurringService } = require('./recurring-services.validation');

function validationError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

async function assertOrderServiceOnOrder(client, orderId, serviceId) {
  const orderService = await orderServiceRepo.findById(client, serviceId);
  if (!orderService) {
    throw validationError('Order service not found', constants.HTTP_STATUS.NOT_FOUND);
  }
  if (!sameId(orderService.orderId, orderId)) {
    throw validationError('Service does not belong to this order', constants.HTTP_STATUS.BAD_REQUEST);
  }
  return orderService;
}

async function applyRecurringServiceUpdate(client, existing, data, flags) {
  const { hasRecurring, hasOrderService, hasClient } = flags;

  if (data.recurring.accountManagerUserId) {
    const users = await userRepo.findByIdsWithClient(client, [data.recurring.accountManagerUserId]);
    if (!users.length) {
      throw validationError('account_manager_user_id not found', constants.HTTP_STATUS.BAD_REQUEST);
    }
  }

  if (hasRecurring) {
    await recurringServiceRepo.updateById(client, existing.id, data.recurring);
  }

  if (hasOrderService) {
    await orderServiceRepo.updateCompanyIncorporationByOrderScope(
      client,
      existing.orderId,
      existing.orderServiceId,
      data.orderService
    );
  }

  if (hasClient && Object.keys(data.client).length) {
    await clientRepo.update(client, existing.clientId, data.client);
  }
}

async function getRecurringServiceById(idInput) {
  const id = parseRouteId(idInput, 'recurring_service_id');
  const client = await pool.connect();
  try {
    const row = await recurringServiceRepo.findEnrichedById(client, id);
    if (!row) throw validationError('Recurring service not found', constants.HTTP_STATUS.NOT_FOUND);
    return row;
  } finally {
    client.release();
  }
}

async function getRecurringServiceByOrderServiceId(orderIdInput, serviceIdInput) {
  const orderId = parseRouteId(orderIdInput, 'order_id');
  const serviceId = parseRouteId(serviceIdInput, 'service_id');
  const client = await pool.connect();
  try {
    await assertOrderServiceOnOrder(client, orderId, serviceId);
    const row = await recurringServiceRepo.findEnrichedByOrderServiceId(client, serviceId);
    if (!row) {
      throw validationError('Recurring service not found for this order service', constants.HTTP_STATUS.NOT_FOUND);
    }
    return row;
  } finally {
    client.release();
  }
}

async function updateRecurringService(idInput, body, userId = null) {
  const id = parseRouteId(idInput, 'recurring_service_id');
  const { data, errors, hasRecurring, hasOrderService, hasClient } = validateUpdateRecurringService(body);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await recurringServiceRepo.findById(client, id);
    if (!existing) {
      throw validationError('Recurring service not found', constants.HTTP_STATUS.NOT_FOUND);
    }

    await applyRecurringServiceUpdate(client, existing, data, {
      hasRecurring,
      hasOrderService,
      hasClient,
    });

    await client.query('COMMIT');

    const updated = await recurringServiceRepo.findEnrichedById(client, id);
    return updated;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function updateRecurringServiceByOrderServiceId(orderIdInput, serviceIdInput, body, userId = null) {
  const orderId = parseRouteId(orderIdInput, 'order_id');
  const serviceId = parseRouteId(serviceIdInput, 'service_id');
  const { data, errors, hasRecurring, hasOrderService, hasClient } = validateUpdateRecurringService(body);
  if (errors.length) throw validationError(errors.join('; '));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await assertOrderServiceOnOrder(client, orderId, serviceId);

    const existing = await recurringServiceRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      throw validationError('Recurring service not found for this order service', constants.HTTP_STATUS.NOT_FOUND);
    }

    await applyRecurringServiceUpdate(client, existing, data, {
      hasRecurring,
      hasOrderService,
      hasClient,
    });

    await client.query('COMMIT');

    const updated = await recurringServiceRepo.findEnrichedByOrderServiceId(client, serviceId);
    return updated;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  getRecurringServiceById,
  getRecurringServiceByOrderServiceId,
  updateRecurringService,
  updateRecurringServiceByOrderServiceId,
};
