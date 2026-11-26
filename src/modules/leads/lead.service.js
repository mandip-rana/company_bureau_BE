const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const leadRepo = require('../../database/repositories/lead.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const enquiryServiceMappingRepo = require('../../database/repositories/enquiry-service-mapping.repository');
const leadStatusEventRepo = require('../../database/repositories/lead-status-event.repository');
const departmentRepo = require('../../database/repositories/department.repository');
const clientRepo = require('../../database/repositories/client.repository');
const activityRepo = require('../../database/repositories/activity.repository');
const dropdownRepo = require('../../database/repositories/dropdown.repository');
const brochureFileRepo = require('../../database/repositories/brochure-file.repository');
const orderFormRepo = require('../../database/repositories/order-form.repository');
const sentBrochureRepo = require('../../database/repositories/sent-brochure.repository');
const sentOrderFormRepo = require('../../database/repositories/sent-order-form.repository');
const orderFormRequestRepo = require('../../database/repositories/order-form-request.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const sentRelianceLetterRepo = require('../../database/repositories/sent-reliance-letter.repository');
const outlookMailboxService = require('../email/outlook-mailbox.service');
const {
  sendOutlookMailAndPersistLeadThreadBestEffort,
} = require('../threads/services/persist-outlook-client-email.service');
const { generateLeadCode } = require('./lead-code.generator');
const { generateClientCode } = require('./client-code.generator');
const leadActivityService = require('./services/lead-activity.service');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const crypto = require('crypto');
const constants = require('../../shared/constants');
const logger = require('../../infrastructure/logger/logger');
const {
  normalizeEmailForClientDedupe,
  deriveClientAmlIdentityFromLeadAndMeta,
} = require('../clients/client-aml-identity.helper');
const {
  appendTokenToLink,
  buildBodyWithSelectedOrderFormLinks,
} = require('../order-form-requests/order-form-request.service');
const {
  buildLeadOrderFormEmailPreview,
} = require('./lead-order-form-email.builder');
const {
  buildLeadBrochureEmailPreview,
} = require('./lead-brochure-email.builder');
const paRelianceOnboarding = require('../pa-clients/pa-reliance-onboarding.service');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');

const DEFAULT_DEPARTMENT_NAME = 'Sales(Default)';

/** Enquiry statuses that imply the order form has been sent to the client. */
const ENQUIRY_STATUSES_ORDER_FORM_SENT_OR_LATER = new Set([
  'Order Form Sent',
  'Order Form Received',
  'Onboarding Sent',
  'Payment Received',
]);

/** Enquiry statuses that imply a completed / received order form (or equivalent progress). */
const ENQUIRY_STATUSES_ORDER_FORM_RECEIVED_OR_LATER = new Set([
  'Order Form Received',
  'Onboarding Sent',
  'Onboarding Received',
  'Payment Received',
]);

function parseSourceOptionId(value) {
  return parseOptionalId(value);
}

function formatAssociatedLeadStatusKeyAndLabel(r) {
  if (r.converted_to_client === true) {
    return { status: 'Converted', statusKey: 'CONVERTED' };
  }
  const raw = String(r.enquiry_status || r.lead_stage || 'New').trim() || 'New';
  const statusKey = raw
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_]/g, '');
  return { status: raw, statusKey: statusKey || 'NEW' };
}

function formatAssociatedLeadAssigneeName(r) {
  if (r.assigned_to_user_id == null) return 'Unassigned';
  const name = [r.assigned_to_first_name, r.assigned_to_last_name].filter(Boolean).join(' ').trim();
  return name || 'Unassigned';
}

/**
 * Leads linked to a CRM client (leads.client_id or same enquiry as client.enquiry_id).
 */
