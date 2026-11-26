const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const leadService = require('./lead.service');
const brochureFilesService = require('./services/brochure-files.service');
const leadValidation = require('./lead.validation');
const orderFormRequestService = require('../order-form-requests/order-form-request.service');
const orderFormRequestValidation = require('../order-form-requests/order-form-request.validation');
const { isStandaloneIntakeServiceTypeKey } = orderFormRequestValidation;

/**
 * CRM order-form endpoints: `formation_type` (default company) or `service_type` for standalone
 * ongoing / additional one-off (`*_aos`) products. Those keys resolve to formation_type=company for DB lookups.
 * @returns {{ formationType: string, standaloneOngoingServiceType: string|null }}
 */
function resolveLeadOrderFormQueryParams(req) {
  const q = req.query || {};
  const qService = q.service_type ?? q.serviceType;
  const qFormation = q.formation_type ?? q.formationType;
  let standaloneOngoingServiceType = null;
  let formationType = 'company';
  if (qService != null && String(qService).trim() !== '') {
    const st = String(qService).trim().toLowerCase();
    if (!isStandaloneIntakeServiceTypeKey(st)) {
      const err = new Error(
        'service_type must be a known ongoing product key or an additional one-off key ending in _aos (e.g. rbo_filing_aos, first_annual_return_filing_aos)'
      );
      err.statusCode = 400;
      throw err;
    }
    standaloneOngoingServiceType = st;
    if (qFormation != null && String(qFormation).trim() !== '') {
      const ftRaw = String(qFormation).trim().toLowerCase();
      if (ftRaw !== 'company') {
        const err = new Error(
          'When service_type is set for a standalone order form, formation_type must be omitted or company'
        );
        err.statusCode = 400;
        throw err;
      }
    }
    formationType = 'company';
  } else {
    formationType = String(qFormation || 'company').trim() || 'company';
  }
  return { formationType, standaloneOngoingServiceType };
}

function parseOptionalAssigneeUserId(body) {
  const raw = body.assigned_to_user_id ?? body.assignedToUserId ?? body.assign_to ?? body.agent;
  if (raw === undefined || raw === null || raw === '') return null;
  return parseOptionalId(typeof raw === 'string' ? raw.trim() : raw);
}

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

