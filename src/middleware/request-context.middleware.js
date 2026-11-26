const crypto = require('crypto');
const { normalizeId, isValidId } = require('../shared/utils/id.util.js');
const {
  runWithRequestContext,
  resolveCorrelationId,
} = require('../infrastructure/request-context/request-context');

function isRequestIdEnabled() {
  return String(process.env.REQUEST_ID_ENABLED || 'true').toLowerCase() !== 'false';
}

function resolveRequestId(req) {
  const incoming = normalizeId(req.headers['x-request-id']);
  if (incoming && isValidId(incoming)) return incoming;
  return crypto.randomUUID();
}

function requestContextMiddleware(req, res, next) {
  if (!isRequestIdEnabled()) {
    return next();
  }

  const requestId = resolveRequestId(req);
  const correlationId = resolveCorrelationId(req);
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Correlation-Id', correlationId);

  const context = {
    requestId,
    correlationId,
    startedAt: Date.now(),
    method: req.method,
  };

  return runWithRequestContext(context, () => next());
}

module.exports = requestContextMiddleware;
