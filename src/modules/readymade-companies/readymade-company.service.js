const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const {
  READYMADE_COMPANY_STATUS,
  normalizeReadymadeCompanyStatus,
  statusConsumesDirectorSlot,
} = require('./readymade-company-status.constants');
const readymadeRepo = require('../../database/repositories/readymade-company-inventory.repository');
const shelfDirectorRepo = require('../../database/repositories/shelf-director.repository');
const historyRepo = require('../../database/repositories/readymade-director-assignment-history.repository');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const readymadeValidation = require('./readymade-company.validation');
const {
  resolveFormationTypeFromServiceKey,
} = require('../order-form-requests/formation-type.constants');

/** Order line types that can confirm readymade inventory sale from an order (readymade + express shelf flows). */
const ORDER_CONFIRM_SOLD_SERVICE_KEYS = Object.freeze(
  new Set(['readymade_formation', 'express_formation'])
);

function isOrderConfirmSoldEligibleServiceKey(serviceKey) {
  return ORDER_CONFIRM_SOLD_SERVICE_KEYS.has(String(serviceKey || '').trim().toLowerCase());
}

function mapInventoryDbError(err) {
  const msg = err && err.message ? String(err.message) : '';
  if (err && err.code === '23505') {
    const e = new Error('company_number already exists for an active inventory row');
    e.statusCode = constants.HTTP_STATUS.CONFLICT;
    return e;
  }
  if (msg.includes('readymade_inventory_director_capacity_exceeded')) {
    const e = new Error('Director has no available directorship slots');
    e.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    return e;
  }
  if (msg.includes('readymade_inventory_invalid_director')) {
    const e = new Error('director_id does not reference a valid director');
    e.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    return e;
  }
  return null;
}

