const constants = require('../../shared/constants');
const servicesService = require('./services.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function getSubservices(req, res) {
  try {
    const items = await servicesService.listSubservices();
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Subservices retrieved successfully', {
      items,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getStagesByServiceKey(req, res) {
  try {
    const serviceKey = req.params.service_key ?? req.query.service_key ?? req.query.serviceKey;
    const items = await servicesService.listStagesByServiceKey(serviceKey);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service stages retrieved successfully', {
      service_key: serviceKey != null ? String(serviceKey) : null,
      items,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function getClientDocumentRequirementsByServiceKey(req, res) {
  try {
    const serviceKey = req.params.service_key ?? req.query.service_key ?? req.query.serviceKey;
    const items = await servicesService.listClientDocumentRequirementsByServiceKey(serviceKey);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Client document requirements retrieved', {
      service_key: serviceKey != null ? String(serviceKey) : null,
      items,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  getSubservices,
  getStagesByServiceKey,
  getClientDocumentRequirementsByServiceKey,
};
