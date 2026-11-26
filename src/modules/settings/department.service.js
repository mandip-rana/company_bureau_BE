const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const departmentRepo = require('../../database/repositories/department.repository');
const constants = require('../../shared/constants');

async function list() {
  return departmentRepo.list();
}

async function getById(id) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid department id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const dept = await departmentRepo.findById(numId);
  if (!dept) {
    const err = new Error('Department not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return dept;
}

async function create(data) {
  const name = (data.name || '').trim();
  if (!name) {
    const err = new Error('Department name is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await departmentRepo.findByName(name);
  if (existing) {
    const err = new Error('A department with this name already exists');
    err.statusCode = constants.HTTP_STATUS.CONFLICT;
    throw err;
  }
  return departmentRepo.create(pool, { name, description: data.description });
}

async function update(id, data) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid department id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await departmentRepo.findById(numId);
  if (!existing) {
    const err = new Error('Department not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  if (data.name !== undefined) {
    const name = (data.name || '').trim();
    if (!name) {
      const err = new Error('Department name cannot be empty');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const duplicate = await departmentRepo.findByName(name);
    if (duplicate && duplicate.id !== numId) {
      const err = new Error('A department with this name already exists');
      err.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw err;
    }
  }
  return departmentRepo.update(pool, numId, { name: data.name, description: data.description });
}

async function remove(id) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid department id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await departmentRepo.findById(numId);
  if (!existing) {
    const err = new Error('Department not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const deleted = await departmentRepo.deleteById(pool, numId);
  return { deleted: !!deleted };
}

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
};