async function listAssociatedLeadsForClient(clientIdInput) {
  const clientId = normalizeId(clientIdInput);
  if (!clientId || !isValidId(clientId)) {
    const err = new Error('Invalid client_id');
    err.statusCode = 400;
    throw err;
  }
  const dbClient = await pool.connect();
  try {
    const clientRow = await clientRepo.findById(dbClient, clientId);
    if (!clientRow) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const rows = await leadRepo.listAssociatedSummariesByClientId(dbClient, clientId);
    const enquiryIds = [...new Set(rows.map((row) => row.enquiry_id).filter((id) => id != null))];
    const selectionsByEnquiryId =
      enquiryIds.length > 0
        ? await enquiryServiceMappingRepo.listSelectionsForEnquiries(dbClient, enquiryIds)
        : {};
    const leads = rows.map((r) => {
      const { status, statusKey } = formatAssociatedLeadStatusKeyAndLabel(r);
      const leadName = [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || null;
      const enqId = r.enquiry_id != null ? normalizeId(r.enquiry_id) : null;
      const sel =
        enqId != null
          ? enquiryServiceMappingRepo.getSelectionsForEnquiry(selectionsByEnquiryId, enqId)
          : null;
      const subServices = sel?.subServices ?? [];
      return {
        id: String(r.id),
        leadCode: r.lead_code ?? null,
        leadName,
        status,
        statusKey,
        source: r.source,
        form: r.form_source ?? 'Contact Us Form',
        createdAt: r.created_at,
        assignedToName: formatAssociatedLeadAssigneeName(r),
        subServices,
      };
    });
    const withSourceLabels = await resolveLeadSourcesForList(leads);
    return {
      leads: withSourceLabels,
      meta: { total: withSourceLabels.length },
    };
  } finally {
    dbClient.release();
  }
}

async function resolveLeadSourceLabel(sourceValue) {
  const optionId = parseSourceOptionId(sourceValue);
  if (!optionId) return sourceValue;
  const opt = await dropdownRepo.findOptionByIdAndKey(pool, optionId, 'lead_source');
  return opt?.label ?? sourceValue;
}

async function resolveLeadSourcesForList(leads) {
  if (!Array.isArray(leads) || leads.length === 0) return leads;
  const ids = [...new Set(leads.map((l) => parseSourceOptionId(l?.source)).filter(Boolean))];
  if (ids.length === 0) return leads;

  const labelsById = new Map();
  await Promise.all(
    ids.map(async (id) => {
      const opt = await dropdownRepo.findOptionByIdAndKey(pool, id, 'lead_source');
      if (opt?.label) labelsById.set(id, opt.label);
    })
  );

  return leads.map((l) => {
    const sid = parseSourceOptionId(l?.source);
    if (!sid) return l;
    const label = labelsById.get(sid);
    return label ? { ...l, source: label } : l;
  });
}

async function getById(leadId) {
  let lead = await leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  if (!lead) return null;

  if (lead.enquiryStatus === 'Onboarding Sent' && lead.enquiryId != null) {
    const onboardingSubmission = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(
      pool,
      leadId
    );
    const latestOnboardingRequest = await orderFormRequestRepo.findLatestOnboardingByLeadId(
      pool,
      leadId
    );
    const onboardingReceived =
      Boolean(onboardingSubmission) || latestOnboardingRequest?.status === 'submitted';
    if (onboardingReceived) {
      await enquiryRepo.updateStatus(pool, lead.enquiryId, 'Onboarding Received');
      lead = { ...lead, enquiryStatus: 'Onboarding Received' };
    }
  }

  const source = await resolveLeadSourceLabel(lead.source);
  if (source === lead.source) return lead;
  return { ...lead, source };
}

async function list(filters = {}, pagination = {}) {
  const result = await leadRepo.list(pool, filters, pagination);
  const totalPages = Math.ceil(result.total / (pagination.limit || 20));
  const leads = await resolveLeadSourcesForList(result.rows);
  return {
    leads,
    meta: {
      total: result.total,
      page: pagination.page || 1,
      limit: pagination.limit || 20,
      total_pages: totalPages,
    },
  };
}

async function search(searchTerm, filters = {}, pagination = {}) {
  const result = await leadRepo.search(pool, searchTerm, filters, pagination);
  const totalPages = Math.ceil(result.total / (pagination.limit || 20));
  const leads = await resolveLeadSourcesForList(result.rows);
  return {
    leads,
    meta: {
      total: result.total,
      page: pagination.page || 1,
      limit: pagination.limit || 20,
      total_pages: totalPages,
    },
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + 'T00:00:00.000Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = parseInt(ddmmyy[1], 10);
    const month = parseInt(ddmmyy[2], 10) - 1;
    const year = parseInt(ddmmyy[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

/**
 * Resolve start and end dates from period + optional start_date/end_date.
 * period: this_month | this_year | custom_date
 * For custom_date, start_date and end_date are required (YYYY-MM-DD or DD/MM/YYYY).
 */
function resolveKpiDateRange(period, startDateParam, endDateParam) {
  const now = new Date();
  let startDate;
  let endDate;

  if (period === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (period === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (period === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate)
      return {
        error: 'start_date and end_date are required for custom_date (YYYY-MM-DD or DD/MM/YYYY)',
      };
    if (startDate > endDate) return { error: 'start_date must be before or equal to end_date' };
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return { error: 'period must be this_month, this_year, or custom_date' };
  }

  return { startDate, endDate };
}

async function getKpi(period, startDateParam, endDateParam) {
  const resolved = resolveKpiDateRange(period, startDateParam, endDateParam);
  if (resolved.error) {
    const err = new Error(resolved.error);
    err.statusCode = 400;
    throw err;
  }
  const { startDate, endDate } = resolved;

  const client = await pool.connect();
  try {
    const counts = await leadRepo.getKpiCounts(client, startDate, endDate);
    const totalLeads = counts.totalLeads || 0;
    const qualifiedLeads = counts.qualifiedLeads || 0;
    const unassignedLeads = counts.unassignedLeads || 0;
    const leadConversionRate =
      totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 100 * 100) / 100 : 0;
    const endDateOnly = startOfDay(endDate);
    const numberOfDays = Math.round((endDateOnly - startDate) / DAY_MS) + 1;

    return {
      totalLeads,
      qualifiedLeads,
      leadConversionRate,
      unassignedLeads,
      numberOfDays,
      startDate: startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
    };
  } finally {
    client.release();
  }
}

async function getActivities(leadId) {
  const client = await pool.connect();
  try {
    return await activityRepo.listByLeadId(client, leadId);
  } finally {
    client.release();
  }
}

/**
 * Get lead activities grouped by date for Activity Section UI (Today, Yesterday, Earlier).
 */
function groupActivitiesByDate(activities) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const groups = { Today: [], Yesterday: [], Earlier: [] };
  for (const a of activities) {
    const createdAt = a.createdAt ? new Date(a.createdAt) : null;
    if (!createdAt) {
      groups.Earlier.push(a);
      continue;
    }
    if (createdAt >= startOfToday) groups.Today.push(a);
    else if (createdAt >= startOfYesterday) groups.Yesterday.push(a);
    else groups.Earlier.push(a);
  }
  const dateGroups = [];
  if (groups.Today.length) dateGroups.push({ dateGroup: 'Today', activities: groups.Today });
  if (groups.Yesterday.length)
    dateGroups.push({ dateGroup: 'Yesterday', activities: groups.Yesterday });
  if (groups.Earlier.length) dateGroups.push({ dateGroup: 'Earlier', activities: groups.Earlier });
  return dateGroups;
}

async function getActivitiesForSection(leadId) {
  const activities = await getActivities(leadId);
  return groupActivitiesByDate(activities);
}

async function createManual(data) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const leadCode = await generateLeadCode(client);
    let defaultDepartmentId = null;
    const rawDeptId = data.department_id ?? data.departmentId;
    if (rawDeptId == null || rawDeptId === '') {
      const defaultDept = await departmentRepo.findByName(DEFAULT_DEPARTMENT_NAME);
      defaultDepartmentId = defaultDept ? defaultDept.id : null;
    } else {
      defaultDepartmentId = parseOptionalId(rawDeptId);
    }
    const formSourceVal =
      data.form_source && data.form_source.trim() ? data.form_source.trim() : 'Contact Us';
    const enquiry = await enquiryRepo.create(client, {
      leadCode,
      companyName: data.company_name ?? 'TBD',
      firstName: data.first_name,
      lastName: data.last_name,
      email: data.email,
      phone: data.phone ?? null,
      phoneCountryCode: data.phone_country_code ?? data.phoneCountryCode ?? '+353',
      source: data.source && data.source.trim() ? data.source.trim() : 'Website',
      formSource: formSourceVal,
      status: data.lead_status && data.lead_status.trim() ? data.lead_status.trim() : 'New Lead',
      sourceWebsite:
        data.source_website && data.source_website.trim()
          ? data.source_website.trim()
          : 'companyformation.ie',
      decisionTimeframe:
        data.decision_timeframe && data.decision_timeframe.trim()
          ? data.decision_timeframe.trim()
          : '1-3 month',
      description:
        data.description && data.description.trim()
          ? data.description.trim()
          : null,
      departmentId: defaultDepartmentId,
      assignedToUserId: data.assigned_to_user_id ?? null,
      assignedByUserId: data.assigned_by_user_id ?? null,
      createdVia: 'manual',
      isAutoAssigned: false,
    });
    const enquiryId = enquiry.id;

    // Optional multi-select service mappings (service_category, service_type, sub_service)
    if (
      data.service_category_ids != null ||
      data.service_type_ids != null ||
      data.sub_service_ids != null
    ) {
      await enquiryServiceMappingRepo.setServiceCategoriesForEnquiry(
        client,
        enquiry.id,
        data.service_category_ids
      );
      await enquiryServiceMappingRepo.setServiceTypesForEnquiry(
        client,
        enquiry.id,
        data.service_type_ids
      );
      await enquiryServiceMappingRepo.setSubServicesForEnquiry(
        client,
        enquiry.id,
        data.sub_service_ids
      );
    }
    const lead = await leadRepo.create(client, {
      enquiryId,
      leadCode,
      leadStage: 'New',
    });
    await leadActivityService.logLeadActivity(
      lead.id,
      {
        activityType: 'stage_update',
        title: 'Lead created',
        description: data.assigned_to_user_id
          ? 'Lead created manually'
          : 'Lead created manually (unassigned)',
        performedBy: data.created_by_user_id ?? data.assigned_by_user_id ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    let leadAssignedNotification = null;
    if (data.assigned_to_user_id) {
      const label = leadCode || data.company_name || data.first_name || `Lead #${lead.id}`;
      leadAssignedNotification = await notificationService.create(client, {
        userId: data.assigned_to_user_id,
        assignedByUserId: data.assigned_by_user_id ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'lead',
        entityId: lead.id,
        title: 'Lead assigned',
        message: `New lead ${label} assigned to you.`,
        metadata: { leadCode, companyName: data.company_name },
        uniqueKey: `assignment_lead_${lead.id}_user_${data.assigned_to_user_id}`,
      });
    }
    await client.query('COMMIT');
    if (data.assigned_to_user_id) {
      if (leadAssignedNotification) {
        notificationSocket.emitNewNotification(data.assigned_to_user_id, {
          id: leadAssignedNotification.id,
          title: leadAssignedNotification.title,
          message: leadAssignedNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(data.assigned_to_user_id).catch(() => {});
    }
    return leadRepo.findByIdWithEnquiryAndClient(pool, lead.id);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function update(leadId, data, userId = null) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await leadRepo.findById(client, leadId);
    if (!existing) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    if (data.status === 'Converted') {
      const full = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
      let theClient =
        full && full.enquiryId != null ? await clientRepo.findByEnquiryId(client, full.enquiryId) : null;
      const emailKey = full ? normalizeEmailForClientDedupe(full.email) : '';
      if (!theClient && emailKey) {
        theClient = await clientRepo.findByEmailNormalized(client, emailKey);
      }
      const amlIdentity = full ? deriveClientAmlIdentityFromLeadAndMeta(full, null) : null;
      if (!theClient && full) {
        const clientCode = await generateClientCode(client);
        theClient = await clientRepo.create(client, {
          clientCode,
          enquiryId: full.enquiryId,
          companyName: full.companyName ?? null,
          primaryContactName:
            [full.firstName, full.lastName].filter(Boolean).join(' ').trim() || null,
          email: full.email ?? null,
          phone: full.phone ?? null,
          clientType: amlIdentity?.clientType ?? null,
          isRelianceLetter: amlIdentity?.isRelianceLetter === true,
          clientAmlIdentityLocked: true,
        });
      } else if (theClient && full && amlIdentity) {
        await clientRepo.applyClientAmlIdentityIfUnlocked(client, theClient.id, {
          clientType: amlIdentity.clientType,
          isRelianceLetter: amlIdentity.isRelianceLetter,
        });
        theClient = await clientRepo.findById(client, theClient.id);
      }
      if (theClient) {
        data.client_id = theClient.id;
      }
      data.convertedToClient = true;
    }
    const updated = await leadRepo.update(client, leadId, data);

    // Optional multi-select service mappings update for the underlying enquiry
    if (
      data.service_category_ids != null ||
      data.service_type_ids != null ||
      data.sub_service_ids != null
    ) {
      if (existing.enquiryId != null) {
        await enquiryServiceMappingRepo.setServiceCategoriesForEnquiry(
          client,
          existing.enquiryId,
          data.service_category_ids
        );
        await enquiryServiceMappingRepo.setServiceTypesForEnquiry(
          client,
          existing.enquiryId,
          data.service_type_ids
        );
        await enquiryServiceMappingRepo.setSubServicesForEnquiry(
          client,
          existing.enquiryId,
          data.sub_service_ids
        );
      }
    }
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead updated',
        description: data.status ? `Status: ${data.status}` : 'Lead details updated',
        performedBy: userId ?? data.assigned_by_user_id ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    let leadUpdateAssignedNotification = null;
    if (data.assigned_to_user_id != null) {
      const label = updated?.leadCode || updated?.companyName || `Lead #${leadId}`;
      const byText = updated?.assignedBy ? ` by ${updated.assignedBy}` : '';
      leadUpdateAssignedNotification = await notificationService.create(client, {
        userId: data.assigned_to_user_id,
        assignedByUserId: data.assigned_by_user_id ?? userId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'lead',
        entityId: leadId,
        title: 'Lead assigned',
        message: `${label} assigned to you${byText}.`,
        metadata: { leadCode: updated?.leadCode, companyName: updated?.companyName },
        uniqueKey: `assignment_lead_${leadId}_user_${data.assigned_to_user_id}`,
      });
    }
    await client.query('COMMIT');
    if (data.assigned_to_user_id) {
      if (leadUpdateAssignedNotification) {
        notificationSocket.emitNewNotification(data.assigned_to_user_id, {
          id: leadUpdateAssignedNotification.id,
          title: leadUpdateAssignedNotification.title,
          message: leadUpdateAssignedNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(data.assigned_to_user_id).catch(() => {});
    }
    return updated;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Update lead's status (enquiries.status). Logs activity with old and new status.
 */
async function updateLeadStatus(leadId, status, userId = null) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const full = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    const previousStatus = full?.enquiryStatus ?? null;
    const newStatus = String(status).trim();
    await enquiryRepo.updateStatus(client, lead.enquiryId, newStatus);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead status updated',
        description: previousStatus
          ? `${previousStatus} → ${newStatus}`
          : `Status set to ${newStatus}`,
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
        oldValue: previousStatus,
        newValue: newStatus,
      },
      client
    );
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } finally {
    client.release();
  }
}

/**
 * Convert lead to order: requires order form sent, then received (status and/or tracked submissions).
 * Updates enquiry + lead to Converted and ensures a client row exists (same as manual status update path).
 */
async function convertLeadToOrder(leadId, userId = null) {
  await validateConvertLeadToOrderPrerequisites(leadId);
  await update(leadId, { status: 'Converted', lead_status: 'Converted' }, userId);
  return getById(leadId);
}

/**
 * Validate prerequisites for converting a lead to an order.
 * Used by both:
 * - POST /:lead_id/convert-to-order
 * - PUT /:lead_id/status when status === "Converted"
 */
async function validateConvertLeadToOrderPrerequisites(leadId) {
  const full = await leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  if (!full) {
    const err = new Error('Lead not found');
    err.statusCode = 404;
    throw err;
  }
  if (full.isDeleted === true) {
    const err = new Error('This lead is archived. Restore it before converting to an order.');
    err.statusCode = 400;
    throw err;
  }
  const enquiryStatus = String(full.enquiryStatus ?? '').trim();
  if (enquiryStatus === 'Converted') {
    const err = new Error('This lead has already been converted to an order.');
    err.statusCode = 400;
    throw err;
  }

  const readClient = await pool.connect();
  let sentOrderFormTracked;
  let orderRequestTracked;
  let orderSubmissionTracked;
  let orderRequestSubmittedTracked;
  try {
    [
      sentOrderFormTracked,
      orderRequestTracked,
      orderSubmissionTracked,
      orderRequestSubmittedTracked,
    ] = await Promise.all([
      sentOrderFormRepo.existsByLeadId(readClient, leadId),
      orderFormRequestRepo.existsByLeadId(readClient, leadId),
      orderFormSubmissionRepo.existsByLeadId(readClient, leadId),
      orderFormRequestRepo.hasSubmittedByLeadId(readClient, leadId),
    ]);
  } finally {
    readClient.release();
  }

  const hasOrderFormSent =
    ENQUIRY_STATUSES_ORDER_FORM_SENT_OR_LATER.has(enquiryStatus) ||
    sentOrderFormTracked ||
    orderRequestTracked;

  if (!hasOrderFormSent) {
    const err = new Error(
      'Please Sent the Order Form first , Before Proceed for Conversion to Order '
    );
    err.statusCode = 400;
    throw err;
  }

  const hasOrderFormReceived =
    ENQUIRY_STATUSES_ORDER_FORM_RECEIVED_OR_LATER.has(enquiryStatus) ||
    orderSubmissionTracked ||
    orderRequestSubmittedTracked;

  if (!hasOrderFormReceived) {
    const err = new Error(
      'Order Form is not received yet , It must be received  Before Proceed for Conversion to Order '
    );
    err.statusCode = 400;
    throw err;
  }
}

async function updateLeadRating(leadId, rating, userId = null) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    let updated;
    try {
      updated = await enquiryRepo.updateRating(client, lead.enquiryId, rating);
    } catch (err) {
      if (err && err.code === '23514') {
        const bad = new Error('Invalid rating. Allowed values: A, B, C, D.');
        bad.statusCode = 400;
        throw bad;
      }
      throw err;
    }
    if (!updated) {
      const err = new Error('Enquiry not found');
      err.statusCode = 404;
      throw err;
    }
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Rating updated',
        description: `Rating set to ${rating}`,
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } finally {
    client.release();
  }
}

async function reassignLead(leadId, { departmentId, assignedToUserId, assignedByUserId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await leadRepo.findById(client, leadId);
    if (!existing) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const updatedEnquiry = await enquiryRepo.updateAssignment(client, existing.enquiryId, {
      departmentId,
      assignedToUserId,
      assignedByUserId,
    });
    if (!updatedEnquiry) {
      await client.query('ROLLBACK');
      const err = new Error('Enquiry not found');
      err.statusCode = 404;
      throw err;
    }
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead reassigned',
        description: 'Assignment updated',
        performedBy: assignedByUserId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    let reassignNotification = null;
    if (assignedToUserId) {
      const full = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
      const label = full?.leadCode || full?.companyName || `Lead #${leadId}`;
      const byText = full?.assignedBy ? ` by ${full.assignedBy}` : '';
      reassignNotification = await notificationService.create(client, {
        userId: assignedToUserId,
        assignedByUserId: assignedByUserId ?? null,
        type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
        entityType: 'lead',
        entityId: leadId,
        title: 'Lead assigned',
        message: `${label} assigned to you${byText}.`,
        metadata: { leadCode: full?.leadCode, companyName: full?.companyName },
        uniqueKey: `assignment_lead_${leadId}_user_${assignedToUserId}`,
      });
    }
    await client.query('COMMIT');
    if (assignedToUserId) {
      if (reassignNotification) {
        notificationSocket.emitNewNotification(assignedToUserId, {
          id: reassignNotification.id,
          title: reassignNotification.title,
          message: reassignNotification.message,
        });
      }
      notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
    }
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getAssigneeDetails(leadId) {
  const lead = await leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  if (!lead) return null;
  return {
    id: lead.assignedToUserId ?? null,
    name: lead.assignedTo,
    departmentName: lead.department ?? null,
  };
}

/**
 * Set Do not contact for a lead: store reason + agent in lead_status_events and update enquiry.
 * Body: { reason (required), confirm (must be true) }. Agent from req.user.userId.
 */
async function createLeadStatusEventWithCompat(client, lead, eventPayload) {
  const tryInsertWithSavepoint = async (leadIdValue, savepointName) => {
    await client.query(`SAVEPOINT ${savepointName}`);
    try {
      const row = await leadStatusEventRepo.create(client, {
        ...eventPayload,
        leadId: leadIdValue,
      });
      await client.query(`RELEASE SAVEPOINT ${savepointName}`);
      return row;
    } catch (e) {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
      return { __error: e };
    }
  };

  const primary = await tryInsertWithSavepoint(lead.id, 'lead_status_event_primary');
  if (!primary?.__error) return primary;

  const err = primary.__error;
  const isLeadFkError =
    err?.code === '23503' &&
    String(err?.constraint || '').toLowerCase() === 'fk_lead_status_events_lead_id';
  if (!isLeadFkError) throw err;

  if (!lead?.enquiryId || sameId(lead.enquiryId, lead.id)) {
    logger.warn('lead_status_events insert skipped due FK mismatch (no fallback id)', {
      leadId: lead?.id ?? null,
      enquiryId: lead?.enquiryId ?? null,
      eventType: eventPayload?.eventType ?? null,
    });
    return null;
  }

  logger.warn('lead_status_events FK mismatch detected; retrying with enquiryId linkage', {
    leadId: lead.id,
    enquiryId: lead.enquiryId,
    eventType: eventPayload?.eventType ?? null,
  });
  const fallback = await tryInsertWithSavepoint(lead.enquiryId, 'lead_status_event_fallback');
  if (!fallback?.__error) return fallback;

  const fallbackErr = fallback.__error;
  const isFallbackLeadFkError =
    fallbackErr?.code === '23503' &&
    String(fallbackErr?.constraint || '').toLowerCase() === 'fk_lead_status_events_lead_id';
  if (!isFallbackLeadFkError) throw fallbackErr;

  logger.warn('lead_status_events insert skipped after fallback FK mismatch', {
    leadId: lead.id,
    enquiryId: lead.enquiryId,
    eventType: eventPayload?.eventType ?? null,
  });
  return null;
}

async function setDoNotContact(leadId, payload, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    await createLeadStatusEventWithCompat(client, lead, {
      eventType: 'do_not_contact',
      reason: payload.reason ?? null,
      createdByUserId: userId,
    });
    await enquiryRepo.updateDoNotContact(client, lead.enquiryId, payload.reason, userId);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Do not contact',
        description: payload.reason ?? 'Marked do not contact',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Close (archive) lead: soft delete on enquiry only. No separate table.
 */
async function closeLead(leadId, userId) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    await enquiryRepo.updateCloseLead(client, lead.enquiryId, userId);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead closed (archived)',
        description: 'Lead archived',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } finally {
    client.release();
  }
}

/**
 * Mark lead as lost: store in lead_status_events and set lead_lost (and optionally do_not_contact) on enquiry.
 * Body: { lost_reason (required), note (optional), do_not_contact (boolean) }.
 */
async function markLeadLost(leadId, payload, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const doNotContact = payload.do_not_contact === true;
    await createLeadStatusEventWithCompat(client, lead, {
      eventType: 'lead_lost',
      reason: null,
      note: payload.note ?? null,
      lostReason: payload.lost_reason ?? null,
      doNotContact,
      createdByUserId: userId,
    });
    await enquiryRepo.updateLeadLost(client, lead.enquiryId, {
      lostReason: payload.lost_reason,
      note: payload.note,
      doNotContact,
      byUserId: userId,
    });
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead lost',
        description: payload.lost_reason ?? 'Marked as lead lost',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Revert Do not contact: clear do_not_contact on enquiry and log activity.
 */
async function revertDoNotContact(leadId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    await enquiryRepo.revertDoNotContact(client, lead.enquiryId);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Do not contact reverted',
        description: 'Do not contact status removed',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Revert Close Lead (restore): un-archive the lead.
 */
async function revertCloseLead(leadId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    await enquiryRepo.revertCloseLead(client, lead.enquiryId);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead restored from closed',
        description: 'Lead unarchived and restored',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Revert Lead lost: clear lead_lost on enquiry and log activity.
 */
async function revertLeadLost(leadId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    await enquiryRepo.revertLeadLost(client, lead.enquiryId);
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Lead lost reverted',
        description: 'Lead lost status removed',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Revert PA client marking by setting lead_type and status to standard defaults.
 */
async function markStandardClient(leadId, userId = null) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findById(client, leadId);
    if (!lead) {
      await client.query('ROLLBACK');
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const full = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    const previousStatus = full?.enquiryStatus ?? null;
    await enquiryRepo.updateStatusAndLeadType(
      client,
      lead.enquiryId,
      'New Lead',
      'Standard Client',
      { isRelianceLetter: false }
    );
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Marked as Standard Client',
        description: previousStatus
          ? `${previousStatus} → New Lead`
          : 'Lead status set to New Lead',
        performedBy: userId ?? null,
        activityTag: 'INTERNAL',
        oldValue: previousStatus,
        newValue: 'New Lead',
      },
      client
    );
    await client.query('COMMIT');
    return leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Get current status of do-not-contact, closed, and lead-lost for a lead.
 */
async function getLeadStatusFlags(leadId) {
  const lead = await leadRepo.findByIdWithEnquiryAndClient(pool, leadId);
  if (!lead) return null;
  return {
    markAsPaClient: lead.leadType === 'PA Client',
    doNotContact: {
      active: lead.doNotContact === true,
      reason: lead.doNotContactReason ?? null,
      at: lead.doNotContactAt ?? null,
      byUserId: lead.doNotContactByUserId ?? null,
    },
    closed: {
      active: lead.isDeleted === true,
      deletedOn: lead.deletedOn ?? null,
      byUserId: lead.deletedByUserId ?? null,
    },
    leadLost: {
      active: lead.leadLost === true,
      reason: lead.leadLostReason ?? null,
      note: lead.leadLostNote ?? null,
      at: lead.leadLostAt ?? null,
      byUserId: lead.leadLostByUserId ?? null,
    },
  };
}

/**
 * Build email body with brochure and order form links appended.
 */
function buildBodyWithLinks(body, brochures, orderForm) {
  const parts = [body || ''];
  const lines = [];
  if (Array.isArray(brochures) && brochures.length > 0) {
    lines.push('Documents:');
    brochures.forEach((b) => {
      const label = b.fileName || 'Document';
      lines.push(`• ${label}: ${b.fileUrl}`);
    });
  }
  if (orderForm && orderForm.link) {
    if (lines.length === 0) lines.push('Documents:');
    lines.push(`• Order form (${orderForm.name || 'Form'}): ${orderForm.link}`);
  }
  if (lines.length > 0) {
    parts.push('');
    parts.push('---');
    parts.push(lines.join('\n'));
  }
  return parts.join('\n').trim();
}

async function createSentLeadLinkedRecordWithCompat(
  client,
  lead,
  constraintName,
  createFn,
  data,
  options = {}
) {
  const useSavepoint = options.useSavepoint === true;
  const constraintKey = String(constraintName || '').toLowerCase();
  const tryInsertWithGuard = async (leadIdValue, savepointName) => {
    if (!useSavepoint) {
      try {
        return await createFn(client, { ...data, leadId: leadIdValue });
      } catch (e) {
        return { __error: e };
      }
    }
    await client.query(`SAVEPOINT ${savepointName}`);
    try {
      const row = await createFn(client, { ...data, leadId: leadIdValue });
      await client.query(`RELEASE SAVEPOINT ${savepointName}`);
      return row;
    } catch (e) {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
      return { __error: e };
    }
  };

  const primary = await tryInsertWithGuard(lead.id, 'sent_lead_record_primary');
  if (!primary?.__error) return primary;
  const err = primary.__error;
  const isLeadFkError =
    err?.code === '23503' && String(err?.constraint || '').toLowerCase() === constraintKey;
  if (!isLeadFkError) throw err;

  if (!lead?.enquiryId || sameId(lead.enquiryId, lead.id)) {
    logger.warn('sent lead record insert skipped due FK mismatch (no fallback id)', {
      constraint: constraintName,
      leadId: lead?.id ?? null,
      enquiryId: lead?.enquiryId ?? null,
    });
    return null;
  }

  logger.warn('sent lead record FK mismatch detected; retrying with enquiryId linkage', {
    constraint: constraintName,
    leadId: lead.id,
    enquiryId: lead.enquiryId,
  });
  const fallback = await tryInsertWithGuard(lead.enquiryId, 'sent_lead_record_fallback');
  if (!fallback?.__error) return fallback;
  const fallbackErr = fallback.__error;
  const isFallbackLeadFkError =
    fallbackErr?.code === '23503' &&
    String(fallbackErr?.constraint || '').toLowerCase() === constraintKey;
  if (!isFallbackLeadFkError) throw fallbackErr;

  logger.warn('sent lead record insert skipped after fallback FK mismatch', {
    constraint: constraintName,
    leadId: lead.id,
    enquiryId: lead.enquiryId,
  });
  return null;
}

async function createSentBrochureWithCompat(client, lead, data, options = {}) {
  return createSentLeadLinkedRecordWithCompat(
    client,
    lead,
    'fk_sent_brochures_lead_id',
    (c, payload) => sentBrochureRepo.create(c, payload),
    data,
    options
  );
}

async function createSentRelianceLetterWithCompat(client, lead, data, options = {}) {
  const brochureFkConstraints = new Set([
    'fk_sent_reliance_letter_onboarding_form_id',
    'fk_sent_reliance_letter_reliance_letter_id',
  ]);

  const tryInsert = async (payload, savepointName) => {
    await client.query(`SAVEPOINT ${savepointName}`);
    try {
      const row = await sentRelianceLetterRepo.create(client, payload);
      await client.query(`RELEASE SAVEPOINT ${savepointName}`);
      return row;
    } catch (e) {
      await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
      return { __error: e };
    }
  };

  const leadIdCandidates = [lead.id];
  if (lead?.enquiryId && !sameId(lead.enquiryId, lead.id)) {
    leadIdCandidates.push(lead.enquiryId);
  }

  for (const leadIdValue of leadIdCandidates) {
    let payload = { ...data, leadId: leadIdValue };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await tryInsert(payload, `sent_reliance_letter_${attempt}`);
      if (!result?.__error) return result;

      const err = result.__error;
      if (err?.code !== '23503') throw err;

      const constraint = String(err.constraint || '').toLowerCase();
      if (constraint === 'fk_sent_reliance_letter_lead_id') {
        break;
      }
      if (brochureFkConstraints.has(constraint)) {
        logger.warn('sent_reliance_letter brochure FK mismatch; retrying without file id', {
          constraint: err.constraint,
          leadId: leadIdValue,
          onboardingFormId: payload.onboardingFormId ?? null,
          relianceLetterId: payload.relianceLetterId ?? null,
        });
        if (constraint.includes('onboarding')) payload.onboardingFormId = null;
        if (constraint.includes('reliance')) payload.relianceLetterId = null;
        continue;
      }
      throw err;
    }
  }

  logger.warn('sent_reliance_letter insert skipped after FK fallbacks', {
    leadId: lead?.id ?? null,
    enquiryId: lead?.enquiryId ?? null,
  });
  return null;
}

function normalizeBrochurePayloadFormIds(formIdRaw) {
  if (formIdRaw === undefined || formIdRaw === null || formIdRaw === '') return [];
  const list = Array.isArray(formIdRaw) ? formIdRaw : [formIdRaw];
  return list
    .filter((id) => id !== null && id !== undefined && id !== '')
    .map((id) => normalizeId(id))
    .filter((id) => isValidId(id));
}

/**
 * Send brochure email to lead using signed-in Outlook user (mailbox_id). Stores sent data in sent_brochures.
 * When form_id is provided, order form links use the same token flow as POST .../send-order-form (persisted
 * order_form_requests row, no calendar expiry); on success the enquiry status is set to "Order Form Sent".
 */
async function sendBrochure(leadId, payload, userId) {
  const client = await pool.connect();
  try {
    const {
      subject,
      body,
      brochure_ids: brochureIds = [],
      form_id: formIdPayload,
      formId: formIdAlt,
      mailbox_id: mailboxId,
      formation_type: formationTypePayload,
      formationType: formationTypeAlt,
      form_version: formVersionPayload,
      formVersion: formVersionAlt,
    } = payload;

    if (mailboxId == null || mailboxId === '') {
      const err = new Error('mailbox_id is required (signed-in Outlook mailbox)');
      err.statusCode = 400;
      throw err;
    }
    if (!userId) {
      const err = new Error('Unauthorized');
      err.statusCode = 401;
      throw err;
    }

    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const toEmail = lead.email;
    if (!toEmail || !toEmail.trim()) {
      const err = new Error('Lead has no email address');
      err.statusCode = 400;
      throw err;
    }

    const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
    if (!access) {
      const err = new Error('Mailbox not found or access denied');
      err.statusCode = 404;
      throw err;
    }

    const brochureIdList = Array.isArray(brochureIds)
      ? brochureIds.filter((id) => isValidId(id)).map((id) => normalizeId(id))
      : [];
    let brochures = [];
    if (brochureIdList.length > 0) {
      brochures = await brochureFileRepo.findByIds(client, brochureIdList);
    }

    const normalizedFormIds = normalizeBrochurePayloadFormIds(formIdPayload ?? formIdAlt);
    const useTokenedOrderForm = normalizedFormIds.length > 0;

    if (useTokenedOrderForm) {
      const formationType =
        String(formationTypePayload ?? formationTypeAlt ?? 'company').trim() || 'company';
      const formVersion = String(formVersionPayload ?? formVersionAlt ?? 'v1').trim() || 'v1';

      const selectedForms = await orderFormRepo.findByIds(client, normalizedFormIds);
      if (!Array.isArray(selectedForms) || selectedForms.length === 0) {
        const err = new Error('Order form not found');
        err.statusCode = 404;
        throw err;
      }
      const returnedFormKeys = new Set(selectedForms.map((f) => idKey(f.id)).filter(Boolean));
      if (
        returnedFormKeys.size !== normalizedFormIds.length ||
        !normalizedFormIds.every((fid) => returnedFormKeys.has(idKey(fid)))
      ) {
        const err = new Error('One or more selected order forms were not found');
        err.statusCode = 404;
        throw err;
      }
      const selectedFormIds = selectedForms.map((f) => normalizeId(f.id));

      const token = crypto.randomBytes(24).toString('hex');
      const subjectTrim = (subject || '').trim() || 'Documents from Company Bureau';
      const bodyTrim = (body || '').trim();

      await client.query('BEGIN');
      try {
        await orderFormRequestRepo.expireActiveByLead(client, leadId, formationType);
        const requestRow = await orderFormRequestRepo.create(client, {
          leadId,
          email: toEmail.trim(),
          formationType,
          token,
          expiresAt: null,
          mailboxId: normalizeId(mailboxId),
          subject: subjectTrim,
          body: bodyTrim,
          createdByUserId: userId,
          formVersion,
        });

        const withBrochuresOnly = buildBodyWithLinks(body, brochures, null);
        const finalBody = buildBodyWithSelectedOrderFormLinks(withBrochuresOnly, selectedForms, token);

        await sendOutlookMailAndPersistLeadThreadBestEffort(client, {
          leadId,
          mailboxId: normalizeId(mailboxId),
          userId,
          toEmail: toEmail.trim(),
          subject: subjectTrim,
          body: finalBody,
        });

        const primaryFormId = selectedFormIds[0] ?? null;
        const saved = await createSentBrochureWithCompat(
          client,
          lead,
          {
          subject: subjectTrim,
          body: bodyTrim,
          brochureIds: brochureIdList,
          orderFormId: primaryFormId,
          mailboxId: normalizeId(mailboxId),
          sentByUserId: userId,
          },
          { useSavepoint: true }
        );

        await enquiryRepo.updateStatus(client, lead.enquiryId, 'Order Form Sent');
        await leadActivityService.logLeadActivity(
          leadId,
          {
            activityType: 'stage_update',
            title: 'Status: Order Form Sent',
            description: 'Order form sent with brochure email',
            performedBy: userId ?? null,
            activityTag: 'EXTERNAL',
            newValue: 'Order Form Sent',
          },
          client
        );
        await leadActivityService.logLeadActivity(
          leadId,
          {
            activityType: 'email',
            title: 'Brochure sent',
            description: subjectTrim || 'Brochure sent to lead',
            performedBy: userId ?? null,
            activityTag: 'EXTERNAL',
          },
          client
        );

        await client.query('COMMIT');

        return {
          sent: true,
          sentBrochureId: saved?.id ?? null,
          sentBrochure: saved,
          orderFormRequestId: requestRow.id,
          orderFormRequestExpiresAt: requestRow.expiresAt,
          formationType: requestRow.formationType,
          formIds: selectedFormIds,
          links: selectedForms.map((f) => ({
            id: f.id,
            name: f.name,
            link: appendTokenToLink(f.link, token),
          })),
        };
      } catch (inner) {
        await client.query('ROLLBACK').catch(() => {});
        throw inner;
      }
    }

    let orderForm = null;
    const rawSingleFormId = formIdPayload ?? formIdAlt;
    if (
      !useTokenedOrderForm &&
      rawSingleFormId != null &&
      rawSingleFormId !== '' &&
      !Array.isArray(rawSingleFormId)
    ) {
      const formIdNum = normalizeId(rawSingleFormId);
      if (!Number.isNaN(formIdNum) && formIdNum > 0) {
        orderForm = await orderFormRepo.findById(client, formIdNum);
      }
    }

    const finalBody = buildBodyWithLinks(body, brochures, orderForm);

    await sendOutlookMailAndPersistLeadThreadBestEffort(client, {
      leadId,
      mailboxId: normalizeId(mailboxId),
      userId,
      toEmail: toEmail.trim(),
      subject: (subject || '').trim() || 'Documents from Company Bureau',
      body: finalBody,
    });

    const saved = await createSentBrochureWithCompat(client, lead, {
      subject: (subject || '').trim(),
      body: (body || '').trim(),
      brochureIds: brochureIdList,
      orderFormId: orderForm ? orderForm.id : null,
      mailboxId: normalizeId(mailboxId),
      sentByUserId: userId,
    });
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'email',
        title: 'Brochure sent',
        description: (subject || '').trim() || 'Brochure sent to lead',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
      },
      client
    );
    return { sent: true, sentBrochureId: saved?.id ?? null, sentBrochure: saved };
  } catch (err) {
    logger.error('sendBrochure failed', { leadId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Build email body with order form links appended (multiple forms).
 */
function buildBodyWithOrderFormLinks(body, forms) {
  const parts = [body || ''];
  if (Array.isArray(forms) && forms.length > 0) {
    const lines = ['Order forms:'];
    forms.forEach((f) => {
      const label = f.name || 'Form';
      lines.push(`• ${label}: ${f.link}`);
    });
    parts.push('');
    parts.push('---');
    parts.push(lines.join('\n'));
  }
  return parts.join('\n').trim();
}

/**
 * Send order form email to lead using signed-in Outlook user (mailbox_id). Supports multiple form_id.
 * Stores sent data in sent_order_forms.
 */
async function sendOrderForm(leadId, payload, userId) {
  const client = await pool.connect();
  try {
    const { subject, body, form_id: formIdsParam = [], mailbox_id: mailboxId } = payload;

    if (mailboxId == null || mailboxId === '') {
      const err = new Error('mailbox_id is required (signed-in Outlook mailbox)');
      err.statusCode = 400;
      throw err;
    }
    if (!userId) {
      const err = new Error('Unauthorized');
      err.statusCode = 401;
      throw err;
    }

    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const toEmail = lead.email;
    if (!toEmail || !toEmail.trim()) {
      const err = new Error('Lead has no email address');
      err.statusCode = 400;
      throw err;
    }

    const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
    if (!access) {
      const err = new Error('Mailbox not found or access denied');
      err.statusCode = 404;
      throw err;
    }

    const formIdList = Array.isArray(formIdsParam)
      ? formIdsParam.filter((id) => isValidId(id)).map((id) => normalizeId(id))
      : [];
    let forms = [];
    if (formIdList.length > 0) {
      forms = await orderFormRepo.findByIds(client, formIdList);
    }

    const finalBody = buildBodyWithOrderFormLinks(body, forms);

    await sendOutlookMailAndPersistLeadThreadBestEffort(client, {
      leadId,
      mailboxId: normalizeId(mailboxId),
      userId,
      toEmail: toEmail.trim(),
      subject: (subject || '').trim() || 'Order forms from Company Bureau',
      body: finalBody,
    });

    const saved = await sentOrderFormRepo.create(client, {
      leadId,
      subject: (subject || '').trim(),
      body: (body || '').trim(),
      formIds: formIdList,
      mailboxId: normalizeId(mailboxId),
      sentByUserId: userId,
    });
    await enquiryRepo.updateStatus(client, lead.enquiryId, 'Order Form Sent');
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: 'Status: Order Form Sent',
        description: 'Lead status set to Order Form Sent',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
        newValue: 'Order Form Sent',
      },
      client
    );
    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'email',
        title: 'Order form sent',
        description: (subject || '').trim() || 'Order form sent to lead',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
      },
      client
    );
    return { sent: true, sentOrderFormId: saved.id, sentOrderForm: saved };
  } catch (err) {
    logger.error('sendOrderForm failed', { leadId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}


/**
 * Send PA onboarding email (tokenised application form + optional reliance letter).
 * Persists order_form_requests (onboarding_form) and sent_reliance_letter.
 */
async function sendRelianceLetter(leadId, payload, userId) {
  const client = await pool.connect();
  try {
    const onboardingFormIdRaw = payload.onboarding_form_id ?? payload.onboardingFormId;
    const relianceLetterIdRaw = payload.reliance_letter_id ?? payload.relianceLetterId;
    const mailboxId = payload.mailbox_id ?? payload.mailboxId;

    if (mailboxId == null || mailboxId === '') {
      const err = new Error('mailbox_id is required (signed-in Outlook mailbox)');
      err.statusCode = 400;
      throw err;
    }
    if (!userId) {
      const err = new Error('Unauthorized');
      err.statusCode = 401;
      throw err;
    }

    const onboardingFormId = parseOptionalId(onboardingFormIdRaw);
    const relianceLetterId = parseOptionalId(relianceLetterIdRaw);

    if (!onboardingFormId) {
      const err = new Error('onboarding_form_id is required');
      err.statusCode = 400;
      throw err;
    }
    if (
      relianceLetterIdRaw !== undefined &&
      relianceLetterIdRaw !== null &&
      relianceLetterIdRaw !== '' &&
      !relianceLetterId
    ) {
      const err = new Error('reliance_letter_id must be a valid id when provided');
      err.statusCode = 400;
      throw err;
    }

    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const toEmail = lead.email;
    if (!toEmail || !toEmail.trim()) {
      const err = new Error('Lead has no email address');
      err.statusCode = 400;
      throw err;
    }

    const access = await outlookMailboxService.getDelegatedAccess(normalizeId(mailboxId), userId);
    if (!access) {
      const err = new Error('Mailbox not found or access denied');
      err.statusCode = 404;
      throw err;
    }

    await client.query('BEGIN');

    const { onboardingForm, relianceLetter } = await paRelianceOnboarding.resolveOnboardingBrochureFiles(
      client,
      { onboardingFormId, relianceLetterId }
    );
    const hasRelianceLetter = Boolean(relianceLetter);
    const paClient = await paClientRepo.findByLeadId(client, leadId);

    const { token, requestRow } = await paRelianceOnboarding.createOnboardingFormTokenRequest(client, {
      lead,
      paClient,
      mailboxId: normalizeId(mailboxId),
      userId,
      subject: payload.subject,
      body: payload.body,
    });

    const { subject: finalSubject, body: finalBody, tokenizedApplicationUrl } =
      paRelianceOnboarding.buildEmailForSend({
        lead,
        onboardingForm,
        relianceLetter,
        token,
        subjectOverride: payload.subject,
        bodyOverride: payload.body,
      });

    const saved = await createSentRelianceLetterWithCompat(client, lead, {
      subject: finalSubject,
      body: finalBody,
      onboardingFormId: onboardingForm.id,
      relianceLetterId: relianceLetter ? relianceLetter.id : null,
      mailboxId: normalizeId(mailboxId),
      sentByUserId: userId,
    });

    await paRelianceOnboarding.syncPaClientDocumentsAfterOnboardingSend(client, {
      paClientId: paClient?.id ?? null,
      orderFormRequestId: requestRow.id,
      sentRelianceLetterId: saved?.id ?? null,
      relianceLetterIncluded: hasRelianceLetter,
      lead,
      latestSentReliance: saved,
    });

    const previousEnquiryStatus = lead.enquiryStatus ?? null;
    if (lead.enquiryId != null) {
      await enquiryRepo.updateStatusAndLeadType(
        client,
        lead.enquiryId,
        'Onboarding Sent',
        'PA Client',
        { isRelianceLetter: hasRelianceLetter }
      );
      await leadActivityService.logLeadActivity(
        leadId,
        {
          activityType: 'stage_update',
          title: 'Status: Onboarding Sent',
          description: previousEnquiryStatus
            ? `${previousEnquiryStatus} → Onboarding Sent`
            : 'Lead status set to Onboarding Sent',
          performedBy: userId ?? null,
          activityTag: 'EXTERNAL',
          oldValue: previousEnquiryStatus,
          newValue: 'Onboarding Sent',
        },
        client
      );
    }

    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'email',
        title: 'PA onboarding email sent',
        description: finalSubject || 'PA onboarding documents sent to lead',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
      },
      client
    );

    if (paClient?.id) {
      await paActivityLogRepo.create(client, {
        paClientId: paClient.id,
        action: 'onboarding_form_sent',
        newValue: requestRow.id,
        performedByUserId: userId,
        metadataJson: { leadId, sentRelianceLetterId: saved?.id ?? null },
      });
    }

    await client.query('COMMIT');

    await sendOutlookMailAndPersistLeadThreadBestEffort(client, {
      leadId,
      mailboxId: normalizeId(mailboxId),
      userId,
      toEmail: toEmail.trim(),
      subject: finalSubject,
      body: finalBody,
    });

    return {
      sent: true,
      sentRelianceLetterId: saved?.id ?? null,
      sentRelianceLetter: saved,
      orderFormRequestId: requestRow.id,
      tokenizedApplicationUrl,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('sendRelianceLetter failed', { leadId, error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Preview HTML email for PA onboarding (tokenised application form + optional reliance letter).
 */
async function getLeadPaOnboardingEmailPreview(leadId, { onboardingFormId, relianceLetterId } = {}) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }

    const normalizedOnboardingFormId = parseOptionalId(onboardingFormId);
    if (!normalizedOnboardingFormId) {
      const err = new Error('onboarding_form_id is required');
      err.statusCode = 400;
      throw err;
    }

    const normalizedRelianceLetterId = parseOptionalId(relianceLetterId);

    const { onboardingForm, relianceLetter } = await paRelianceOnboarding.resolveOnboardingBrochureFiles(
      client,
      {
        onboardingFormId: normalizedOnboardingFormId,
        relianceLetterId: normalizedRelianceLetterId,
      }
    );

    return paRelianceOnboarding.buildPreviewPayload({ lead, onboardingForm, relianceLetter });
  } finally {
    client.release();
  }
}

/**
 * Preview HTML email body for sending order form link(s) to a lead.
 * @param {string} leadId
 * @param {string[]} formIds - order_form.id values from GET /order-forms/list
 */
async function getLeadOrderFormEmailPreview(leadId, formIds = []) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }

    const normalizedIds = Array.isArray(formIds)
      ? formIds.filter((id) => isValidId(id)).map((id) => normalizeId(id))
      : [];

    let orderForms = [];
    if (normalizedIds.length > 0) {
      orderForms = await orderFormRepo.findByIds(client, normalizedIds);
      const returnedKeys = new Set(orderForms.map((f) => idKey(f.id)).filter(Boolean));
      if (
        returnedKeys.size !== normalizedIds.length ||
        !normalizedIds.every((id) => returnedKeys.has(idKey(id)))
      ) {
        const err = new Error('One or more selected order forms were not found');
        err.statusCode = 404;
        throw err;
      }
    }

    const preview = buildLeadOrderFormEmailPreview({
      lead,
      orderForms,
    });

    return {
      ...preview,
      to: lead.email || null,
      order_forms: orderForms.map((f) => ({
        id: f.id,
        name: f.name,
        link: f.link,
      })),
    };
  } finally {
    client.release();
  }
}

/**
 * Preview HTML email body for sending brochure link(s) to a lead (optional order forms).
 * @param {string} leadId
 * @param {string[]} brochureIds - brochure_files.id from GET /leads/brochure-files
 * @param {string[]} formIds - optional order_form.id from GET /order-forms/list
 */
async function getLeadBrochureEmailPreview(leadId, brochureIds = [], formIds = []) {
  const client = await pool.connect();
  try {
    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }

    const normalizedBrochureIds = Array.isArray(brochureIds)
      ? brochureIds.filter((id) => isValidId(id)).map((id) => normalizeId(id))
      : [];
    const normalizedFormIds = Array.isArray(formIds)
      ? formIds.filter((id) => isValidId(id)).map((id) => normalizeId(id))
      : [];

    let brochures = [];
    if (normalizedBrochureIds.length > 0) {
      brochures = await brochureFileRepo.findByIds(client, normalizedBrochureIds);
      const brochureKeys = new Set(brochures.map((b) => idKey(b.id)).filter(Boolean));
      if (
        brochureKeys.size !== normalizedBrochureIds.length ||
        !normalizedBrochureIds.every((id) => brochureKeys.has(idKey(id)))
      ) {
        const err = new Error('One or more selected brochures were not found');
        err.statusCode = 404;
        throw err;
      }
    }

    let orderForms = [];
    if (normalizedFormIds.length > 0) {
      orderForms = await orderFormRepo.findByIds(client, normalizedFormIds);
      const formKeys = new Set(orderForms.map((f) => idKey(f.id)).filter(Boolean));
      if (
        formKeys.size !== normalizedFormIds.length ||
        !normalizedFormIds.every((id) => formKeys.has(idKey(id)))
      ) {
        const err = new Error('One or more selected order forms were not found');
        err.statusCode = 404;
        throw err;
      }
    }

    const preview = buildLeadBrochureEmailPreview({
      lead,
      brochures,
      orderForms,
    });

    return {
      ...preview,
      to: lead.email || null,
      brochures: brochures.map((b) => ({
        id: b.id,
        file_name: b.fileName,
        file_url: b.fileUrl,
      })),
      order_forms: orderForms.map((f) => ({
        id: f.id,
        name: f.name,
        link: f.link,
      })),
    };
  } finally {
    client.release();
  }
}

module.exports = {
  getById,
  list,
  listAssociatedLeadsForClient,
  search,
  getKpi,
  getActivities,
  getActivitiesForSection,
  createManual,
  update,
  updateLeadStatus,
  updateLeadRating,
  validateConvertLeadToOrderPrerequisites,
  convertLeadToOrder,
  reassignLead,
  getAssigneeDetails,
  setDoNotContact,
  closeLead,
  markLeadLost,
  revertDoNotContact,
  revertCloseLead,
  revertLeadLost,
  markStandardClient,
  getLeadStatusFlags,
  sendBrochure,
  sendOrderForm,
  sendRelianceLetter,
  getLeadPaOnboardingEmailPreview,
  getLeadOrderFormEmailPreview,
  getLeadBrochureEmailPreview,
};