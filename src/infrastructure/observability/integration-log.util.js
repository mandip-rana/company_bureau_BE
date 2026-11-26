const { pool } = require('../../config/database');
const integrationRequestLogRepo = require('../../database/repositories/integration-request-log.repository');
const { getRequestContext } = require('../request-context/request-context');

const UUID_SEGMENT =
  /\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

function isIntegrationLogPersistEnabled() {
  return String(process.env.INTEGRATION_LOG_PERSIST || 'true').toLowerCase() !== 'false';
}

function inferIntegrationFromUrl(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('amlhq') || u.includes('aml-hq')) return 'aml_hq';
  if (u.includes('graph.microsoft.com')) return 'outlook';
  if (u.includes('api.xero.com')) return 'xero';
  if (u.includes('mailchimp.com')) return 'mailchimp';
  if (u.includes('amazonaws.com') && u.includes('email')) return 'ses';
  if (u.includes('3cx') || u.includes('pbx')) return '3cx';
  return null;
}

function sanitizeEndpoint(url) {
  try {
    const parsed = new URL(String(url));
    const path = parsed.pathname.replace(UUID_SEGMENT, '/:id').replace(/\/\d+(?=\/|$)/g, '/:id');
    return `${parsed.host}${path}`;
  } catch {
    return String(url || '')
      .split('?')[0]
      .replace(UUID_SEGMENT, '/:id')
      .slice(0, 512);
  }
}

function buildOperation(method, endpoint) {
  return `${String(method || 'GET').toUpperCase()} ${endpoint}`;
}

/**
 * @param {{
 *   integration: string,
 *   operation?: string,
 *   method?: string,
 *   endpoint: string,
 *   statusCode?: number|null,
 *   success?: boolean,
 *   durationMs?: number|null,
 *   retryCount?: number,
 *   errorMessage?: string|null,
 *   metadata?: object,
 *   requestId?: string|null,
 * }} event
 */
async function recordIntegrationRequest(event) {
  if (!isIntegrationLogPersistEnabled() || !event?.integration) return;
  try {
    const ctx = getRequestContext();
    const client = await pool.connect();
    try {
      await integrationRequestLogRepo.insert(client, {
        requestId: event.requestId ?? ctx?.requestId ?? null,
        integration: event.integration,
        operation: event.operation || buildOperation(event.method, event.endpoint),
        method: event.method ?? null,
        endpoint: event.endpoint,
        statusCode: event.statusCode ?? null,
        success: event.success !== false,
        durationMs: event.durationMs ?? null,
        retryCount: event.retryCount ?? 0,
        errorMessage: event.errorMessage ?? null,
        metadata: event.metadata ?? {},
      });
    } finally {
      client.release();
    }
  } catch (_) {
    /* non-blocking */
  }
}

module.exports = {
  inferIntegrationFromUrl,
  sanitizeEndpoint,
  buildOperation,
  recordIntegrationRequest,
  isIntegrationLogPersistEnabled,
};
