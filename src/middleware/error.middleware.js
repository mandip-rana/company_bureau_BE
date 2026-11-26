const logger = require('../infrastructure/logger/logger');
const constants = require('../shared/constants');
const { getRequestContext } = require('../infrastructure/request-context/request-context');
const { normalizeRoutePath } = require('../infrastructure/request-context/route-normalize.util');
const { resolveActorFromRequest } = require('../infrastructure/request-context/actor.util');
const { persistRequestTraceSummary } = require('../modules/observability/observability.service');

const errorHandler = (err, req, res, next) => {
  const ctx = getRequestContext();
  const actor = resolveActorFromRequest(req);
  const statusCode = err.statusCode || err.status || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';

  logger.error('API error', {
    requestId: ctx?.requestId,
    error: message,
    stack: err.stack,
    method: req.method,
    route: normalizeRoutePath(req.originalUrl || req.path),
    path: req.originalUrl || req.path,
    statusCode,
    actorType: actor.actorType,
    actorId: actor.actorId,
  });

  if (!res.headersSent) {
    persistRequestTraceSummary(req, {
      statusCode,
      durationMs: ctx?.startedAt ? Date.now() - ctx.startedAt : null,
      errorMessage: message,
    });

    res.status(statusCode).json({
      error: message,
      requestId: ctx?.requestId ?? undefined,
      ...(err.hint && { hint: err.hint }),
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    });
  }
};

module.exports = errorHandler;
