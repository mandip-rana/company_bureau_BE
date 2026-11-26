const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const roleRepo = require('../../database/repositories/role.repository');
const sectionRepo = require('../../database/repositories/section.repository');
const constants = require('../../shared/constants');

async function list() {
  return roleRepo.list();
}

async function listWithPermissions() {
  const roles = await roleRepo.list();
  const withPerms = await Promise.all(
    roles.map(async (r) => {
      const permissions = await roleRepo.getPermissionsForRole(r.id);
      return { ...r, permissions };
    })
  );
  return withPerms;
}

async function getById(id) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid role id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const role = await roleRepo.findById(numId);
  if (!role) {
    const err = new Error('Role not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const permissions = await roleRepo.getPermissionsForRole(numId);
  return { ...role, permissions };
}

async function create(data) {
  const name = (data.name || '').trim();
  if (!name) {
    const err = new Error('Role name is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await roleRepo.findByName(name);
  if (existing) {
    const err = new Error('A role with this name already exists');
    err.statusCode = constants.HTTP_STATUS.CONFLICT;
    throw err;
  }
  const explicitPermissions = data.permissions || [];
  const permissionsToApply = explicitPermissions;
  const client = await pool.connect();
  try {
    const role = await roleRepo.create(client, {
      name,
      description: data.description,
      priority: data.priority,
    });
    if (permissionsToApply.length > 0) {
      await roleRepo.setPermissionsForRole(client, role.id, permissionsToApply);
    }
    const full = await getById(role.id);
    return full;
  } finally {
    client.release();
  }
}

async function update(id, data) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid role id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await roleRepo.findById(numId);
  if (!existing) {
    const err = new Error('Role not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  if (data.name !== undefined) {
    const name = (data.name || '').trim();
    if (!name) {
      const err = new Error('Role name cannot be empty');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const duplicate = await roleRepo.findByName(name);
    if (duplicate && !sameId(duplicate.id, numId)) {
      const err = new Error('A role with this name already exists');
      err.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw err;
    }
  }
  const client = await pool.connect();
  try {
    await roleRepo.update(client, numId, {
      name: data.name,
      description: data.description,
    });
    if (data.permissions !== undefined) {
      await roleRepo.setPermissionsForRole(client, numId, data.permissions);
    }
    return getById(numId);
  } finally {
    client.release();
  }
}

async function remove(id) {
  const numId = normalizeId(id);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid role id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await roleRepo.findById(numId);
  if (!existing) {
    const err = new Error('Role not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const deleted = await roleRepo.deleteById(client, numId);
    if (!deleted) {
      const err = new Error('Role not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    await client.query('COMMIT');
    return { deleted: true };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function listSections() {
  return sectionRepo.list();
}

module.exports = {
  list,
  listWithPermissions,
  getById,
  create,
  update,
  remove,
  listSections,
};
