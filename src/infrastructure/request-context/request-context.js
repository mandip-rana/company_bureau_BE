const { AsyncLocalStorage } = require('async_hooks');
const crypto = require('crypto');
const { normalizeId, isValidId } = require('../../shared/utils/id.util.js');

const storage = new AsyncLocalStorage();

/**
 * @typedef {{
 *   requestId: string,
 *   correlationId?: string,
 *   startedAt?: number,
 *   method?: string,
 *   route?: string,
 *   actorType?: string,
 *   actorId?: string|null,
 *   userId?: string|null,
 * }} RequestContext
 */

function runWithRequestContext(context, fn) {
  return storage.run(context, fn);
}

/** @returns {RequestContext|null} */
function getRequestContext() {
  return storage.getStore() || null;
}

/** @param {Partial<RequestContext>} patch */
function patchRequestContext(patch) {
  const store = storage.getStore();
  if (!store || !patch || typeof patch !== 'object') return;
  Object.assign(store, patch);
}

/**
 * Merge requestId into business audit metadata for UI trace linking.
 * @param {object|null|undefined} metadata
 * @returns {object}
 */
function withRequestIdMetadata(metadata) {
  const base =
    metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? { ...metadata } : {};
  const ctx = getRequestContext();
  if (ctx?.requestId && !base.requestId) base.requestId = ctx.requestId;
  if (ctx?.correlationId && !base.correlationId) base.correlationId = ctx.correlationId;
  return base;
}

function resolveCorrelationId(req) {
  const incoming = normalizeId(req?.headers?.['x-correlation-id']);
  if (incoming && isValidId(incoming)) return incoming;
  return crypto.randomUUID();
}

module.exports = {
  runWithRequestContext,
  getRequestContext,
  patchRequestContext,
  withRequestIdMetadata,
  resolveCorrelationId,
};
