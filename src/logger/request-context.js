/**
 * Trace context bridge — re-exports ALS request context and adds job correlation helpers.
 */
const {
  runWithRequestContext,
  getRequestContext,
  patchRequestContext,
  withRequestIdMetadata,
  resolveCorrelationId,
} = require('../infrastructure/request-context/request-context');

/**
 * Build ALS context for BullMQ job processing from job.data trace fields.
 * @param {object} jobData
 */
function buildJobContext(jobData = {}) {
  const data = jobData && typeof jobData === 'object' ? jobData : {};
  return {
    requestId: data.requestId ?? null,
    correlationId: data.correlationId ?? data.requestId ?? null,
    startedAt: Date.now(),
  };
}

/**
 * Merge current HTTP trace ids into job payload for worker correlation.
 * @param {object} data
 */
function enrichJobData(data = {}) {
  const base = data && typeof data === 'object' && !Array.isArray(data) ? { ...data } : {};
  const ctx = getRequestContext();
  if (ctx?.requestId && !base.requestId) base.requestId = ctx.requestId;
  if (ctx?.correlationId && !base.correlationId) base.correlationId = ctx.correlationId;
  if (!base.correlationId && base.requestId) base.correlationId = base.requestId;
  return base;
}

/**
 * Run async/sync job handler with restored trace context.
 * @param {import('bullmq').Job|{ data?: object }} job
 * @param {() => Promise<unknown>|unknown} fn
 */
function runWithJobContext(job, fn) {
  const context = buildJobContext(job?.data);
  return runWithRequestContext(context, fn);
}

module.exports = {
  runWithRequestContext,
  getRequestContext,
  patchRequestContext,
  withRequestIdMetadata,
  resolveCorrelationId,
  buildJobContext,
  enrichJobData,
  runWithJobContext,
};
