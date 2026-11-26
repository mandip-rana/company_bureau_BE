const constants = require('../../shared/constants');
const taskAutomationService = require('./task-automation.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function listRules(req, res) {
  try {
    const data = await taskAutomationService.listRules(req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task automation rules retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function createRule(req, res) {
  try {
    const data = await taskAutomationService.createRule(req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Task automation rule created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getRuleById(req, res) {
  try {
    const data = await taskAutomationService.getRuleById(req.params.id);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Task automation rule retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateRule(req, res) {
  try {
    const data = await taskAutomationService.updateRule(req.params.id, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task automation rule updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function deleteRule(req, res) {
  try {
    const data = await taskAutomationService.deleteRule(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Task automation rule deleted successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getTemplateSuggestion(req, res) {
  try {
    const data = await taskAutomationService.getTemplateSuggestion(req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Task automation template suggestion retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  listRules,
  getRuleById,
  createRule,
  updateRule,
  deleteRule,
  getTemplateSuggestion,
};