async function getLeadById(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const lead = await leadService.getById(leadId);
    if (!lead) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead retrieved successfully', lead);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listLeads(req, res, handleResponse) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const sortBy = req.query.sort_by || 'created_at';
    const sortOrder = req.query.sort_order === 'asc' ? 'ASC' : 'DESC';
    const filters = {
      status: req.query.status,
      source: req.query.source,
      dateFrom: req.query.date_from,
      dateTo: req.query.date_to,
      includeClosed: true, // list endpoint returns all leads including deleted (isDeleted: true)
    };
    const result = await leadService.list(filters, { page, limit, sortBy, sortOrder });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Leads retrieved successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function searchLeads(req, res, handleResponse) {
  try {
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const sortBy = req.query.sort_by || 'created_at';
    const sortOrder =
      req.query.sort_order && String(req.query.sort_order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const filters = {
      // enquiryType is now derived from service mappings; filter removed
      enquiryStatus: req.query.enquiryStatus ?? req.query.enquiry_status,
      source: req.query.source,
      assignedBy: req.query.assignedBy ?? req.query.assigned_by,
      assignedTo: req.query.assignedTo ?? req.query.assigned_to,
      // Service mappings: allow filtering by option ids (comma-separated or repeated params)
      serviceCategory: req.query.service_category ?? req.query.serviceCategory,
      serviceType: req.query.service_type ?? req.query.serviceType,
      subService: req.query.sub_service ?? req.query.subService,
      // Default: include all leads (deleted/closed). Exclude only when include_closed=false explicitly.
      includeClosed: req.query.include_closed !== 'false' && req.query.include_closed !== '0',
      closedOnly: req.query.closed_only === 'true' || req.query.closed_only === '1',
      assignmentFilter: req.query.assignment_filter ?? req.query.assignmentFilter,
    };
    const result = await leadService.search(q, filters, { page, limit, sortBy, sortOrder });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Leads search completed successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getLeadKpis(req, res, handleResponse) {
  try {
    const period = (req.query.period || 'this_month').toLowerCase();
    const startDate = req.query.start_date;
    const endDate = req.query.end_date;

    if (period === 'custom_date') {
      if (!startDate || !endDate) {
        return handleResponse(
          res,
          constants.HTTP_STATUS.BAD_REQUEST,
          'start_date and end_date are required when period is custom_date (e.g. YYYY-MM-DD or DD/MM/YYYY)',
          null
        );
      }
    }

    const data = await leadService.getKpi(period, startDate, endDate);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead KPIs retrieved successfully', data);
  } catch (err) {
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getLeadActivities(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const lead = await leadService.getById(leadId);
    if (!lead) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    const dateGroups = await leadService.getActivitiesForSection(leadId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Activities retrieved successfully', {
      dateGroups,
    });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function createLead(req, res, handleResponse) {
  try {
    const errors = leadValidation.validateCreateLead(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const assignedToUserId = parseOptionalAssigneeUserId(req.body);
    const payload = {
      first_name: req.body.first_name?.trim(),
      last_name: req.body.last_name?.trim(),
      email: req.body.email?.trim(),
      phone: req.body.phone?.trim(),
      phone_country_code: req.body.phone_country_code ?? req.body.phoneCountryCode ?? '+353',
      company_name: req.body.company_name?.trim(),
      source: req.body.source?.trim(),
      form_source: req.body.form_source?.trim(),
      // enquiryType deprecated in favor of service mappings
      source_website: req.body.source_website?.trim(),
      decision_timeframe: req.body.decision_timeframe?.trim(),
      description: req.body.description?.trim(),
      department_id: req.body.department_id,
      assigned_to_user_id: assignedToUserId,
      assigned_by_user_id: req.user?.userId ?? null,
      created_by_user_id: req.user?.userId ?? null,
      lead_status: req.body.lead_status?.trim(),
      // New optional multi-select fields: arrays of dropdown option ids
      service_category_ids: req.body.service_category_ids ?? req.body.serviceCategoryIds ?? null,
      service_type_ids: req.body.service_type_ids ?? req.body.serviceTypeIds ?? null,
      sub_service_ids: req.body.sub_service_ids ?? req.body.subServiceIds ?? null,
    };
    const lead = await leadService.createManual(payload);
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Lead created successfully', lead);
  } catch (err) {
    if (err.statusCode === 409) {
      return handleResponse(res, constants.HTTP_STATUS.CONFLICT, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function updateLead(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateUpdateLead(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const payload = {};
    const b = req.body;
    if (b.first_name !== undefined || b.firstName !== undefined)
      payload.first_name = (b.firstName ?? b.first_name)?.trim();
    if (b.last_name !== undefined || b.lastName !== undefined)
      payload.last_name = (b.lastName ?? b.last_name)?.trim();
    if (b.email !== undefined) payload.email = b.email?.trim();
    if (b.phone !== undefined) payload.phone = b.phone?.trim();
    if (b.phone_country_code !== undefined || b.phoneCountryCode !== undefined) {
      payload.phone_country_code = b.phone_country_code ?? b.phoneCountryCode;
    }
    if (b.company_name !== undefined || b.companyName !== undefined)
      payload.company_name = (b.companyName ?? b.company_name)?.trim();
    if (b.source !== undefined) payload.source = b.source?.trim();
    if (b.form_source !== undefined || b.formSource !== undefined)
      payload.form_source = (b.formSource ?? b.form_source)?.trim();
    if (b.enquiry_type !== undefined || b.enquiryType !== undefined)
      payload.enquiry_type = (b.enquiryType ?? b.enquiry_type)?.trim();
    if (b.source_website !== undefined || b.sourceWebsite !== undefined)
      payload.source_website = (b.sourceWebsite ?? b.source_website)?.trim();
    if (b.decision_timeframe !== undefined || b.decisionTimeframe !== undefined)
      payload.decision_timeframe = (b.decisionTimeframe ?? b.decision_timeframe)?.trim();
    if (b.description !== undefined) payload.description = b.description?.trim();
    if (b.department_id !== undefined || b.departmentId !== undefined)
      payload.department_id =
        b.department_id ?? b.departmentId ?? b.department_id ?? b.departmentId;
    if (b.assigned_to_user_id !== undefined || b.assignedToUserId !== undefined) {
      payload.assigned_to_user_id = b.assignedToUserId ?? b.assigned_to_user_id;
      payload.assigned_by_user_id = req.user?.userId ?? null;
    }
    if (b.lead_status !== undefined || b.leadStatus !== undefined)
      payload.lead_status = (b.leadStatus ?? b.lead_status)?.trim();
    if (b.status !== undefined) payload.status = b.status?.trim();
    // Optional multi-select updates: arrays of dropdown option ids
    if (b.service_category_ids !== undefined || b.serviceCategoryIds !== undefined) {
      payload.service_category_ids = b.service_category_ids ?? b.serviceCategoryIds;
    }
    if (b.service_type_ids !== undefined || b.serviceTypeIds !== undefined) {
      payload.service_type_ids = b.service_type_ids ?? b.serviceTypeIds;
    }
    if (b.sub_service_ids !== undefined || b.subServiceIds !== undefined) {
      payload.sub_service_ids = b.sub_service_ids ?? b.subServiceIds;
    }
    if (Object.keys(payload).length === 0) {
      const lead = await leadService.getById(leadId);
      if (!lead) {
        return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
      }
      return handleResponse(res, constants.HTTP_STATUS.OK, 'Lead retrieved successfully', lead);
    }
    const userId = req.user?.userId ?? null;
    const lead = await leadService.update(leadId, payload, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead updated successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getBrochureFiles(req, res, handleResponse) {
  try {
    const files = await brochureFilesService.listBrochureFiles();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Brochure files retrieved successfully', files);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getOnboardingFiles(req, res, handleResponse) {
  try {
    const files = await brochureFilesService.listOnboardingFiles();
    handleResponse(res, constants.HTTP_STATUS.OK, 'Onboarding files retrieved successfully', files);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function updateLeadStatusHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateUpdateLeadStatus(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const status = String(req.body.status).trim();
    const userId = req.user?.userId ?? null;
    if (status === 'Converted') {
      await leadService.validateConvertLeadToOrderPrerequisites(leadId);
    }
    const lead = await leadService.updateLeadStatus(leadId, status, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead status updated successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function rateLead(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateRateLead(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const rating = String(req.body.rating).trim().toUpperCase();
    const userId = req.user?.userId ?? null;
    const lead = await leadService.updateLeadRating(leadId, rating, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead rating updated successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function reassignLead(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateReassignLead(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const departmentId = parseOptionalId(req.body.department_id ?? req.body.departmentId);
    const assignedToUserId = parseOptionalId(
      req.body.assigned_to_user_id ?? req.body.assignedToUserId
    );
    const assignedByUserId = req.user?.userId ?? null;
    const lead = await leadService.reassignLead(leadId, {
      departmentId,
      assignedToUserId,
      assignedByUserId,
    });
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead reassigned successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getLeadAssignee(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const assignee = await leadService.getAssigneeDetails(leadId);
    if (!assignee) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead assignee retrieved successfully', assignee);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function sendBrochure(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateSendBrochure(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const userId = req.user?.userId ?? null;
    const payload = {
      subject: req.body.subject,
      body: req.body.body,
      brochure_ids: req.body.brochure_ids || [],
      form_id: req.body.form_id ?? req.body.formId,
      formId: req.body.formId ?? req.body.form_id,
      mailbox_id: req.body.mailbox_id ?? req.body.mailboxId,
      formation_type: req.body.formation_type ?? req.body.formationType,
      formationType: req.body.formationType ?? req.body.formation_type,
      form_version: req.body.form_version ?? req.body.formVersion,
      formVersion: req.body.formVersion ?? req.body.form_version,
    };
    const result = await leadService.sendBrochure(leadId, payload, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Brochure sent successfully', {
      sent: result.sent,
      sentBrochureId: result.sentBrochureId,
      sentBrochure: result.sentBrochure,
      ...(result.orderFormRequestId != null
        ? {
            orderFormRequestId: result.orderFormRequestId,
            orderFormRequestExpiresAt: result.orderFormRequestExpiresAt,
            formationType: result.formationType,
            formIds: result.formIds,
            links: result.links,
          }
        : {}),
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === 401) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function sendPaClientLogin(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const userId = req.user?.userId ?? null;
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const result = await paClientAdmin.sendPaClientLogin(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'PA client login sent successfully', result);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 409 || err.statusCode === 400) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function sendRelianceLetter(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateSendRelianceLetter(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const userId = req.user?.userId ?? null;
    const payload = {
      subject: req.body.subject,
      body: req.body.body,
      onboarding_form_id: req.body.onboarding_form_id ?? req.body.onboardingFormId,
      reliance_letter_id: req.body.reliance_letter_id ?? req.body.relianceLetterId,
      mailbox_id: req.body.mailbox_id ?? req.body.mailboxId,
    };
    const result = await leadService.sendRelianceLetter(leadId, payload, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'PA onboarding email sent successfully', {
      sent: result.sent,
      sentRelianceLetterId: result.sentRelianceLetterId,
      sentRelianceLetter: result.sentRelianceLetter,
      orderFormRequestId: result.orderFormRequestId,
      tokenizedApplicationUrl: result.tokenizedApplicationUrl,
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === 401) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function sendOrderForm(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = orderFormRequestValidation.validateSendOrderFormRequest(req.body || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const userId = req.user?.userId ?? null;
    const result = await orderFormRequestService.createAndSendOrderFormRequest(
      leadId,
      req.body,
      userId,
      { resend: false }
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order form sent successfully', result);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === 401) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getOrderFormSummary(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    let resolved;
    try {
      resolved = resolveLeadOrderFormQueryParams(req);
    } catch (e) {
      if (e.statusCode === 400) {
        return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, e.message, null);
      }
      throw e;
    }
    const data = await orderFormRequestService.getLeadOrderFormSummary(leadId, resolved.formationType, {
      standaloneOngoingServiceType: resolved.standaloneOngoingServiceType,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order form summary retrieved successfully',
      data
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function updateOrderFormRevision(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    let resolved;
    try {
      resolved = resolveLeadOrderFormQueryParams(req);
    } catch (e) {
      if (e.statusCode === 400) {
        return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, e.message, null);
      }
      throw e;
    }
    const userId = req.user?.userId ?? null;
    const data = await orderFormRequestService.updateOrderFormRevisionForLead(
      leadId,
      req.body || {},
      userId,
      resolved.formationType,
      { standaloneOngoingServiceType: resolved.standaloneOngoingServiceType }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order form revision saved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    if (err.statusCode === 409) {
      return handleResponse(res, constants.HTTP_STATUS.CONFLICT, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getOrderFormRevisionHistory(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const data = await orderFormRequestService.getLeadOrderFormRevisionHistory(leadId, req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order form revision history retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function convertLeadToOrder(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.convertLeadToOrder(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Converted to Order Successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function doNotContact(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateDoNotContact(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const userId = req.user?.userId ?? null;
    const payload = { reason: req.body.reason?.trim() ?? '', confirm: req.body.confirm === true };
    const lead = await leadService.setDoNotContact(leadId, payload, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Do not contact applied successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function closeLeadHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.closeLead(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead closed (archived) successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function markLeadLostHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const errors = leadValidation.validateLeadLost(req.body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const userId = req.user?.userId ?? null;
    const payload = {
      lost_reason: req.body.lost_reason?.trim() ?? '',
      note: req.body.note != null ? String(req.body.note).trim() : undefined,
      do_not_contact: req.body.do_not_contact === true || req.body.do_not_contact === 'true',
    };
    const lead = await leadService.markLeadLost(leadId, payload, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead marked as lost successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function revertDoNotContactHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.revertDoNotContact(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Do not contact reverted successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function revertCloseLeadHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.revertCloseLead(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead restored from closed successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function revertLeadLostHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.revertLeadLost(leadId, userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead lost reverted successfully', lead);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function markStandardClientHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const userId = req.user?.userId ?? null;
    const lead = await leadService.markStandardClient(leadId, userId);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Lead marked as Standard Client successfully',
      lead
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getLeadStatusFlagsHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');

    const statusFlags = await leadService.getLeadStatusFlags(leadId);
    if (!statusFlags) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Lead status flags retrieved successfully',
      statusFlags
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getLeadOrderFormEmailPreviewHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const errors = leadValidation.validateLeadOrderFormEmailPreviewQuery(req.query || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const formIds = leadValidation.parseOrderFormIdsFromQuery(req.query || {});
    const data = await leadService.getLeadOrderFormEmailPreview(leadId, formIds);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Lead order form email preview retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getLeadPaOnboardingEmailPreviewHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const errors = leadValidation.validateLeadPaOnboardingEmailPreviewQuery(req.query || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const onboardingFormId = req.query.onboarding_form_id ?? req.query.onboardingFormId;
    const relianceLetterId = req.query.reliance_letter_id ?? req.query.relianceLetterId;
    const data = await leadService.getLeadPaOnboardingEmailPreview(leadId, {
      onboardingFormId,
      relianceLetterId,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'PA onboarding email preview retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

async function getLeadBrochureEmailPreviewHandler(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const brochureIds = leadValidation.parseBrochureIdsFromQuery(req.query || {});
    const formIds = leadValidation.parseOrderFormIdsFromQuery(req.query || {});
    const data = await leadService.getLeadBrochureEmailPreview(leadId, brochureIds, formIds);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Lead brochure email preview retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    sendError(res, handleResponse, err);
  }
}

module.exports = {
  getLeadById,
  listLeads,
  searchLeads,
  getLeadKpis,
  getLeadActivities,
  createLead,
  updateLead,
  updateLeadStatusHandler,
  getBrochureFiles,
  getOnboardingFiles,
  rateLead,
  reassignLead,
  getLeadAssignee,
  sendBrochure,
  sendRelianceLetter,
  sendPaClientLogin,
  sendOrderForm,
  getOrderFormSummary,
  updateOrderFormRevision,
  getOrderFormRevisionHistory,
  convertLeadToOrder,
  doNotContact,
  closeLeadHandler,
  markLeadLostHandler,
  revertDoNotContactHandler,
  revertCloseLeadHandler,
  revertLeadLostHandler,
  markStandardClientHandler,
  getLeadStatusFlagsHandler,
  getLeadOrderFormEmailPreviewHandler,
  getLeadPaOnboardingEmailPreviewHandler,
  getLeadBrochureEmailPreviewHandler,
};
