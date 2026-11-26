const UUID_SEGMENT =
  /\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

function normalizeRoutePath(path) {
  const raw = String(path || '').split('?')[0].trim();
  if (!raw) return '/';
  return raw.replace(UUID_SEGMENT, '/:id').replace(/\/\d+(?=\/|$)/g, '/:id');
}

const SKIP_TRACE_PATH_PREFIXES = [
  '/api/v1/health',
  '/api-swagger-cb-docs',
  '/api/v1/admin/queues',
  '/api/v1/email-campaigns/track/open',
];

function shouldSkipTracePath(path) {
  const p = String(path || '').split('?')[0];
  return SKIP_TRACE_PATH_PREFIXES.some((prefix) => p.startsWith(prefix));
}

/**
 * Persist summary rows for UI dashboard — not every GET list call.
 * @param {{ method: string, path: string, statusCode: number, durationMs: number }} input
 */
function shouldPersistRequestTrace(input) {
  if (String(process.env.REQUEST_TRACE_PERSIST || 'true').toLowerCase() === 'false') {
    return false;
  }
  if (shouldSkipTracePath(input.path)) return false;

  const method = String(input.method || '').toUpperCase();
  const status = Number(input.statusCode) || 0;
  const durationMs = Number(input.durationMs) || 0;
  const slowMs = Number(process.env.REQUEST_TRACE_SLOW_MS || 3000);

  if (status >= 400) return true;
  if (durationMs >= slowMs) return true;
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return true;

  if (String(process.env.REQUEST_TRACE_PERSIST_GET || 'false').toLowerCase() === 'true') {
    return method === 'GET';
  }
  return false;
}

module.exports = {
  normalizeRoutePath,
  shouldSkipTracePath,
  shouldPersistRequestTrace,
};
