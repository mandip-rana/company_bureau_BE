const { parseRouteId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const departmentsService = require('./departments.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

async function listDepartments(req, res, handleResponse) {
  try {
    const departments = await departmentsService.list();
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Departments retrieved successfully',
      departments
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getAgentsByDepartmentId(req, res, handleResponse) {
  try {
    const departmentId = parseRouteId(req.params.department_id, 'department_id');
    const result = await departmentsService.getAgentsByDepartmentId(departmentId);
    if (!result) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Department not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Agents retrieved successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listAllAgents(req, res, handleResponse) {
  try {
    const agents = await departmentsService.listAllAgents();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Agents retrieved successfully', { agents });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

module.exports = { listDepartments, getAgentsByDepartmentId, listAllAgents };
