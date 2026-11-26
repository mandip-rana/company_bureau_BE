const constants = require('../../shared/constants');
const commissionService = require('./commission.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function getAccess(req, res) {
  try {
    const data = await commissionService.getAccess(req.user);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission access retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getMyCommission(req, res) {
  try {
    const data = await commissionService.getMyCommission(req.user, req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission overview retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdminManagement(req, res) {
  try {
    const data = await commissionService.getAdminManagement(req.user, req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Admin commission management retrieved',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdminSalespersonCommission(req, res) {
  try {
    const data = await commissionService.getAdminSalespersonCommission(
      req.user,
      req.params.userId,
      req.query || {}
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission overview retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getCommissionDepartments(req, res) {
  try {
    const data = await commissionService.getCommissionDepartments(req.user);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission departments retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function setCommissionDepartments(req, res) {
  try {
    const data = await commissionService.setCommissionDepartments(req.user, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission departments updated', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdminSettings(req, res) {
  try {
    const data = await commissionService.getAdminSettings(req.user);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission settings retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateAdminSettings(req, res) {
  try {
    const data = await commissionService.updateAdminSettings(req.user, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission settings updated', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdminSettingsHistory(req, res) {
  try {
    const data = await commissionService.getAdminSettingsHistory(req.user, req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Slab configuration history retrieved',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function listParticipants(req, res) {
  try {
    const data = await commissionService.listParticipants(req.user);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Commission participants retrieved', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function addParticipant(req, res) {
  try {
    const data = await commissionService.addParticipant(req.user, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Participant enrolled', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function removeParticipant(req, res) {
  try {
    const data = await commissionService.removeParticipant(req.user, req.params.userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Participant removed', data);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  getAccess,
  getMyCommission,
  getAdminManagement,
  getAdminSalespersonCommission,
  getCommissionDepartments,
  setCommissionDepartments,
  getAdminSettings,
  updateAdminSettings,
  getAdminSettingsHistory,
  listParticipants,
  addParticipant,
  removeParticipant,
};
