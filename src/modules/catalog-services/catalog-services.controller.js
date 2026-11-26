const constants = require('../../shared/constants');
const catalogServicesService = require('./catalog-services.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function listServices(req, res) {
  try {
    const data = await catalogServicesService.listServices(req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Services retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getServiceById(req, res) {
  try {
    const data = await catalogServicesService.getServiceById(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function createService(req, res) {
  try {
    const data = await catalogServicesService.createService(req.body || {}, req.user?.userId ?? null);
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Service created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateService(req, res) {
  try {
    const data = await catalogServicesService.updateService(
      req.params.id,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function deleteService(req, res) {
  try {
    const data = await catalogServicesService.deleteService(req.params.id, req.user?.userId ?? null);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service deleted successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listClientPrices(req, res) {
  try {
    const data = await catalogServicesService.listClientPrices(req.params.id, req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service client prices retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function createClientPrice(req, res) {
  try {
    const data = await catalogServicesService.createClientPrice(
      req.params.id,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Client-specific service price created successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateClientPrice(req, res) {
  try {
    const data = await catalogServicesService.updateClientPrice(
      req.params.id,
      req.params.override_id,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Client-specific service price updated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function deleteClientPrice(req, res) {
  try {
    const data = await catalogServicesService.deleteClientPrice(
      req.params.id,
      req.params.override_id,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Client-specific service price deleted successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getPriceHistory(req, res) {
  try {
    const data = await catalogServicesService.getServicePriceHistory(req.params.id, req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service price history retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function resolvePrice(req, res) {
  try {
    const data = await catalogServicesService.resolvePriceForClient(req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service price resolved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listXeroOptions(req, res) {
  try {
    const data = catalogServicesService.listXeroCatalogOptions();
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Xero catalog options retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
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
  getPriceHistory,
  resolvePrice,
  listXeroOptions,
};
