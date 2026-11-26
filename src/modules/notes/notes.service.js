const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Notes module: lead_notes, client_notes, order_notes.
 * GET /notes/:order_id/orders (+ /search) reads client_notes rows linked via order_id.
 */

const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const leadNotesRepo = require('../../database/repositories/lead-notes.repository');
const clientNotesRepo = require('../../database/repositories/client-notes.repository');
const orderNotesRepo = require('../../database/repositories/order-notes.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const leadActivityService = require('../leads/services/lead-activity.service');
const clientActivityService = require('../clients/services/client-activity.service');

function displayNameLead(row, leadName) {
  if (row.is_system_generated) return leadName || 'System';
  const first = row.user_first_name || '';
  const last = row.user_last_name || '';
  return [first, last].filter(Boolean).join(' ').trim() || 'Staff';
}

function displayNameFromUser(row) {
  const first = row.user_first_name || '';
  const last = row.user_last_name || '';
  return [first, last].filter(Boolean).join(' ').trim() || 'Staff';
}

/** System-generated client notes: show client-facing label (contact / company), else staff name. */
function displayNameClient(row, clientLabel) {
  if (row.is_system_generated) return clientLabel || 'System';
  return displayNameFromUser(row);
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

function mapClientNoteRowToResponse(r, clientLabel) {
  const row = {
    ...r,
    created_at: r.created_at != null ? r.created_at : r.createdAt,
    is_system_generated:
      r.is_system_generated === true || r.isSystemGenerated === true,
    order_id: r.order_id != null ? r.order_id : r.orderId,
    service_id: r.service_id != null ? r.service_id : r.serviceId,
    order_code: r.order_code != null ? r.order_code : r.orderCode,
    service_name: r.service_name != null ? r.service_name : r.serviceName,
  };
  return {
    id: row.id,
    note: row.note,
    created_at: row.created_at,
    display_name: displayNameClient(row, clientLabel),
    is_system_generated: row.is_system_generated === true,
    order_id: normalizeOptionalEntityId(row.order_id),
    service_id: normalizeOptionalEntityId(row.service_id),
    order_code: normalizeOptionalString(row.order_code),
    service_name: normalizeOptionalString(row.service_name),
  };
}

// ---- Lead notes (lead_notes table) ----

async function getNotesForLead(leadId, pagination = null) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const result = await leadNotesRepo.listByLeadIdWithUser(client, leadId, pagination);
    const rows = Array.isArray(result) ? result : result.rows;
    const total = Array.isArray(result) ? null : result.total;
    const page = Array.isArray(result) ? null : result.page;
    const limit = Array.isArray(result) ? null : result.limit;

    let leadName = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote) {
      const leadWithEnquiry = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
      if (leadWithEnquiry && (leadWithEnquiry.firstName || leadWithEnquiry.lastName)) {
        leadName = [leadWithEnquiry.firstName, leadWithEnquiry.lastName].filter(Boolean).join(' ').trim();
      }
    }
    const notes = rows.map((r) => ({
      id: r.id,
      note: r.note,
      created_at: r.created_at,
      display_name: displayNameLead(r, leadName),
      is_system_generated: r.is_system_generated === true,
    }));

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

async function searchNotesForLead(leadId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const { rows, total, page, limit } = await leadNotesRepo.searchByLeadId(
      client,
      leadId,
      searchTerm,
      pagination
    );
    let leadName = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote) {
      const leadWithEnquiry = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
      if (leadWithEnquiry && (leadWithEnquiry.firstName || leadWithEnquiry.lastName)) {
        leadName = [leadWithEnquiry.firstName, leadWithEnquiry.lastName].filter(Boolean).join(' ').trim();
      }
    }
    const notes = rows.map((r) => ({
      id: r.id,
      note: r.note,
      created_at: r.created_at,
      display_name: displayNameLead(r, leadName),
      is_system_generated: r.is_system_generated === true,
    }));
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

async function createLeadNote(leadId, note, createdByUserId) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) return { success: false, error: 'Lead not found', statusCode: 404 };
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!trimmed) return { success: false, error: 'Note cannot be empty', statusCode: 400 };
    const created = await leadNotesRepo.create(client, {
      leadId,
      note: trimmed,
      createdByUserId: createdByUserId ?? null,
      isSystemGenerated: false,
    });
    await leadActivityService.logLeadActivity(
      leadId,
      { activityType: 'note', title: 'Note added', description: trimmed.slice(0, 500), performedBy: createdByUserId ?? null, activityTag: 'INTERNAL' },
      client
    );
    return { success: true, note: created };
  } finally {
    client.release();
  }
}

