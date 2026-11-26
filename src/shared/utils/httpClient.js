const fetch = require('node-fetch');
const logger = require('../../infrastructure/logger/logger');
const {
  inferIntegrationFromUrl,
  sanitizeEndpoint,
  buildOperation,
  recordIntegrationRequest,
  isIntegrationLogPersistEnabled,
} = require('../../infrastructure/observability/integration-log.util');

/**
 * Build a readable message from AML HQ / ASP.NET style error bodies (not only { message }).
 */
function formatHttpErrorMessage(status, data) {
  if (data == null || data === '') return `HTTP ${status}`;
  if (typeof data === 'string') {
    const t = data.trim();
    return t.length > 800 ? `HTTP ${status}: ${t.slice(0, 800)}…` : t || `HTTP ${status}`;
  }
  if (typeof data === 'object') {
    const explicit = data.message || data.error || data.title || data.detail;
    if (explicit) return String(explicit);
    const errs = data.errors;
    if (errs && typeof errs === 'object' && !Array.isArray(errs)) {
      const parts = [];
      for (const [k, v] of Object.entries(errs)) {
        const msgs = Array.isArray(v) ? v.join(', ') : String(v);
        parts.push(`${k}: ${msgs}`);
      }
      if (parts.length) return `HTTP ${status}: ${parts.join('; ')}`;
    }
    try {
      const s = JSON.stringify(data);
      return s.length > 800 ? `HTTP ${status}: ${s.slice(0, 800)}…` : `HTTP ${status}: ${s}`;
    } catch {
      return `HTTP ${status}`;
    }
  }
  return `HTTP ${status}`;
}

const request = async (url, options = {}) => {
  const { method = 'GET', headers = {}, body, timeout = 30000 } = options;
  const isFormData = body != null && (body.constructor?.name === 'FormData' || body._boundary != null);
  const integration = options.integration || inferIntegrationFromUrl(url);
  const endpoint = sanitizeEndpoint(url);
  const started = Date.now();

  const opts = {
    method,
    headers: { ...headers },
    timeout,
  };
  if (!headers['Content-Type'] && !isFormData) opts.headers['Content-Type'] = 'application/json';
  if (body) opts.body = isFormData ? body : (typeof body === 'string' ? body : JSON.stringify(body));

  try {
    const res = await fetch(url, opts);
    const contentType = res.headers.get('content-type') || '';
    let data;
    if (contentType.includes('application/pdf') || contentType.includes('application/octet-stream')) {
      data = await res.buffer();
    } else if (contentType.includes('json')) {
      data = await res.json();
    } else {
      data = await res.text();
    }

    if (!res.ok) {
      const msg = formatHttpErrorMessage(res.status, data);
      if (integration && isIntegrationLogPersistEnabled()) {
        recordIntegrationRequest({
          integration,
          operation: options.operation || buildOperation(method, endpoint),
          method,
          endpoint,
          statusCode: res.status,
          success: false,
          durationMs: Date.now() - started,
          errorMessage: msg,
        });
      }
      throw Object.assign(new Error(msg), { statusCode: res.status, data });
    }

    if (integration && isIntegrationLogPersistEnabled()) {
      recordIntegrationRequest({
        integration,
        operation: options.operation || buildOperation(method, endpoint),
        method,
        endpoint,
        statusCode: res.status,
        success: true,
        durationMs: Date.now() - started,
      });
    }

    return data;
  } catch (err) {
    if (integration && isIntegrationLogPersistEnabled() && !err?.statusCode) {
      recordIntegrationRequest({
        integration,
        operation: options.operation || buildOperation(method, endpoint),
        method,
        endpoint,
        success: false,
        durationMs: Date.now() - started,
        errorMessage: err?.message || String(err),
      });
    }
    throw err;
  }
};

const get = (url, options = {}) => request(url, { ...options, method: 'GET' });
const post = (url, options = {}) => request(url, { ...options, method: 'POST' });
const put = (url, options = {}) => request(url, { ...options, method: 'PUT' });
const patch = (url, options = {}) => request(url, { ...options, method: 'PATCH' });
const del = (url, options = {}) => request(url, { ...options, method: 'DELETE' });

module.exports = { request, get, post, put, patch, delete: del };
