const constants = require('../../shared/constants');
const departmentService = require('./department.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

async function list(req, res) {
  try {
    const list = await departmentService.list();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Departments retrieved successfully', list);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getById(req, res) {
  try {
    const dept = await departmentService.getById(req.params.id);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Department retrieved successfully', dept);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function create(req, res) {
  try {
    const created = await departmentService.create(req.body);
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Department created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function update(req, res) {
  try {
    const updated = await departmentService.update(req.params.id, req.body);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Department updated successfully', updated);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function remove(req, res) {
  try {
    const result = await departmentService.remove(req.params.id);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Department deleted successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
};
