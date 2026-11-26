const constants = require('../../shared/constants');
const logger = require('../../infrastructure/logger/logger');
const { scheduleProcessUnlinkedOrderForm } = require('../../queues/order-form-unlinked.queue');
const orderFormRequestService = require('./order-form-request.service');
const validation = require('./order-form-request.validation');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function extractBearerToken(req) {
  const auth = req.headers?.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m && m[1] ? m[1].trim() : null;
}

function extractSubmitToken(req, body) {
  const payload = body && typeof body === 'object' ? body : {};
  const direct = payload.token;
  if (direct != null && String(direct).trim()) return String(direct).trim();

  const bearer = extractBearerToken(req);
  if (bearer) return bearer;

  const meta = payload.meta_json;
  if (meta && typeof meta === 'object') {
    const metaToken = meta.token ?? meta.order_form_token ?? meta.orderFormToken;
    if (metaToken != null && String(metaToken).trim()) return String(metaToken).trim();
  }

  return '';
}

async function submitOrderForm(req, res) {
  try {
    const body = req.body || {};
    const token = extractSubmitToken(req, body);

    if (token) {
      const errors = validation.validateSubmitPayload(body, token);
      if (errors.length) {
        return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
      }
      let metaJson;
      if (body.meta_json && typeof body.meta_json === 'object') {
        // Gravity often sends `formation_type` at webhook root while fields live in `meta_json`.
        // Previously we dropped top-level formation_type so token submit used DB default (`company`).
        metaJson = { ...body.meta_json };
        if (body.formation_type != null && String(body.formation_type).trim() !== '') {
          metaJson.formation_type = body.formation_type;
        }
      } else {
        metaJson = Object.fromEntries(
          Object.entries(body).filter(([key]) => key !== 'token' && key !== 'form_version')
        );
      }
      const result = await orderFormRequestService.submitOrderForm(
        token,
        metaJson,
        body.form_version
      );
      return handleResponse(
        res,
        constants.HTTP_STATUS.OK,
        'Order form submitted successfully',
        result
      );
    }

    const paOnboardingResult = await orderFormRequestService.trySubmitPaOnboardingWithoutToken(body);
    if (paOnboardingResult?.submitted) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.OK,
        'Onboarding form submitted successfully',
        paOnboardingResult
      );
    }

    const errors = validation.validateUnlinkedSubmitPayload(body);
    if (errors.length) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
    }
    const row = await orderFormRequestService.stageUnlinkedOrderFormSubmission(body);
    await scheduleProcessUnlinkedOrderForm(row.id, logger);
    return handleResponse(
      res,
      constants.HTTP_STATUS.ACCEPTED,
      'Order form accepted for processing',
      {
        unlinkedId: row.id,
        status: row.status,
      }
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

/**
 * Public: Gravity Form reads token from URL and prefills "Your Details" for existing CRM clients.
 * GET /order-forms/prefill?token=...
 */
async function getOrderFormPrefill(req, res) {
  try {
    const token =
      String(req.query?.token || '').trim() ||
      extractBearerToken(req) ||
      '';
    if (!token) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'token is required', null);
    }
    const data = await orderFormRequestService.getOrderFormPrefillByToken(token);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order form prefill retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function getOrderFormPrice(req, res) {
  try {
    const token =
      String(req.query?.token || '').trim() ||
      extractBearerToken(req) ||
      '';
    const serviceId = req.query?.service_id ?? req.query?.serviceId ?? '';
    if (!token) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'token is required', null);
    }
    if (!String(serviceId).trim()) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'service_id is required', null);
    }
    const data = await orderFormRequestService.getOrderFormPriceByToken(token, serviceId);
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Order form price retrieved successfully',
      data
    );
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  submitOrderForm,
  getOrderFormPrefill,
  getOrderFormPrice,
};
