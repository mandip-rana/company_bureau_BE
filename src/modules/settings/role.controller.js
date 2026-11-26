const constants = require('../../shared/constants');
const roleService = require('./role.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

async function list(req, res) {
  try {
    const withPermissions = req.query.with_permissions === 'true';
    const list = withPermissions
      ? await roleService.listWithPermissions()
      : await roleService.list();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Roles retrieved successfully', list);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getById(req, res) {
  try {
    const role = await roleService.getById(req.params.id);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Role retrieved successfully', role);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function create(req, res) {
  try {
    const created = await roleService.create(req.body);
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Role created successfully', created);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function update(req, res) {
  try {
    const updated = await roleService.update(req.params.id, req.body);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Role updated successfully', updated);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function remove(req, res) {
  try {
    const result = await roleService.remove(req.params.id);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Role deleted successfully', result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function listSections(req, res) {
  try {
    const list = await roleService.listSections();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Sections retrieved successfully', list);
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
  listSections,
};
