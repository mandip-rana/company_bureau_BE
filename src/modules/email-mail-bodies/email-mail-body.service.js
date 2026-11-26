const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const emailMailBodyRepo = require('../../database/repositories/email-mail-body.repository');

function buildPatchForUpdate(payload) {
  const patch = {};
  if (payload.name !== undefined) patch.name = String(payload.name);
  if (payload.subject !== undefined) patch.subject = String(payload.subject);
  if (payload.body !== undefined) patch.body = String(payload.body);
  // Allow `html` alias for convenience (FE might use html/body naming).
  if (payload.html !== undefined && patch.body === undefined) patch.body = String(payload.html);
  // Optional: omit or explicit null → NULL in DB; empty string → NULL.
  const rawServiceKey =
    payload.service_key !== undefined ? payload.service_key : payload.serviceKey;
  if (rawServiceKey !== undefined) {
    if (rawServiceKey === null) patch.service_key = null;
    else {
      const t = String(rawServiceKey).trim();
      patch.service_key = t ? t : null;
    }
  }
  return patch;
}

function validateNonEmptyStringPatch(patch) {
  for (const [field, val] of Object.entries(patch)) {
    if (field === 'service_key' && (val === null || val === undefined)) {
      continue;
    }
    if (val === null || val === undefined) {
      const err = new Error(`${field} cannot be null`);
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const s = String(val);
    if (!s.trim()) {
      const err = new Error(`${field} cannot be empty`);
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
  }
}

async function listMailBodies({ page, limit, search, serviceKey }) {
  return emailMailBodyRepo.list(pool, { page, limit, search, serviceKey });
}

async function getMailBodyById({ id }) {
  return emailMailBodyRepo.findById(pool, { id });
}

async function updateMailBodyById({ userId, id, payload }) {
  if (!userId) {
    const err = new Error('Unauthorized');
    err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
    throw err;
  }
  if (!payload || typeof payload !== 'object') {
    const err = new Error('Payload is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const patch = buildPatchForUpdate(payload);
  if (Object.keys(patch).length === 0) {
    const err = new Error('No fields provided to update');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  validateNonEmptyStringPatch(patch);

  const updated = await emailMailBodyRepo.updateById(pool, {
    id,
    updatedByUserId: userId,
    patch,
  });

  return updated;
}

async function createStandardMailBody({ userId, payload }) {
  if (!userId) {
    const err = new Error('Unauthorized');
    err.statusCode = constants.HTTP_STATUS.UNAUTHORIZED;
    throw err;
  }

  if (!payload || typeof payload !== 'object') {
    const err = new Error('Payload is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const patch = buildPatchForUpdate(payload);
  // For create, require subject + body. Name is optional (defaults to Standard Mail Body).
  const resolvedName = patch.name && String(patch.name).trim() ? String(patch.name).trim() : 'Standard Mail Body';

  validateNonEmptyStringPatch({
    name: resolvedName,
    subject: patch.subject,
    body: patch.body,
  });

  patch.name = resolvedName;

  return emailMailBodyRepo.upsertStandard(pool, {
    createdByUserId: userId,
    updatedByUserId: userId,
    payload: patch,
  });
}

module.exports = {
  listMailBodies,
  getMailBodyById,
  updateMailBodyById,
  createStandardMailBody,
};