// ---- Client notes (client_notes table) ----

async function getNotesForClient(clientId, pagination = null) {
  const client = await pool.connect();
  try {
    const entity = await clientRepo.findById(client, clientId);
    if (!entity) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const result = await clientNotesRepo.listByClientIdWithUser(client, clientId, pagination);
    const rows = Array.isArray(result) ? result : result.rows;
    const total = Array.isArray(result) ? null : result.total;
    const page = Array.isArray(result) ? null : result.page;
    const limit = Array.isArray(result) ? null : result.limit;

    let clientLabel = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote) {
      const name = [entity.primaryContactName, entity.contactName, entity.companyName].find(
        (x) => x && String(x).trim()
      );
      clientLabel = name ? String(name).trim() : null;
    }

    const notes = rows.map((r) => mapClientNoteRowToResponse(r, clientLabel));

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

async function searchNotesForClient(clientId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const entity = await clientRepo.findById(client, clientId);
    if (!entity) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const { rows, total, page, limit } = await clientNotesRepo.searchByClientId(
      client,
      clientId,
      searchTerm,
      pagination
    );
    let clientLabel = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote) {
      const name = [entity.primaryContactName, entity.contactName, entity.companyName].find(
        (x) => x && String(x).trim()
      );
      clientLabel = name ? String(name).trim() : null;
    }
    const notes = rows.map((r) => mapClientNoteRowToResponse(r, clientLabel));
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

async function createClientNote(clientId, note, createdByUserId, options = {}) {
  const client = await pool.connect();
  try {
    const entity = await clientRepo.findById(client, clientId);
    if (!entity) return { success: false, error: 'Client not found', statusCode: 404 };
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!trimmed) return { success: false, error: 'Note cannot be empty', statusCode: 400 };
    const orderId = options.orderId != null ? options.orderId : null;
    const serviceId = options.serviceId != null ? options.serviceId : null;
    const created = await clientNotesRepo.create(client, {
      clientId,
      note: trimmed,
      createdByUserId: createdByUserId ?? null,
      isSystemGenerated: false,
      orderId,
      serviceId,
    });
    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'note',
        title: 'Note added',
        description: trimmed.slice(0, 500),
        performedBy: createdByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        itemKind: 'system',
        referenceCode: entity.clientCode || 'System',
      },
      client
    );
    return { success: true, note: created };
  } finally {
    client.release();
  }
}

async function createClientNoteForOrderService(clientId, orderId, serviceId, note, createdByUserId) {
  const client = await pool.connect();
  try {
    const entity = await clientRepo.findById(client, clientId);
    if (!entity) return { success: false, error: 'Client not found', statusCode: 404 };
    const order = await orderRepo.findById(client, orderId);
    if (!order) return { success: false, error: 'Order not found', statusCode: 404 };
    const orderClientMatches = sameId(order.clientId, clientId);
    let leadClientMatches = false;
    if (!orderClientMatches && order.leadId) {
      const lead = await leadRepo.findById(client, order.leadId);
      leadClientMatches = sameId(lead?.clientId, clientId);
    }
    if (!orderClientMatches && !leadClientMatches) {
      return { success: false, error: 'Order does not belong to this client', statusCode: 400 };
    }
    const orderService = await orderServiceRepo.findById(client, serviceId);
    if (!orderService) return { success: false, error: 'Order service not found', statusCode: 404 };
    if (!sameId(orderService.orderId, orderId)) {
      return { success: false, error: 'Service does not belong to this order', statusCode: 400 };
    }
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!trimmed) return { success: false, error: 'Note cannot be empty', statusCode: 400 };
    const created = await clientNotesRepo.create(client, {
      clientId,
      note: trimmed,
      createdByUserId: createdByUserId ?? null,
      isSystemGenerated: false,
      orderId,
      serviceId,
    });
    await clientActivityService.logClientActivity(
      clientId,
      {
        activityType: 'note',
        title: 'Note added',
        description: trimmed.slice(0, 500),
        performedBy: createdByUserId ?? null,
        activityTag: 'INTERNAL',
        activityStatus: 'COMPLETED',
        itemKind: 'system',
        referenceCode: entity.clientCode || 'System',
        metadata: { orderId, serviceId },
      },
      client
    );
    return { success: true, note: created };
  } finally {
    client.release();
  }
}

