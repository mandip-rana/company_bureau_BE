const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const logger = require('../../infrastructure/logger/logger');
const emailCampaignService = require('./email-campaign.service');
const leadService = require('../leads/lead.service');
const clientService = require('../clients/client.service');
const orderService = require('../orders/order.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

function parseId(param) {
  try {
    return parseRouteId(param, 'id');
  } catch {
    return null;
  }
}

function getUserId(req) {
  const userId = req.user && req.user.userId;
  return userId != null ? normalizeId(userId) : null;
}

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

function resolveLeadPeriodDateRange(period, startDateParam, endDateParam) {
  const p = String(period || '').toLowerCase().trim() || 'this_month';
  const now = new Date();
  let startDate;
  let endDate;

  if (p === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (p === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (p === 'custom' || p === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      return {
        error:
          'start_date and end_date are required when period=custom (e.g. YYYY-MM-DD or DD/MM/YYYY)',
      };
    }
    if (startDate > endDate) return { error: 'start_date must be before or equal to end_date' };
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    return { error: 'period must be this_month, this_year, or custom' };
  }

  return { startDate, endDate };
}

async function getEntities(req, res) {
  try {
    const data = await emailCampaignService.getEntitiesMetadata();
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Entities retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function createGroup(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const group = await emailCampaignService.createGroup({ createdByUserId: userId, payload: req.body || {} });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Group created successfully', group);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listGroups(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const {
      page,
      limit,
      q,
      search,
      period,
      start_date: startDate,
      startDate: startDateAlt,
      end_date: endDate,
      endDate: endDateAlt,
    } = req.query || {};
    const queryText = q ?? search ?? null;
    const hasSearchFilters =
      queryText != null ||
      period != null ||
      startDate != null ||
      startDateAlt != null ||
      endDate != null ||
      endDateAlt != null;
    const result = hasSearchFilters
      ? await emailCampaignService.searchGroups({
          userId,
          q: queryText,
          period,
          startDate: startDate ?? startDateAlt,
          endDate: endDate ?? endDateAlt,
          page,
          limit,
        })
      : await emailCampaignService.listGroups({ userId, page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Groups retrieved successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateGroupById(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const groupId = parseId(req.params.group_id);
    if (!groupId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid group_id', null);
    const group = await emailCampaignService.updateGroupById({ userId, groupId, payload: req.body || {} });
    if (!group) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Group not found', null);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Group updated successfully', group);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listGroupEntities(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const groupId = parseId(req.params.group_id);
    if (!groupId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid group_id', null);
    const { page, limit } = req.query || {};
    const data = await emailCampaignService.listGroupEntities({ userId, groupId, page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Group entities retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function createCampaignDraft(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const groupId = parseId(req.params.group_id);
    if (!groupId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid group_id', null);
    const draft = await emailCampaignService.createCampaignDraft({ userId, groupId, payload: req.body || {} });
    return handleResponse(res, constants.HTTP_STATUS.CREATED, 'Campaign draft created successfully', draft);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listCampaignsByGroup(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const groupId = parseId(req.params.group_id);
    if (!groupId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid group_id', null);
    const { page, limit } = req.query || {};
    const result = await emailCampaignService.listCampaignsByGroup({ userId, groupId, page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Campaigns retrieved successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getCampaignById(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const campaignId = parseId(req.params.campaign_id);
    if (!campaignId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid campaign_id', null);
    const campaign = await emailCampaignService.getCampaignById({ userId, campaignId });
    if (!campaign) return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Campaign not found', null);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Campaign retrieved successfully', campaign);
  } catch (err) {
    return sendError(res, err);
  }
}

async function sendCampaign(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const campaignId = parseId(req.params.campaign_id);
    if (!campaignId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid campaign_id', null);
    const {
      template_id: templateId,
      templateId: templateIdAlt,
      mailbox_id: mailboxId,
      mailboxId: mailboxIdAlt,
      schedule_at: scheduleAt,
      scheduleAt: scheduleAtAlt,
      subject,
      body,
      html,
      is_html: isHtmlSnake,
      isHtml: isHtmlAlt,
    } = req.body || {};
    const result = await emailCampaignService.scheduleOrSendCampaign({
      userId,
      campaignId,
      templateId: templateId || templateIdAlt,
      mailboxId: mailboxId || mailboxIdAlt,
      scheduleAt: scheduleAt || scheduleAtAlt || null,
      customSubject: subject,
      customBody: body != null ? body : html,
      isHtml: isHtmlAlt !== undefined ? isHtmlAlt : isHtmlSnake,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, result.campaign?.scheduleAt ? 'Campaign scheduled' : 'Campaign queued for sending', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function cancelCampaign(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const campaignId = parseId(req.params.campaign_id);
    if (!campaignId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid campaign_id', null);
    const updated = await emailCampaignService.cancelCampaign({ userId, campaignId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Campaign cancelled successfully', updated);
  } catch (err) {
    return sendError(res, err);
  }
}

async function retryFailedRecipients(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const campaignId = parseId(req.params.campaign_id);
    if (!campaignId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid campaign_id', null);
    const result = await emailCampaignService.retryFailedRecipients({ userId, campaignId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Failed recipients re-queued for sending', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function sendCampaignTest(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const campaignId = parseId(req.params.campaign_id);
    if (!campaignId) return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid campaign_id', null);
    const {
      template_id: templateId,
      templateId: templateIdAlt,
      mailbox_id: mailboxId,
      mailboxId: mailboxIdAlt,
      test_email: testEmail,
      testEmail: testEmailAlt,
      subject,
      body,
      html,
      is_html: isHtmlSnake,
      isHtml: isHtmlAlt,
    } = req.body || {};
    const result = await emailCampaignService.sendCampaignTest({
      userId,
      campaignId,
      templateId: templateId || templateIdAlt,
      mailboxId: mailboxId || mailboxIdAlt,
      testEmail: testEmail || testEmailAlt,
      customSubject: subject,
      customBody: body != null ? body : html,
      isHtml: isHtmlAlt !== undefined ? isHtmlAlt : isHtmlSnake,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Test email sent successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function searchLeads(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const sortBy = req.query.sort_by || 'created_at';
    const sortOrder = req.query.sort_order === 'asc' ? 'ASC' : 'DESC';

    const { startDate, endDate, error } = resolveLeadPeriodDateRange(
      req.query.period,
      req.query.start_date ?? req.query.startDate,
      req.query.end_date ?? req.query.endDate
    );
    if (error) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, error, null);
    }

    const filters = {
      status: req.query.status,
      source: req.query.source,
      dateFrom: startDate,
      dateTo: endDate,
      includeClosed: true,
    };

    const result = await leadService.list(filters, { page, limit, sortBy, sortOrder });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Leads search completed successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

async function searchClients(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const sortBy = req.query.sort_by || 'created_at';
    const sortOrder = req.query.sort_order === 'asc' ? 'ASC' : 'DESC';

    const { startDate, endDate, error } = resolveLeadPeriodDateRange(
      req.query.period,
      req.query.start_date ?? req.query.startDate,
      req.query.end_date ?? req.query.endDate
    );
    if (error) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, error, null);
    }

    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';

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
      dateFrom: startDate,
      dateTo: endDate,
    };

    const result = await clientService.search(q, filters, { page, limit, sortBy, sortOrder });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Clients search completed successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * Public tracking pixel: no auth. Records first open on email_campaign_logs when token matches a sent row.
 */
async function trackOpen(req, res) {
  const pixel = emailCampaignService.getTrackingPixelGifBuffer();
  try {
    const result = await emailCampaignService.tryRecordEmailOpen({
      token: req.params.token,
      userAgent: req.get('user-agent') || '',
    });

    logger.debug('Email campaign open tracked', {
      campaignId: result.campaignId,
      groupId: result.groupId,
      logId: result.logId,
      isProxy: result.isProxy,
      recorded: result.recorded,
      mode: result.mode,
      parseError: result.parseError,
      reason: result.reason,
      dbError: result.dbError,
    });

    res.writeHead(200, {
      'Content-Type': 'image/gif',
      'Content-Length': pixel.length,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    });
    res.end(pixel);
  } catch (err) {
    logger.warn('email campaign track open response error', { message: err.message });
    try {
      res.writeHead(200, {
        'Content-Type': 'image/gif',
        'Content-Length': pixel.length,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      });
      res.end(pixel);
    } catch {
      res.status(200).end();
    }
  }
}

async function searchOrders(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const sortBy = req.query.sort_by || 'created_at';
    const sortOrder = req.query.sort_order === 'asc' ? 'ASC' : 'DESC';

    const { startDate, endDate, error } = resolveLeadPeriodDateRange(
      req.query.period,
      req.query.start_date ?? req.query.startDate,
      req.query.end_date ?? req.query.endDate
    );
    if (error) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, error, null);
    }

    const q =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';

    const clientIdRaw = req.query.client_id ?? req.query.clientId;
    let clientIdFilter;
    if (clientIdRaw !== undefined && clientIdRaw !== null && String(clientIdRaw).trim() !== '') {
      const n = normalizeId(clientIdRaw);
      clientIdFilter = Number.isFinite(n) ? n : undefined;
    }

    const filters = {
      clientId: clientIdFilter,
      status: req.query.status,
      dateFrom: startDate,
      dateTo: endDate,
      searchTerm: q || undefined,
    };

    const result = await orderService.listForEmailCampaignSearch(filters, {
      page,
      limit,
      sortBy,
      sortOrder,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Orders search completed successfully', result);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  getEntities,
  createGroup,
  listGroups,
  updateGroupById,
  listGroupEntities,
  createCampaignDraft,
  listCampaignsByGroup,
  getCampaignById,
  sendCampaign,
  cancelCampaign,
  retryFailedRecipients,
  sendCampaignTest,
  searchLeads,
  searchClients,
  searchOrders,
  trackOpen,
};
