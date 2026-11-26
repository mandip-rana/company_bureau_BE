const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const clientService = require('./client.service');
const clientOrderFormRequestService = require('./client-order-form-request.service');
const validation = require('./client.validation');
const amlOrchestration = require('../aml/aml-orchestration.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

async function createManualClient(req, res) {
  try {
    const errors = validation.validateCreateClient(req.body || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const data = await clientService.createManual(req.body, {
      performedByUserId: req.user?.userId ?? null,
    });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Client created successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getClientById(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const data = await clientService.getById(clientId);
    if (!data) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Client retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listClients(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const data = await clientService.list({ page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Clients retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function searchClients(req, res) {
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
    let isActive;
    if (req.query.isActive !== undefined) {
      const v = String(req.query.isActive).toLowerCase();
      if (v === 'true' || v === '1') isActive = true;
      else if (v === 'false' || v === '0') isActive = false;
    }
    const filters = {
      source: req.query.source,
      clientType: req.query.client_type ?? req.query.clientType,
      isActive,
    };
    const data = await clientService.search(q, filters, { page, limit, sortBy, sortOrder });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Clients search completed successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function searchClientsCompact(req, res) {
  try {
    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const data = await clientService.searchCompact(q, { page, limit });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Clients compact search completed successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * Preview unified AML onboarding email: query flags aml, asm, vif, corp, rel (or legacy long names).
 * Response message_body is full HTML for rendering in UI.
 */
async function previewManualAmlOnboardingEmail(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const row = await clientService.getById(clientId);
    if (!row) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    const data = await amlOrchestration.previewManualAmlOnboardingEmail(clientId, req.query || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'AML onboarding email preview ready', data);
  } catch (err) {
    return sendError(res, err);
  }
}

/** Send AML onboarding email via delegated Outlook (mailbox_id) + persist client email thread. */
async function sendManualAmlOnboardingEmail(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const row = await clientService.getById(clientId);
    if (!row) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const data = await amlOrchestration.sendManualAmlOnboardingEmail(
      clientId,
      body,
      req.user?.userId ?? null
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'AML onboarding email sent', data);
  } catch (err) {
    return sendError(res, err);
  }
}

/** Pull latest IDV session rows from AML HQ (GET client + parties), then return updated AML summary. */
async function refreshClientAmlIdv(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const payload = await amlOrchestration.refreshAmlIdvFromRemoteAndSummarize(clientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'AML IDV status refreshed from AML HQ', {
      syncFromAmlHq: payload.sync,
      ...payload.summary,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

async function syncClientAml(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const data = await amlOrchestration.ensureAmlProfileForClient(clientId, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Client AML sync completed', data);
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * Manual AML run with diagnostics (preflight, formation snapshot, breakpoints, AML error body).
 * Same orchestration as POST .../aml/sync; response shape is richer for debugging.
 */
async function manualProcessClientAml(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const payload = await amlOrchestration.manualProcessAmlForClient(clientId, req.body || {});
    if (payload.error?.code === 'CLIENT_NOT_FOUND') {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', payload);
    }
    if (payload.success) {
      return handleResponse(res, constants.HTTP_STATUS.OK, 'AML manual process completed', payload);
    }
    const amlTokenConfigError =
      typeof payload.error?.code === 'string' && payload.error.code.startsWith('AML_TOKEN_STORAGE');
    if (
      payload.error?.code === 'AML_CREDENTIALS_MISSING' ||
      payload.error?.code === 'AML_AUTHENTICATION_FAILED' ||
      amlTokenConfigError
    ) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.UNPROCESSABLE_ENTITY,
        'AML manual process blocked by configuration or authentication',
        payload
      );
    }
    return handleResponse(
      res,
      constants.HTTP_STATUS.BAD_GATEWAY,
      'AML manual process failed (see data.error and data.profile)',
      payload
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getClientKpis(req, res) {
  try {
    const period = (req.query.period || 'this_month').toLowerCase();
    const startDate = req.query.start_date;
    const endDate = req.query.end_date;
    if (period === 'custom_date' && (!startDate || !endDate)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'start_date and end_date are required when period is custom_date',
        null
      );
    }
    const data = await clientService.getClientKpi(period, startDate, endDate);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Client KPIs retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getClientActivities(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const row = await clientService.getById(clientId);
    if (!row) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    const dateGroups = await clientService.getActivitiesForSection(clientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Activities retrieved successfully', {
      dateGroups,
    });
  } catch (err) {
    return sendError(res, err);
  }
}

/** Associated leads for client profile (lead code, name, status, source, form, dates, assignee). */
async function getAssociatedLeads(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const data = await clientService.listAssociatedLeads(clientId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Associated leads retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 400) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    return sendError(res, err);
  }
}

async function updateClient(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const errors = validation.resolveUpdateClientValidation(req.body || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const data = await clientService.update(clientId, req.body || {});
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Client updated successfully', data);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === 409) {
      return handleResponse(res, constants.HTTP_STATUS.CONFLICT, err.message, null);
    }
    return sendError(res, err);
  }
}

async function updateRegisteredCompanyName(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const errors = validation.validateRegisteredCompanyName(req.body || {});
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const data = await clientService.updateRegisteredCompanyName(clientId, req.body || {}, {
      performedByUserId: req.user?.userId ?? null,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Registered company name updated successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

async function listRecurringServices(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const data = await clientService.listRecurringServices(clientId, req.query || {});
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Recurring services retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getPaClientDocuments(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const data = await paClientAdmin.listPaDocumentsForCrmClient(clientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'PA documents retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getPaRelianceLetter(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const data = await paClientAdmin.getPaRelianceLetterForCrmClient(clientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Reliance letter retrieved successfully', data);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

async function reviewPaRelianceLetter(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const decision = req.body?.decision ?? req.body?.status;
    const remarks = req.body?.remarks ?? req.body?.review_remarks ?? null;
    const userId = req.user?.userId ?? null;
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const data = await paClientAdmin.reviewPaRelianceLetter(clientId, { decision, remarks }, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Reliance letter reviewed successfully', data);
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 400) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    return sendError(res, err);
  }
}

async function getPaOnboardingForm(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const data = await paClientAdmin.getPaOnboardingFormForCrmClient(clientId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Onboarding form retrieved successfully', data);
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

async function createOrderFormRequest(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const data = await clientOrderFormRequestService.createClientOrderFormRequest(
      clientId,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Order form request created',
      data
    );
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 400 || err.statusCode === 401) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    return sendError(res, err);
  }
}

async function reviewPaOnboardingForm(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const decision = req.body?.decision ?? req.body?.status;
    const remarks = req.body?.remarks ?? req.body?.review_remarks ?? null;
    const userId = req.user?.userId ?? null;
    const paClientAdmin = require('../pa-clients/pa-client-admin.service');
    const data = await paClientAdmin.reviewPaOnboardingForm(clientId, { decision, remarks }, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Onboarding form reviewed successfully', data);
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 400) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    return sendError(res, err);
  }
}

module.exports = {
  createManualClient,
  getClientById,
  listClients,
  searchClients,
  searchClientsCompact,
  getClientKpis,
  previewManualAmlOnboardingEmail,
  sendManualAmlOnboardingEmail,
  refreshClientAmlIdv,
  syncClientAml,
  manualProcessClientAml,
  getClientActivities,
  getAssociatedLeads,
  createOrderFormRequest,
  listRecurringServices,
  getPaClientDocuments,
  getPaRelianceLetter,
  reviewPaRelianceLetter,
  getPaOnboardingForm,
  reviewPaOnboardingForm,
  updateClient,
  updateRegisteredCompanyName,
};
