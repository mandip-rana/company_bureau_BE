const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const shelfDirectorRepo = require('../../database/repositories/shelf-director.repository');
const shelfDirectorValidation = require('./shelf-director.validation');

function toApi(d) {
  if (!d) return null;
  return {
    id: d.id,
    first_name: d.firstName,
    last_name: d.lastName,
    directorship_count: d.maxDirectorships,
    slots_used: d.slotsUsed,
    available_directorships: d.availableSlots,
    is_active: d.isActive,
    created_at: d.createdAt,
    updated_at: d.updatedAt,
  };
}

async function create(body) {
  const { errors, firstName, lastName } = shelfDirectorValidation.validateCreate(body);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const maxRaw = body.directorship_count ?? body.max_directorships ?? body.maxDirectorships;
  const maxDirectorships =
    maxRaw !== undefined && maxRaw !== null && maxRaw !== '' ? Number(maxRaw) : 25;
  const isActive = !(body.is_active === false || body.isActive === false);
  const row = await shelfDirectorRepo.create(pool, {
    firstName,
    lastName,
    maxDirectorships,
    isActive,
  });
  return toApi(row);
}

async function update(id, body) {
  const { errors, patch } = shelfDirectorValidation.validateUpdate(body);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!Object.keys(patch).length) {
    const err = new Error('No valid fields to update');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await shelfDirectorRepo.findById(pool, id, true);
  if (!existing) {
    const err = new Error('Director not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  if (patch.maxDirectorships !== undefined) {
    const used = await shelfDirectorRepo.countSlotsUsed(pool, id, null);
    if (patch.maxDirectorships < used) {
      const err = new Error(
        `directorship_count cannot be less than current assignments (${used} active companies)`
      );
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
  }
  const row = await shelfDirectorRepo.update(pool, id, patch);
  return toApi(row);
}

async function getById(id) {
  const row = await shelfDirectorRepo.findById(pool, id, true);
  if (!row) {
    const err = new Error('Director not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return toApi(row);
}

async function list({ page, limit, activeOnly }) {
  const result = await shelfDirectorRepo.listPaginated(pool, { page, limit, activeOnly });
  return {
    ...result,
    items: result.items.map(toApi),
  };
}

async function search(q, { page, limit, activeOnly }) {
  if (!q || !String(q).trim()) {
    const err = new Error('Search query (q) is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const result = await shelfDirectorRepo.search(pool, q, { page, limit, activeOnly });
  return {
    ...result,
    items: result.items.map(toApi),
  };
}

/** Options for dropdowns: directors with remaining capacity (and optional inactive filter). */
async function listForSelect({ activeOnly = true, requireAvailability = false } = {}) {
  const result = await shelfDirectorRepo.listPaginated(pool, {
    page: 1,
    limit: 500,
    activeOnly,
  });
  let items = result.items.map(toApi);
  if (requireAvailability) {
    items = items.filter((d) => d.available_directorships > 0);
  }
  return { items };
}

module.exports = {
  create,
  update,
  getById,
  list,
  search,
  listForSelect,
};