function toApi(row) {
  if (!row) return null;
  const activelyIncludedInCount =
    !row.isDeleted &&
    row.directorId != null &&
    statusConsumesDirectorSlot(row.companyStatus);
  return {
    id: row.id,
    company_status: row.companyStatus,
    company_name: row.companyName,
    incorporation_date: row.incorporationDate,
    company_number: row.companyNumber,
    company_type: row.companyType,
    notes: row.notes,
    director_id: row.directorId,
    director: row.director,
    shareholder: row.shareholder,
    rbo: row.rbo,
    date_sold: row.dateSold,
    is_deleted: row.isDeleted === true,
    actively_included_in_count: activelyIncludedInCount,
    reserved_at: row.reservedAt ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

function consumesSlot(status, directorId, isDeleted) {
  return !isDeleted && directorId != null && statusConsumesDirectorSlot(status);
}

async function assertDirectorAssignmentAllowed(db, directorId, excludeCompanyId) {
  if (directorId == null) return;
  const row = await shelfDirectorRepo.lockRowForUpdate(db, directorId);
  if (!row) {
    const err = new Error('director_id does not reference a valid director');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!row.is_active) {
    const err = new Error('Director is inactive and cannot be assigned');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const max = Number(row.max_directorships);
  const used = await shelfDirectorRepo.countSlotsUsed(db, directorId, excludeCompanyId);
  if (used >= max) {
    const err = new Error('Director has no available directorship slots');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
}

async function logHistory(db, row) {
  await historyRepo.insert(db, row);
}

async function create(body, { performedByUserId } = {}) {
  const { errors, data } = readymadeValidation.validateCreate(body);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  let dateSold = data.dateSold;
  if (data.companyStatus === READYMADE_COMPANY_STATUS.SOLD && !dateSold) {
    dateSold = new Date().toISOString().slice(0, 10);
  }
  if (data.companyStatus !== READYMADE_COMPANY_STATUS.SOLD) {
    dateSold = null;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (consumesSlot(data.companyStatus, data.directorId, false)) {
      await assertDirectorAssignmentAllowed(client, data.directorId, null);
    }
    let row;
    try {
      row = await readymadeRepo.create(client, {
        ...data,
        dateSold,
        isDeleted: false,
      });
    } catch (e) {
      const mapped = mapInventoryDbError(e);
      if (mapped) throw mapped;
      throw e;
    }
    await logHistory(client, {
      companyInventoryId: row.id,
      action: 'INVENTORY_CREATED',
      directorIdBefore: null,
      directorIdAfter: row.directorId,
      companyStatusBefore: null,
      companyStatusAfter: row.companyStatus,
      performedByUserId,
      details: {
        company_name: row.companyName,
        company_number: row.companyNumber,
      },
    });
    await client.query('COMMIT');
    return toApi(row);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function update(id, body, { performedByUserId } = {}) {
  const { errors, patch } = readymadeValidation.validateUpdate(body);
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
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await readymadeRepo.lockInventoryRowForUpdate(client, id);
    if (!existing) {
      const err = new Error('Readymade company not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const prevDirector = existing.director_id != null ? String(existing.director_id) : null;
    const prevStatus = existing.company_status;

    const nextStatus = patch.companyStatus ?? existing.company_status;
    const nextDirectorId =
      patch.directorId !== undefined
        ? patch.directorId
        : existing.director_id != null
          ? String(existing.director_id)
          : null;

    if (nextStatus === READYMADE_COMPANY_STATUS.SOLD) {
      if (patch.dateSold === undefined && !existing.date_sold) {
        patch.dateSold = new Date().toISOString().slice(0, 10);
      }
    } else if (patch.dateSold === undefined) {
      patch.dateSold = null;
    }

    await shelfDirectorRepo.lockDirectorsForUpdateOrdered(client, prevDirector, nextDirectorId);

    if (consumesSlot(nextStatus, nextDirectorId, false)) {
      await assertDirectorAssignmentAllowed(client, nextDirectorId, id);
    }

    let row;
    try {
      row = await readymadeRepo.update(client, id, patch);
    } catch (e) {
      const mapped = mapInventoryDbError(e);
      if (mapped) throw mapped;
      throw e;
    }
    await logHistory(client, {
      companyInventoryId: id,
      action: 'INVENTORY_UPDATED',
      directorIdBefore: prevDirector,
      directorIdAfter: nextDirectorId,
      companyStatusBefore: prevStatus,
      companyStatusAfter: nextStatus,
      performedByUserId,
      details: { patch_keys: Object.keys(patch) },
    });
    await client.query('COMMIT');
    return toApi(row);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function softDelete(id, { performedByUserId } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await readymadeRepo.lockInventoryRowForUpdate(client, id);
    if (!existing) {
      const err = new Error('Readymade company not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (existing.director_id != null) {
      await shelfDirectorRepo.lockRowForUpdate(client, String(existing.director_id));
    }
    const ok = await readymadeRepo.softDeleteById(client, id);
    if (!ok) {
      const err = new Error('Readymade company not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    await logHistory(client, {
      companyInventoryId: id,
      action: 'SOFT_DELETED',
      directorIdBefore: existing.director_id != null ? String(existing.director_id) : null,
      directorIdAfter: null,
      companyStatusBefore: existing.company_status,
      companyStatusAfter: null,
      performedByUserId,
      details: { company_name: existing.company_name },
    });
    await client.query('COMMIT');
    return { id: String(id), is_deleted: true };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function getById(id) {
  const row = await readymadeRepo.findById(pool, id);
  if (!row) {
    const err = new Error('Readymade company not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return toApi(row);
}

function normalizeStatusFilter(status) {
  if (!status) return null;
  const st = normalizeReadymadeCompanyStatus(status);
  if (!st) {
    const err = new Error('Invalid company_status filter');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  return st;
}

function parseIncludeDeleted(req) {
  const v = req.query?.include_deleted ?? req.query?.includeDeleted;
  if (v === undefined) return false;
  const s = String(v).toLowerCase();
  return s === 'true' || s === '1';
}

async function list({ page, limit, status, directorId, includeDeleted }) {
  const st = normalizeStatusFilter(status);
  const result = await readymadeRepo.listPaginated(pool, {
    page,
    limit,
    status: st,
    directorId,
    includeDeleted,
  });
  return {
    ...result,
    items: result.items.map(toApi),
  };
}

async function search(q, { page, limit, status, directorId, includeDeleted }) {
  if (!q || !String(q).trim()) {
    const err = new Error('Search query (q) is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const st = normalizeStatusFilter(status);
  const result = await readymadeRepo.search(pool, q, {
    page,
    limit,
    status: st,
    directorId,
    includeDeleted,
  });
  return {
    ...result,
    items: result.items.map(toApi),
  };
}

function historyToApi(h) {
  if (!h) return null;
  return {
    id: h.id,
    company_inventory_id: h.companyInventoryId,
    action: h.action,
    director_id_before: h.directorIdBefore,
    director_id_after: h.directorIdAfter,
    company_status_before: h.companyStatusBefore,
    company_status_after: h.companyStatusAfter,
    performed_by_user_id: h.performedByUserId,
    perform_by_user_name: h.performByUserName ?? null,
    details: h.details,
    created_at: h.createdAt,
  };
}

/**
 * Cron: revert RESERVED → AVAILABLE when reserved_at is older than 24 hours.
 * Writes readymade_director_assignment_history rows (performed_by_user_id null).
 */
async function expireStaleReservedReadymadeInventory() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const expired = await readymadeRepo.expireReservedPastDue(client);
    for (const row of expired) {
      await logHistory(client, {
        companyInventoryId: row.id,
        action: 'RESERVED_EXPIRED',
        directorIdBefore: row.director_id,
        directorIdAfter: row.director_id,
        companyStatusBefore: READYMADE_COMPANY_STATUS.RESERVED,
        companyStatusAfter: READYMADE_COMPANY_STATUS.AVAILABLE,
        performedByUserId: null,
        details: { reason: 'reserved_24h_ttl' },
      });
    }
    await client.query('COMMIT');
    return { expiredCount: expired.length, ids: expired.map((r) => r.id) };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function getDirectorHistory(companyInventoryId, { page, limit }) {
  const exists = await readymadeRepo.existsIncludingDeleted(pool, companyInventoryId);
  if (!exists) {
    const err = new Error('Readymade company not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  const result = await historyRepo.listByCompanyId(pool, companyInventoryId, { page, limit });
  return {
    ...result,
    items: result.items.map(historyToApi),
  };
}

/**
 * CRM: after choosing an AVAILABLE readymade from inventory list, link the sale to an order line and
 * mark inventory SOLD. Increments the assigned shelf director's max_directorships by 1 when director_id is set.
 * Supported order service keys: readymade_formation, express_formation (same inventory + history behaviour).
 */
async function confirmSelectionSoldForOrder({
  companyId,
  orderId,
  orderServiceId,
  performedByUserId,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const svc = await orderServiceRepo.findById(client, orderServiceId);
    if (!svc) {
      const err = new Error('Order service not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (Number(svc.orderId) !== normalizeId(orderId)) {
      const err = new Error('Order service does not belong to this order');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const serviceKeyNorm = String(svc.serviceKey || '').trim().toLowerCase();
    if (!isOrderConfirmSoldEligibleServiceKey(serviceKeyNorm)) {
      const err = new Error(
        'This action only applies to readymade or express formation order services (service_key: readymade_formation or express_formation)'
      );
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const formationTypeFromService = resolveFormationTypeFromServiceKey(serviceKeyNorm);

    const existing = await readymadeRepo.lockInventoryRowForUpdate(client, companyId);
    if (!existing) {
      const err = new Error('Readymade company not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    const prevStatus = existing.company_status;
    if (prevStatus === READYMADE_COMPANY_STATUS.SOLD) {
      const err = new Error('Readymade company is already sold');
      err.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw err;
    }
    if (prevStatus !== READYMADE_COMPANY_STATUS.AVAILABLE) {
      const err = new Error(
        `Readymade company must be AVAILABLE to confirm from order (current: ${prevStatus || 'unknown'})`
      );
      err.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw err;
    }

    const prevDirector =
      existing.director_id != null && String(existing.director_id).trim() !== ''
        ? String(existing.director_id)
        : null;
    await shelfDirectorRepo.lockDirectorsForUpdateOrdered(client, prevDirector, prevDirector);

    const dateSold = new Date().toISOString().slice(0, 10);
    const row = await readymadeRepo.update(client, companyId, {
      companyStatus: READYMADE_COMPANY_STATUS.SOLD,
      dateSold,
    });
    if (!row) {
      const err = new Error('Failed to update readymade company');
      err.statusCode = constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
      throw err;
    }

    let directorMaxDirectorshipsBefore = null;
    let directorMaxDirectorshipsAfter = null;
    if (prevDirector) {
      const dirLocked = await shelfDirectorRepo.lockRowForUpdate(client, prevDirector);
      if (!dirLocked) {
        const err = new Error('Assigned shelf director record not found');
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      directorMaxDirectorshipsBefore = Number(dirLocked.max_directorships);
      const nextMax = directorMaxDirectorshipsBefore + 1;
      if (!Number.isFinite(nextMax) || nextMax < 1) {
        const err = new Error('Invalid shelf director max_directorships');
        err.statusCode = constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
        throw err;
      }
      await shelfDirectorRepo.update(client, prevDirector, { maxDirectorships: nextMax });
      directorMaxDirectorshipsAfter = nextMax;
    }

    const historyDetailsBase = {
      source: 'order_confirm_sold_inventory',
      order_id: orderId,
      order_service_id: orderServiceId,
      order_service_key: serviceKeyNorm,
      formation_type: formationTypeFromService,
      shelf_director_id: prevDirector,
      shelf_director_max_before: directorMaxDirectorshipsBefore,
      shelf_director_max_after: directorMaxDirectorshipsAfter,
      shelf_director_max_incremented: directorMaxDirectorshipsAfter != null,
    };

    await historyRepo.insert(client, {
      companyInventoryId: companyId,
      action: 'INVENTORY_UPDATED',
      directorIdBefore: prevDirector,
      directorIdAfter: prevDirector,
      companyStatusBefore: prevStatus,
      companyStatusAfter: READYMADE_COMPANY_STATUS.SOLD,
      performedByUserId,
      details: {
        ...historyDetailsBase,
        change_summary: 'company_status_to_sold',
      },
    });

    if (prevDirector && directorMaxDirectorshipsBefore != null && directorMaxDirectorshipsAfter != null) {
      await historyRepo.insert(client, {
        companyInventoryId: companyId,
        action: 'SHELF_DIRECTOR_MAX_INCREMENTED',
        directorIdBefore: prevDirector,
        directorIdAfter: prevDirector,
        companyStatusBefore: READYMADE_COMPANY_STATUS.SOLD,
        companyStatusAfter: READYMADE_COMPANY_STATUS.SOLD,
        performedByUserId,
        details: {
          ...historyDetailsBase,
          change_summary: 'max_directorships_plus_one',
          max_directorships_before: directorMaxDirectorshipsBefore,
          max_directorships_after: directorMaxDirectorshipsAfter,
        },
      });
    }

    await client.query('COMMIT');
    return {
      readymade: toApi(row),
      order_id: orderId,
      order_service_id: orderServiceId,
      order_service_key: serviceKeyNorm,
      formation_type: formationTypeFromService,
      director_max_directorships: directorMaxDirectorshipsAfter,
      director_max_directorships_before: directorMaxDirectorshipsBefore,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  create,
  update,
  softDelete,
  getById,
  list,
  search,
  getDirectorHistory,
  parseIncludeDeleted,
  expireStaleReservedReadymadeInventory,
  confirmSelectionSoldForOrder,
  isOrderConfirmSoldEligibleServiceKey,
};
