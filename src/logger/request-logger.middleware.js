const logger = require('./logger');
const { getRequestContext } = require('./request-context');
const { normalizeRoutePath } = require('../infrastructure/request-context/route-normalize.util');
const { resolveActorFromRequest } = require('../infrastructure/request-context/actor.util');
const { patchRequestContext } = require('../infrastructure/request-context/request-context');

function getPersistRequestTraceSummary() {
  return require('../modules/observability/observability.service').persistRequestTraceSummary;
}

function requestLoggerMiddleware(req, res, next) {
  const start = Date.now();
  const ctx = getRequestContext();
  const route = normalizeRoutePath(req.originalUrl || req.path);
  const ip = req.ip || req.socket?.remoteAddress || null;
  const userAgent =
    req.headers?.['user-agent'] != null ? String(req.headers['user-agent']).slice(0, 512) : null;

  logger.info('Incoming request', {
    method: req.method,
    route,
    path: req.originalUrl || req.path,
    ip,
    userAgent,
  });

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const actor = resolveActorFromRequest(req);
    const statusCode = res.statusCode;

    patchRequestContext({
      actorType: actor.actorType,
      actorId: actor.actorId,
      userId: actor.actorId,
    });

    const perfMeta = {
      module: 'http',
      operation: `${req.method} ${route}`,
      durationMs,
      kind: 'http',
      method: req.method,
      route,
      statusCode,
      ip,
      userAgent,
      actorType: actor.actorType,
      actorId: actor.actorId,
    };

    if (statusCode >= 500) {
      logger.error('Request failed', perfMeta);
    } else {
      logger.performance(perfMeta);
    }

    getPersistRequestTraceSummary()(req, {
      statusCode,
      durationMs,
      errorMessage: statusCode >= 500 ? `HTTP ${statusCode}` : null,
    });
  });

  next();
}

module.exports = requestLoggerMiddleware;
