const { pool } = require('../../config/database');
const { normalizeId, requireId } = require('../../shared/utils/id.util');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const paClientNotesRepo = require('../../database/repositories/pa-client-notes.repository');

function displayNameFromUser(row) {
  const first = row.user_first_name || '';
  const last = row.user_last_name || '';
  return [first, last].filter(Boolean).join(' ').trim() || 'Staff';
}

function displayNameForManagedClientNote(row, paClientLabel, managedClientLabel) {
  if (row.is_system_generated === true) return managedClientLabel || paClientLabel || 'System';
  if (row.created_by_user_id != null) return displayNameFromUser(row);
  const contact = row.pa_contact_name && String(row.pa_contact_name).trim();
  const firm = row.pa_firm_name && String(row.pa_firm_name).trim();
  if (contact) return contact;
  if (firm) return firm;
  return paClientLabel || 'PA Client';
}

function normalizeOptionalEntityId(value) {
  if (value == null || value === '') return null;
  const s = normalizeId(value);
  return s || null;
}

function normalizeOptionalString(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function mapManagedClientNoteRowToResponse(r, paClientLabel, managedClientLabel) {
  return {
    id: normalizeId(r.id),
    note: r.note,
    created_at: r.created_at,
    display_name: displayNameForManagedClientNote(r, paClientLabel, managedClientLabel),
    is_system_generated: r.is_system_generated === true,
    managed_client_id: normalizeOptionalEntityId(r.managed_client_id),
    order_id: normalizeOptionalEntityId(r.order_id),
    service_id: normalizeOptionalEntityId(r.service_id),
    order_code: normalizeOptionalString(r.order_code),
    service_name: normalizeOptionalString(r.service_name),
    managed_client_name: normalizeOptionalString(r.managed_client_name),
    managed_company_name: normalizeOptionalString(r.managed_company_name),
  };
}

function resolvePaClientLabel(paClient) {
  if (!paClient) return null;
  const contact = paClient.contactName && String(paClient.contactName).trim();
  const firm = paClient.firmName && String(paClient.firmName).trim();
  return contact || firm || null;
}

function resolveManagedClientLabel(managedClient) {
  if (!managedClient) return null;
  const company = managedClient.companyName && String(managedClient.companyName).trim();
  const display = managedClient.displayName && String(managedClient.displayName).trim();
  return company || display || null;
}

async function getNotesForManagedClient(paClientId, managedClientId, pagination = null) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const mid = requireId(managedClientId, 'managed_client_id');
    const paClient = await paClientRepo.findById(client, pid);
    if (!paClient) {
      const err = new Error('PA client not found');
      err.statusCode = 404;
      throw err;
    }
    const managedClient = await paManagedClientRepo.findByIdForPaClient(client, mid, pid);
    if (!managedClient) {
      const err = new Error('Managed client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClientLabel = resolvePaClientLabel(paClient);
    const managedClientLabel = resolveManagedClientLabel(managedClient);
    const result = await paClientNotesRepo.listByManagedClientWithUser(client, pid, mid, pagination);
    const rows = Array.isArray(result) ? result : result.rows;
    const total = Array.isArray(result) ? null : result.total;
    const page = Array.isArray(result) ? null : result.page;
    const limit = Array.isArray(result) ? null : result.limit;
    const notes = rows.map((r) =>
      mapManagedClientNoteRowToResponse(r, paClientLabel, managedClientLabel)
    );

    if (total != null && page != null && limit != null) {
      return {
        notes,
        meta: {
          total,
          page,
          limit,
          total_pages: Math.ceil(total / limit),
        },
      };
    }
    return notes;
  } finally {
    client.release();
  }
}

async function searchNotesForManagedClient(
  paClientId,
  managedClientId,
  searchTerm,
  pagination = {}
) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const mid = requireId(managedClientId, 'managed_client_id');
    const paClient = await paClientRepo.findById(client, pid);
    if (!paClient) {
      const err = new Error('PA client not found');
      err.statusCode = 404;
      throw err;
    }
    const managedClient = await paManagedClientRepo.findByIdForPaClient(client, mid, pid);
    if (!managedClient) {
      const err = new Error('Managed client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClientLabel = resolvePaClientLabel(paClient);
    const managedClientLabel = resolveManagedClientLabel(managedClient);
    const { rows, total, page, limit } = await paClientNotesRepo.searchByManagedClientId(
      client,
      pid,
      mid,
      searchTerm,
      pagination
    );
    const notes = rows.map((r) =>
      mapManagedClientNoteRowToResponse(r, paClientLabel, managedClientLabel)
    );
    return {
      notes,
      meta: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit),
      },
    };
  } finally {
    client.release();
  }
}

async function createManagedClientNote(paClientId, managedClientId, note, createdByPaClientId) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const mid = requireId(managedClientId, 'managed_client_id');
    const paClient = await paClientRepo.findById(client, pid);
    if (!paClient) return { success: false, error: 'PA client not found', statusCode: 404 };

    const managedClient = await paManagedClientRepo.findByIdForPaClient(client, mid, pid);
    if (!managedClient) {
      return { success: false, error: 'Managed client not found', statusCode: 404 };
    }

    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!trimmed) return { success: false, error: 'Note cannot be empty', statusCode: 400 };

    const created = await paClientNotesRepo.create(client, {
      paClientId: pid,
      managedClientId: mid,
      note: trimmed,
      createdByPaClientId: createdByPaClientId ?? pid,
      isSystemGenerated: false,
    });
    return { success: true, note: created };
  } finally {
    client.release();
  }
}

module.exports = {
  getNotesForManagedClient,
  searchNotesForManagedClient,
  createManagedClientNote,
  mapManagedClientNoteRowToResponse,
};