// ---- Order-scoped client_notes (GET) + order_notes (POST create) ----

async function getNotesForOrder(orderId, pagination = null) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const entity =
      order.clientId != null ? await clientRepo.findById(client, normalizeId(order.clientId)) : null;

    const result = await clientNotesRepo.listByOrderIdWithUser(client, orderId, pagination);
    const rows = Array.isArray(result) ? result : result.rows;
    const total = Array.isArray(result) ? null : result.total;
    const page = Array.isArray(result) ? null : result.page;
    const limit = Array.isArray(result) ? null : result.limit;

    let clientLabel = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote && entity) {
      const name = [entity.primaryContactName, entity.contactName, entity.companyName].find(
        (x) => x && String(x).trim()
      );
      clientLabel = name ? String(name).trim() : null;
    }

    const notes = rows.map((r) => mapClientNoteRowToResponse(r, clientLabel));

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

async function searchNotesForOrder(orderId, searchTerm, pagination = {}) {
  const client = await pool.connect();
  try {
    const order = await orderRepo.findById(client, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const entity =
      order.clientId != null ? await clientRepo.findById(client, normalizeId(order.clientId)) : null;

    const { rows, total, page, limit } = await clientNotesRepo.searchByOrderId(
      client,
      orderId,
      searchTerm,
      pagination
    );

    let clientLabel = null;
    const hasSystemNote = rows.some((r) => r.is_system_generated === true);
    if (hasSystemNote && entity) {
      const name = [entity.primaryContactName, entity.contactName, entity.companyName].find(
        (x) => x && String(x).trim()
      );
      clientLabel = name ? String(name).trim() : null;
    }

    const notes = rows.map((r) => mapClientNoteRowToResponse(r, clientLabel));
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

async function createOrderNote(orderId, note, createdByUserId) {
  const client = await pool.connect();
  try {
    const exists = await client.query(
      'SELECT 1 FROM orders WHERE id = $1 LIMIT 1',
      [orderId]
    );
    if (!exists.rows.length) {
      return { success: false, error: 'Order not found', statusCode: 404 };
    }
    const trimmed = typeof note === 'string' ? note.trim() : '';
    if (!trimmed) return { success: false, error: 'Note cannot be empty', statusCode: 400 };
    const created = await orderNotesRepo.create(client, {
      orderId,
      note: trimmed,
      createdByUserId: createdByUserId ?? null,
      isSystemGenerated: false,
    });
    const row = await orderNotesRepo.findByIdWithUser(client, created.id);
    const createdPayload = row
      ? {
          id: row.id,
          note: row.note,
          created_at: row.created_at,
          display_name: displayNameFromUser(row),
          is_system_generated: row.is_system_generated === true,
        }
      : {
          id: created.id,
          note: created.note,
          created_at: created.createdAt,
          display_name: 'Staff',
          is_system_generated: false,
        };
    return { success: true, note: created, createdPayload };
  } finally {
    client.release();
  }
}

module.exports = {
  getNotesForLead,
  searchNotesForLead,
  createLeadNote,
  getNotesForClient,
  searchNotesForClient,
  createClientNote,
  createClientNoteForOrderService,
  mapClientNoteRowToResponse,
  getNotesForOrder,
  searchNotesForOrder,
  createOrderNote,
};
