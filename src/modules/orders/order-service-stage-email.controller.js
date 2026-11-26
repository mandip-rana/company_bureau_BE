const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const orderServiceStageEmailService = require('./order-service-stage-email.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

async function sendStageEmail(req, res) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const serviceId = parseRouteId(req.params.service_id, 'service_id');
    const stageId = parseRouteId(req.params.stage_id, 'stage_id');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    // Actor is always the authenticated user (JWT). Never accept performedByUserId from the body.
    const data = await orderServiceStageEmailService.sendOrderServiceStageEmail(
      orderId,
      serviceId,
      stageId,
      body,
      req.user?.userId ?? null
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Stage email sent successfully', data);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    return handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  sendStageEmail,
};
