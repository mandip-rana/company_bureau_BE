const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const orderService = require('./order.service');
const vsoOrderReviewService = require('./voluntary-strike-off-order-review.service');
const ipnApplicationService = require('./ipn-application.service');
const section137BondService = require('./section-137-bond.service');
const readymadeCompanyService = require('../readymade-companies/readymade-company.service');
const formationComplianceReminderService = require('./formation-compliance-reminder.service');
const recurringServicesService = require('../recurring-services/recurring-services.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  handleResponse(res, status, err.message || 'Internal server error', null);
}

function parseBooleanLike(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(s)) return true;
    if (['false', '0', 'no', 'n'].includes(s)) return false;
  }
  return fallback;
}

async function listOrders(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100);
    const filters = {
      clientId: req.query.client_id ? parseOptionalId(req.query.client_id) : undefined,
      status: req.query.status,
    };
    const data = await orderService.list(filters, { page, limit });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Orders retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function searchOrders(req, res) {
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
    const rawFilters = {
      orderType: req.query.order_type ?? req.query.orderType,
      status: req.query.status,
      assignedTo: req.query.assignedTo ?? req.query.assigned_to,
    };
    const data = await orderService.search(q, rawFilters, { page, limit, sortBy, sortOrder });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Orders search completed successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function transferOrderToClient(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const toClientId = Number(req.body.client_id ?? req.body.clientId ?? req.body.to_client_id);
    if (!toClientId || !isValidId(toClientId)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'client_id is required and must be numeric (transfer target)',
        null
      );
    }
    const userId = req.user?.userId ?? null;
    const note = req.body.note != null ? String(req.body.note) : undefined;
    const data = await orderService.transferOrderToClient(orderId, toClientId, userId, { note });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order transferred successfully', data);
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 400) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    return sendError(res, err);
  }
}

async function getOrderWithClientById(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const data = await orderService.getByIdWithClient(orderId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order and client retrieved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 400) {
      return handleResponse(res, err.statusCode, err.message, null);
    }
    return sendError(res, err);
  }
}

