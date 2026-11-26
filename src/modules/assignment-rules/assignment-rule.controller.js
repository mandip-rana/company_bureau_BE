const constants = require('../../shared/constants');
const assignmentRuleService = require('./assignment-rule.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function listRules(req, res) {
  try {
    const data = await assignmentRuleService.listRules(req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Assignment rules retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listServiceCatalog(req, res) {
  try {
    const items = await assignmentRuleService.listServiceCatalog();
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Assignment rule service catalog retrieved successfully', {
      items,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function createRule(req, res) {
  try {
    const data = await assignmentRuleService.createRule(req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Assignment rule created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getRuleById(req, res) {
  try {
    const data = await assignmentRuleService.getRuleById(req.params.id);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Assignment rule retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateRule(req, res) {
  try {
    const data = await assignmentRuleService.updateRule(req.params.id, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Assignment rule updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function deleteRule(req, res) {
  try {
    const data = await assignmentRuleService.deleteRule(req.params.id);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Assignment rule deleted successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  listRules,
  listServiceCatalog,
  getRuleById,
  createRule,
  updateRule,
  deleteRule,
};
