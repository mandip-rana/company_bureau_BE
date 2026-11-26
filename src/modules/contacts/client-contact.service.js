const { requireId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const clientRepo = require('../../database/repositories/client.repository');
const clientContactRepo = require('../../database/repositories/client-contact.repository');
const { resolvePaPortalCrmClientId } = require('../documents/client-document.service');

function toApiContact(row, industry = null) {
  if (!row) return null;
  return {
    id: row.id,
    first_name: row.firstName,
    last_name: row.lastName,
    full_name: row.fullName,
    email: row.email,
    phone: row.phone,
    phone_country_code: row.phoneCountryCode,
    job_title: row.jobTitle,
    industry: industry ?? null,
    notes: row.notes,
    is_primary: row.isPrimary,
    created_by_label: row.createdByLabel,
    created_source: row.createdSource,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function assertClientExists(clientId) {
  const { pool } = require('../../config/database');
  const db = await pool.connect();
  try {
    const c = await clientRepo.findById(db, clientId);
    if (!c) {
      const err = new Error('Client not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    return c;
  } finally {
    db.release();
  }
}

function parseContactBody(body = {}) {
  const firstName = String(
    body.first_name ?? body.firstName ?? body.name?.first ?? body.name ?? ''
  ).trim();
  const lastNameRaw = body.last_name ?? body.lastName ?? body.name?.last ?? '';
  const lastName = lastNameRaw != null ? String(lastNameRaw).trim() : '';
  const emailRaw = body.email ?? body.contact_email ?? body.contactEmail;
  const phoneRaw = body.phone ?? body.contact_phone ?? body.contactPhone;
  const phoneCountryCode =
    body.phone_country_code ?? body.phoneCountryCode ?? body.phone_country ?? '+353';
  const jobTitle = body.job_title ?? body.jobTitle ?? body.position ?? body.role ?? null;
  const notes = body.notes ?? body.note ?? null;
  const isPrimary =
    body.is_primary === true ||
    body.isPrimary === true ||
    String(body.is_primary || body.isPrimary || '').toLowerCase() === 'true';

  return {
    firstName,
    lastName: lastName || null,
    email: emailRaw != null ? String(emailRaw).trim() || null : null,
    phone: phoneRaw != null ? String(phoneRaw).trim() || null : null,
    phoneCountryCode: String(phoneCountryCode || '+353').trim() || '+353',
    jobTitle: jobTitle != null ? String(jobTitle).trim() || null : null,
    notes: notes != null ? String(notes).trim() || null : null,
    isPrimary,
  };
}

function validateContactFields(fields) {
  if (!fields.firstName) {
    const err = new Error('first_name is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
}

async function createClientContact(clientId, { body, userId, paClientId } = {}) {
  const clientRow = await assertClientExists(clientId);
  const fields = parseContactBody(body);
  validateContactFields(fields);

  const cid = requireId(clientId, 'client_id');
  if (fields.isPrimary) {
    await clientContactRepo.clearPrimaryForClient(cid);
  }

  const row = await clientContactRepo.create({
    clientId: cid,
    firstName: fields.firstName,
    lastName: fields.lastName,
    email: fields.email,
    phone: fields.phone,
    phoneCountryCode: fields.phoneCountryCode,
    jobTitle: fields.jobTitle,
    notes: fields.notes,
    isPrimary: fields.isPrimary,
    createdByUserId: userId ?? null,
    createdByPaClientId: paClientId ?? null,
  });

  return toApiContact(row, clientRow.industry ?? null);
}

async function listClientContacts(clientId, pagination = {}) {
  const clientRow = await assertClientExists(clientId);
  const industry = clientRow.industry ?? null;
  const result = await clientContactRepo.listByClientId(requireId(clientId, 'client_id'), pagination);
  return {
    contacts: result.rows.map((row) => toApiContact(row, industry)),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
  };
}

async function searchClientContacts(clientId, searchTerm, pagination = {}) {
  const clientRow = await assertClientExists(clientId);
  const industry = clientRow.industry ?? null;
  const result = await clientContactRepo.searchByClientId(
    requireId(clientId, 'client_id'),
    searchTerm,
    pagination
  );
  return {
    contacts: result.rows.map((row) => toApiContact(row, industry)),
    meta: {
      total: result.total,
      page: result.page,
      limit: result.limit,
      total_pages: result.totalPages,
    },
  };
}

async function getClientContactById(clientId, contactId) {
  const clientRow = await assertClientExists(clientId);
  const row = await clientContactRepo.findByIdForClient(clientId, contactId);
  if (!row) {
    const err = new Error('Contact not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return toApiContact(row, clientRow.industry ?? null);
}

async function updateClientContact(clientId, contactId, { body, userId, paClientId } = {}) {
  const clientRow = await assertClientExists(clientId);
  const cid = requireId(clientId, 'client_id');
  const existing = await clientContactRepo.findByIdForClient(cid, contactId);
  if (!existing) {
    const err = new Error('Contact not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const fields = parseContactBody({ ...existing, ...body, first_name: body?.first_name ?? body?.firstName ?? existing.firstName, last_name: body?.last_name ?? body?.lastName ?? existing.lastName });
  if (body?.first_name !== undefined || body?.firstName !== undefined || body?.name !== undefined) {
    validateContactFields(fields);
  }

  if (
    (body?.is_primary !== undefined || body?.isPrimary !== undefined) &&
    fields.isPrimary
  ) {
    await clientContactRepo.clearPrimaryForClient(cid, contactId);
  }

  const row = await clientContactRepo.updateForClient(cid, contactId, {
    firstName: body?.first_name !== undefined || body?.firstName !== undefined || body?.name !== undefined ? fields.firstName : undefined,
    lastName: body?.last_name !== undefined || body?.lastName !== undefined ? fields.lastName : undefined,
    email: body?.email !== undefined ? fields.email : undefined,
    phone: body?.phone !== undefined ? fields.phone : undefined,
    phoneCountryCode:
      body?.phone_country_code !== undefined || body?.phoneCountryCode !== undefined
        ? fields.phoneCountryCode
        : undefined,
    jobTitle:
      body?.job_title !== undefined || body?.jobTitle !== undefined ? fields.jobTitle : undefined,
    notes: body?.notes !== undefined || body?.note !== undefined ? fields.notes : undefined,
    isPrimary:
      body?.is_primary !== undefined || body?.isPrimary !== undefined ? fields.isPrimary : undefined,
    updatedByUserId: userId !== undefined ? userId : undefined,
    updatedByPaClientId: paClientId !== undefined ? paClientId : undefined,
  });

  return toApiContact(row, clientRow.industry ?? null);
}

async function deleteClientContact(clientId, contactId) {
  await assertClientExists(clientId);
  const deleted = await clientContactRepo.deleteForClient(clientId, contactId);
  if (!deleted) {
    const err = new Error('Contact not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  return { deleted: true };
}

async function listClientContactsForPaPortal(paClientId, pagination = {}, options = {}) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return listClientContacts(crmClientId, pagination);
}

async function createClientContactForPaPortal(paClientId, { body, clientId } = {}) {
  const requestedClientId =
    clientId ?? body?.client_id ?? body?.clientId ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  const pid = requireId(paClientId, 'pa_client_id');
  return createClientContact(crmClientId, { body, userId: null, paClientId: pid });
}

async function searchClientContactsForPaPortal(
  paClientId,
  searchTerm,
  pagination = {},
  options = {}
) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return searchClientContacts(crmClientId, searchTerm, pagination);
}

async function getClientContactForPaPortal(paClientId, contactId, options = {}) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return getClientContactById(crmClientId, contactId);
}

async function updateClientContactForPaPortal(paClientId, contactId, { body, clientId } = {}) {
  const requestedClientId =
    clientId ?? body?.client_id ?? body?.clientId ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  const pid = requireId(paClientId, 'pa_client_id');
  return updateClientContact(crmClientId, contactId, { body, userId: null, paClientId: pid });
}

async function deleteClientContactForPaPortal(paClientId, contactId, options = {}) {
  const requestedClientId = options.clientId ?? options.client_id ?? null;
  const crmClientId = await resolvePaPortalCrmClientId(paClientId, requestedClientId);
  return deleteClientContact(crmClientId, contactId);
}

module.exports = {
  createClientContact,
  createClientContactForPaPortal,
  listClientContacts,
  listClientContactsForPaPortal,
  searchClientContacts,
  searchClientContactsForPaPortal,
  getClientContactById,
  getClientContactForPaPortal,
  updateClientContact,
  updateClientContactForPaPortal,
  deleteClientContact,
  deleteClientContactForPaPortal,
};