async function getOrderById(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const order = await orderService.getById(orderId);
    if (!order) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Order not found', null);
    }
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order retrieved successfully', order);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listOrdersByClient(req, res) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');

    const orders = await orderService.listByClientId(clientId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Client orders retrieved successfully',
      orders
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function listOrderServices(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const data = await orderService.getServices(orderId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order services retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function addOrderServices(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const subServiceIds = body.sub_service_ids ?? body.subServiceIds;
    if (!Array.isArray(subServiceIds) || subServiceIds.length === 0) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'sub_service_ids must be a non-empty array',
        null
      );
    }

    const userId = req.user?.userId ?? null;
    const data = await orderService.addServicesToOrder(orderId, subServiceIds, userId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Services added to order successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOrderAmlSummary(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const data = await orderService.getOrderAmlSummary(orderId, {
      syncIdvQuery: req.query.sync_idv,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order AML summary retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function listAvailableSubServicesForOrder(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const data = await orderService.listAvailableSubServicesForOrder(orderId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Available sub-services retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getFormationComplianceReminderEligibility(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const data = await formationComplianceReminderService.getEligibilityByOrderId(orderId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Formation compliance reminder eligibility retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function scheduleFormationComplianceReminders(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const userId = req.user?.userId ?? null;
    const data = await formationComplianceReminderService.scheduleRemindersForOrder(
      orderId,
      req.body,
      userId
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Formation compliance reminders scheduled successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOrderServiceStages(req, res) {
  try {
    const serviceId = parseRouteId(req.params.service_id, 'service_id');

    const data = await orderService.getServiceStages(serviceId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Service stages retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function assignOrderService(req, res) {
  try {
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const assignedToUserId = parseOptionalId(
      req.body.assigned_to_user_id ?? req.body.assignedToUserId
    );
    if (!assignedToUserId) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'assigned_to_user_id is required and must be a valid UUID',
        null
      );
    }

    const userId = req.user?.userId ?? null;
    const notifyAgent = parseBooleanLike(req.body.notify_agent ?? req.body.notifyAgent, false);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const data = await orderService.assignService(serviceId, assignedToUserId, userId, {
      notifyAgent,
      department_id: body.department_id,
      departmentId: body.departmentId,
      team_id: body.team_id,
      teamId: body.teamId,
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Service assigned successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function updateOrderServiceStageStatus(req, res) {
  try {
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    const status = String(req.body?.status ?? '')
      .trim()
      .toLowerCase();
    if (status !== 'active') {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Only status "active" is supported for this endpoint',
        null
      );
    }
    const userId = req.user?.userId ?? null;
    const data = await orderService.activateOrderServiceStage(serviceId, stageId, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Stage status updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function applyOrderStageAction(req, res) {
  try {
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    const action = String(req.body.action || '')
      .trim()
      .toLowerCase();
    if (!action) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'action is required', null);
    }
    const note = req.body.note != null ? String(req.body.note) : null;
    const userId = req.user?.userId ?? null;
    const data = await orderService.applyStageAction(
      serviceId,
      stageId,
      action,
      note,
      req.body.metadata ?? null,
      userId
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Stage action applied successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOrderActivity(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const data = await orderService.getOrderActivity(orderId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order activity retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/** Same response shape as GET /clients/:client_id/activities (dateGroups). */
async function getOrderActivities(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');

    const dateGroups = await orderService.getOrderActivitiesForSection(orderId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Activities retrieved successfully', {
      dateGroups,
    });
  } catch (err) {
    if (err.statusCode === 404) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    return sendError(res, err);
  }
}

async function patchOrderServiceCompanyIncorporation(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.updateOrderServiceCompanyIncorporation(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Company incorporation details updated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOrderServiceRecurringService(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await recurringServicesService.getRecurringServiceByOrderServiceId(orderId, serviceId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Recurring service retrieved successfully', data);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    return sendError(res, err);
  }
}

async function patchOrderServiceRecurringService(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await recurringServicesService.updateRecurringServiceByOrderServiceId(
      orderId,
      serviceId,
      req.body || {},
      req.user?.userId ?? null
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Recurring service updated successfully', data);
  } catch (err) {
    if (err.statusCode === constants.HTTP_STATUS.NOT_FOUND) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, err.message, null);
    }
    if (err.statusCode === constants.HTTP_STATUS.BAD_REQUEST) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, err.message, null);
    }
    return sendError(res, err);
  }
}

async function patchComplianceFeeServiceCost(req, res) {
  try {
    const orderId = parseInt(req.params.order_id, 10);
    const serviceId = parseInt(req.params.service_id, 10);
    if (Number.isNaN(orderId) || Number.isNaN(serviceId)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid order_id or service_id',
        null
      );
    }
    const data = await orderService.updateComplianceFeeServiceCost(
      orderId,
      serviceId,
      req.body
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Compliance Fee service cost updated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function patchOrderServiceIpn(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.updateOrderServiceIpn(orderId, serviceId, req.body);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'IPN updated successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveSection137BondDates(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await section137BondService.saveSection137BondDates(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Section 137 Bond dates saved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getSection137BondApplicationFormSentEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const clientNameOverride =
      req.query.client_name != null && String(req.query.client_name).trim()
        ? String(req.query.client_name).trim()
        : req.query.clientName != null && String(req.query.clientName).trim()
          ? String(req.query.clientName).trim()
          : null;
    const data = await section137BondService.getSection137BondApplicationFormSentEmailPreview(
      orderId,
      serviceId,
      { clientNameOverride, query: req.query || {} }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Section 137 Bond application form sent email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getSection137BondAvivaLodgedEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const clientNameOverride =
      req.query.client_name != null && String(req.query.client_name).trim()
        ? String(req.query.client_name).trim()
        : req.query.clientName != null && String(req.query.clientName).trim()
          ? String(req.query.clientName).trim()
          : null;
    const data = await section137BondService.getSection137BondAvivaLodgedEmailPreview(
      orderId,
      serviceId,
      { clientNameOverride }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Section 137 Bond Aviva lodged email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function submitOrderServiceArd(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.submitOrderServiceArd(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Annual Return Date saved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function patchOrderServicePortfolioIsPaid(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.updateOrderServicePortfolioIsPaid(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Portfolio payment status updated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getVoluntaryStrikeOffOrderReview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.getVoluntaryStrikeOffOrderReview(orderId, serviceId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Voluntary Strike Off order review loaded',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function patchVoluntaryStrikeOffAnnualReturnReview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.updateVoluntaryStrikeOffAnnualReturnReview(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Annual return review updated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function confirmVoluntaryStrikeOffInvoiceStatusReview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.confirmVoluntaryStrikeOffInvoiceStatusReview(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Invoice status review confirmed successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveIpnApplicationVifCroSubmissionDate(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await ipnApplicationService.saveIpnApplicationVifCroSubmissionDate(
      orderId,
      serviceId,
      req.body
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'VIF CRO submission date saved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveIpnApplicationIpnNumber(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await ipnApplicationService.saveIpnApplicationIpnNumber(
      orderId,
      serviceId,
      req.body
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'IPN number saved successfully',
      data
    );
  } catch (err) {
    if (err.code === 'IPN_ALREADY_EXISTS' && err.data) {
      return handleResponse(res, err.statusCode || constants.HTTP_STATUS.CONFLICT, err.message, err.data);
    }
    return sendError(res, err);
  }
}

async function saveVoluntaryStrikeOffLonoDate(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.saveVoluntaryStrikeOffLonoDate(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Date of Issue of Letter of No Objection saved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function saveVoluntaryStrikeOffNewspaperDate(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.saveVoluntaryStrikeOffNewspaperDate(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Newspaper publication date saved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function completeVoluntaryStrikeOffOrderReview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await vsoOrderReviewService.completeVoluntaryStrikeOffOrderReview(
      orderId,
      serviceId,
      req.body,
      req.user?.userId ?? null
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Voluntary Strike Off order review completed',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function patchOrderServiceAssignedShelfDirector(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.assignOrderServiceShelfDirector(orderId, serviceId, req.body);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      data.unchanged ? 'Shelf director already assigned to this service' : 'Shelf director assigned successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function patchOrderServiceShelfDirectorUnassign(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.releaseOrderServiceShelfDirector(orderId, serviceId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Shelf director unassigned successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getIncorporationAdditionalInfoEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const data = await orderService.getIncorporationAdditionalInfoEmailPreview(
      orderId,
      serviceId,
      override
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Incorporation additional information email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOngoingMissingInfoEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const data = await orderService.getOngoingMissingInfoEmailPreview(orderId, serviceId, override);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Ongoing missing information email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getIncorporationCroReturnEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const returnReason =
      req.query.return_reason != null && String(req.query.return_reason).trim()
        ? String(req.query.return_reason).trim()
        : req.query.returnReason != null && String(req.query.returnReason).trim()
          ? String(req.query.returnReason).trim()
          : '';
    const data = await orderService.getIncorporationCroReturnEmailPreview(
      orderId,
      serviceId,
      override,
      returnReason
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Incorporation CRO return email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOngoingReturnEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const returnReason =
      req.query.return_reason != null && String(req.query.return_reason).trim()
        ? String(req.query.return_reason).trim()
        : req.query.returnReason != null && String(req.query.returnReason).trim()
          ? String(req.query.returnReason).trim()
          : '';
    const data = await orderService.getOngoingReturnEmailPreview(
      orderId,
      serviceId,
      override,
      returnReason
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Ongoing return email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getCompanySealOrderEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const companyNameOverride =
      req.query.company_name != null && String(req.query.company_name).trim()
        ? String(req.query.company_name).trim()
        : req.query.companyName != null && String(req.query.companyName).trim()
          ? String(req.query.companyName).trim()
          : null;
    const data = await orderService.getCompanySealOrderEmailPreview(
      orderId,
      serviceId,
      companyNameOverride
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Company seal order email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getSignDocsSentToClientEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.getSignDocsSentToClientEmailPreview(orderId, serviceId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Sign docs sent-to-client email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOngoingSignDocsSentToClientEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.getOngoingSignDocsSentToClientEmailPreview(
      orderId,
      serviceId
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Ongoing sign docs sent-to-client email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffSignDocsSentToClientEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.getAdditionalOneOffSignDocsSentToClientEmailPreview(
      orderId,
      serviceId
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off sign docs sent-to-client email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffSubmittedToCroEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const data = await orderService.getAdditionalOneOffSubmittedToCroEmailPreview(
      orderId,
      serviceId
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off submitted-to-CRO email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffRegisteredEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const clientNameOverride =
      req.query.client_name != null && String(req.query.client_name).trim()
        ? String(req.query.client_name).trim()
        : req.query.clientName != null && String(req.query.clientName).trim()
          ? String(req.query.clientName).trim()
          : null;
    const data = await orderService.getAdditionalOneOffRegisteredEmailPreview(
      orderId,
      serviceId,
      clientNameOverride
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off registered email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffMissingInfoEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const data = await orderService.getAdditionalOneOffMissingInfoEmailPreview(
      orderId,
      serviceId,
      override
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off missing information email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffReturnEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const returnReason =
      req.query.return_reason != null && String(req.query.return_reason).trim()
        ? String(req.query.return_reason).trim()
        : req.query.returnReason != null && String(req.query.returnReason).trim()
          ? String(req.query.returnReason).trim()
          : '';
    const userId = req.user?.userId ?? null;
    const stageIdHint =
      req.query.stage_id != null && String(req.query.stage_id).trim()
        ? String(req.query.stage_id).trim()
        : req.query.stageId != null && String(req.query.stageId).trim()
          ? String(req.query.stageId).trim()
          : null;
    const stageKeyHint =
      req.query.stage_key != null && String(req.query.stage_key).trim()
        ? String(req.query.stage_key).trim()
        : req.query.stageKey != null && String(req.query.stageKey).trim()
          ? String(req.query.stageKey).trim()
          : null;
    const data = await orderService.getAdditionalOneOffReturnEmailPreview(
      orderId,
      serviceId,
      override,
      returnReason,
      userId,
      { stageId: stageIdHint, stageKey: stageKeyHint }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off return email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getIpnApplicationVifFormSentEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const clientNameOverride =
      req.query.client_name != null && String(req.query.client_name).trim()
        ? String(req.query.client_name).trim()
        : req.query.clientName != null && String(req.query.clientName).trim()
          ? String(req.query.clientName).trim()
          : null;
    const data = await orderService.getIpnApplicationVifFormSentEmailPreview(
      orderId,
      serviceId,
      clientNameOverride
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'IPN Application VIF form sent email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffAccountsPendingEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const clientNameOverride =
      req.query.client_name != null && String(req.query.client_name).trim()
        ? String(req.query.client_name).trim()
        : req.query.clientName != null && String(req.query.clientName).trim()
          ? String(req.query.clientName).trim()
          : null;
    const companyNameOverride =
      req.query.company_name != null && String(req.query.company_name).trim()
        ? String(req.query.company_name).trim()
        : req.query.companyName != null && String(req.query.companyName).trim()
          ? String(req.query.companyName).trim()
          : null;
    const accountsPathwayOverride =
      req.query.accounts_pathway != null && String(req.query.accounts_pathway).trim()
        ? String(req.query.accounts_pathway).trim()
        : req.query.accountsPathway != null && String(req.query.accountsPathway).trim()
          ? String(req.query.accountsPathway).trim()
          : null;
    const data = await orderService.getAdditionalOneOffAccountsPendingEmailPreview(
      orderId,
      serviceId,
      {
        clientNameOverride,
        companyNameOverride,
        accountsPathwayOverride,
        abQuestionnaireUrlOverride:
          req.query.ab_questionnaire_url ?? req.query.abQuestionnaireUrl ?? null,
        auditedDormantQuestionnaireUrlOverride:
          req.query.audited_dormant_questionnaire_url ??
          req.query.auditedDormantQuestionnaireUrl ??
          null,
        accountsUploadUrlOverride:
          req.query.accounts_upload_url ?? req.query.accountsUploadUrl ?? null,
      }
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off accounts pending email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAdditionalOneOffLateFeeLinkEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const firstNameOverride =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const companyNameOverride =
      req.query.company_name != null && String(req.query.company_name).trim()
        ? String(req.query.company_name).trim()
        : req.query.companyName != null && String(req.query.companyName).trim()
          ? String(req.query.companyName).trim()
          : null;
    const latePaymentLinkOverride =
      req.query.late_payment_link != null && String(req.query.late_payment_link).trim()
        ? String(req.query.late_payment_link).trim()
        : req.query.latePaymentLink != null && String(req.query.latePaymentLink).trim()
          ? String(req.query.latePaymentLink).trim()
          : req.query.payment_link != null && String(req.query.payment_link).trim()
            ? String(req.query.payment_link).trim()
            : req.query.paymentLink != null && String(req.query.paymentLink).trim()
              ? String(req.query.paymentLink).trim()
              : null;
    const userId = req.user?.userId ?? null;
    const data = await orderService.getAdditionalOneOffLateFeeLinkEmailPreview(
      orderId,
      serviceId,
      firstNameOverride,
      companyNameOverride,
      latePaymentLinkOverride,
      userId
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Additional one-off late fee link email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getAutoTasksByOrderServiceStage(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    const data = await orderService.getAutoTasksByOrderServiceStage(orderId, serviceId, stageId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Auto tasks retrieved successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getComplianceFeeDocsInvoiceEmailPreview(req, res) {
  try {
    const orderId = parseInt(req.params.order_id, 10);
    const serviceId = parseInt(req.params.service_id, 10);
    if (Number.isNaN(orderId) || Number.isNaN(serviceId)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid order_id or service_id',
        null
      );
    }
    const firstNameOverride =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const paymentUrlOverride =
      req.query.payment_url != null && String(req.query.payment_url).trim()
        ? String(req.query.payment_url).trim()
        : req.query.payment_link != null && String(req.query.payment_link).trim()
          ? String(req.query.payment_link).trim()
          : null;
    const data = await orderService.getComplianceFeeDocsInvoiceEmailPreview(
      orderId,
      serviceId,
      firstNameOverride,
      paymentUrlOverride
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Compliance Fee docs and invoice email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getPdfPackSentEmailPreview(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const override =
      req.query.first_name != null && String(req.query.first_name).trim()
        ? String(req.query.first_name).trim()
        : req.query.firstName != null && String(req.query.firstName).trim()
          ? String(req.query.firstName).trim()
          : null;
    const data = await orderService.getPdfPackSentEmailPreview(orderId, serviceId, override);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'PDF pack sent email preview generated successfully',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

/**
 * POST .../orders/:order_id/services/:service_id/readymade-company/confirm-sold
 * Body: { company_id } — marks inventory SOLD; readymade_formation or express_formation line; history rows recorded.
 */
async function confirmReadymadeCompanySoldForOrder(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const companyId = normalizeId(req.body?.company_id ?? req.body?.companyId);
    if (!companyId || !isValidId(companyId)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'company_id is required in the body and must be a valid id',
        null
      );
    }
    const performedByUserId =
      req.user?.userId != null && Number.isFinite(Number(req.user.userId))
        ? Number(req.user.userId)
        : null;
    const data = await readymadeCompanyService.confirmSelectionSoldForOrder({
      companyId,
      orderId,
      orderServiceId: serviceId,
      performedByUserId,
    });
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Readymade inventory marked as sold for this order (readymade or express formation)',
      data
    );
  } catch (err) {
    return sendError(res, err);
  }
}

async function getOrderKpis(req, res) {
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
    const data = await orderService.getOrderKpis(period, startDate, endDate);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Order KPIs retrieved successfully', data);
  } catch (err) {
    return sendError(res, err);
  }
}

module.exports = {
  listOrders,
  searchOrders,
  transferOrderToClient,
  getOrderWithClientById,
  getOrderById,
  listOrdersByClient,
  listOrderServices,
  addOrderServices,
  listAvailableSubServicesForOrder,
  getOrderAmlSummary,
  getFormationComplianceReminderEligibility,
  scheduleFormationComplianceReminders,
  getOrderServiceStages,
  assignOrderService,
  updateOrderServiceStageStatus,
  applyOrderStageAction,
  getOrderActivity,
  getOrderActivities,
  getOrderKpis,
  confirmReadymadeCompanySoldForOrder,
  getIncorporationAdditionalInfoEmailPreview,
  getOngoingMissingInfoEmailPreview,
  getIncorporationCroReturnEmailPreview,
  getOngoingReturnEmailPreview,
  getCompanySealOrderEmailPreview,
  getSignDocsSentToClientEmailPreview,
  getOngoingSignDocsSentToClientEmailPreview,
  getAdditionalOneOffSignDocsSentToClientEmailPreview,
  getAdditionalOneOffSubmittedToCroEmailPreview,
  getAdditionalOneOffRegisteredEmailPreview,
  getAdditionalOneOffMissingInfoEmailPreview,
  getAdditionalOneOffReturnEmailPreview,
  getAdditionalOneOffLateFeeLinkEmailPreview,
  getAdditionalOneOffAccountsPendingEmailPreview,
  getIpnApplicationVifFormSentEmailPreview,
  getAutoTasksByOrderServiceStage,
  getComplianceFeeDocsInvoiceEmailPreview,
  getPdfPackSentEmailPreview,
  patchOrderServiceCompanyIncorporation,
  getOrderServiceRecurringService,
  patchOrderServiceRecurringService,
  patchComplianceFeeServiceCost,
  patchOrderServiceIpn,
  saveSection137BondDates,
  getSection137BondApplicationFormSentEmailPreview,
  getSection137BondAvivaLodgedEmailPreview,
  submitOrderServiceArd,
  patchOrderServicePortfolioIsPaid,
  getVoluntaryStrikeOffOrderReview,
  patchVoluntaryStrikeOffAnnualReturnReview,
  confirmVoluntaryStrikeOffInvoiceStatusReview,
  completeVoluntaryStrikeOffOrderReview,
  saveIpnApplicationVifCroSubmissionDate,
  saveIpnApplicationIpnNumber,
  saveVoluntaryStrikeOffLonoDate,
  saveVoluntaryStrikeOffNewspaperDate,
  patchOrderServiceAssignedShelfDirector,
  patchOrderServiceShelfDirectorUnassign,
};
