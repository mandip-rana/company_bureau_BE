/**
 * Microsoft Graph client for lead inbox (application permissions).
 * Token is obtained via @azure/msal-node (same approach as oroko-backend).
 */

const fetch = require('node-fetch');
const logger = require('../../infrastructure/logger/logger');
const outlookAuth = require('./outlook.auth');

const tenantId = process.env.OUTLOOK_TENANT_ID;
const config = {
  tenantId,
  clientId: process.env.OUTLOOK_CLIENT_ID,
  clientSecret: process.env.OUTLOOK_CLIENT_SECRET,
  graphUrl: 'https://graph.microsoft.com/v1.0',
  scope: 'https://graph.microsoft.com/.default',
};

async function getToken() {
  return outlookAuth.getBackendAccessToken();
}

async function readResponseBody(res, url) {
  if (res.status === 204) return null;
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!text || !text.trim()) {
    return contentType.includes('json') ? null : '';
  }
  if (contentType.includes('json')) {
    try {
      return JSON.parse(text);
    } catch (e) {
      const err = new Error(`invalid json response body at ${url} reason: ${e.message}`);
      err.statusCode = res.ok ? 502 : res.status;
      throw err;
    }
  }
  return text;
}

async function request(method, pathOrUrl, { query, body } = {}) {
  const token = await getToken();
  let url = pathOrUrl.startsWith('http') ? pathOrUrl : `${config.graphUrl}${pathOrUrl}`;
  if (query) {
    const parts = Object.entries(query)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    if (parts.length) url += (url.includes('?') ? '&' : '?') + parts.join('&');
  }
  const opts = {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await readResponseBody(res, url);
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Graph API ${res.status}`;
    const err = new Error(msg);
    err.statusCode = res.status;
    err.graphError = data && data.error;
    if (res.status === 403 && /insufficient privileges/i.test(msg)) {
      err.hint =
        'Add application permission Mail.Read and User.Read.All in Azure AD and grant Admin consent.';
    }
    throw err;
  }
  return data;
}

async function requestStream(method, pathOrUrl) {
  const token = await getToken();
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${config.graphUrl}${pathOrUrl}`;
  const opts = {
    method: method || 'GET',
    headers: { Authorization: `Bearer ${token}` },
  };
  const res = await fetch(url, opts);
  if (!res.ok) {
    const text = await res.text();
    let errData;
    try {
      errData = JSON.parse(text);
    } catch (_) {
      errData = { error: { message: text } };
    }
    const err = new Error(errData?.error?.message || `Graph API ${res.status}`);
    err.statusCode = res.status;
    err.graphError = errData?.error;
    throw err;
  }
  const contentType = res.headers.get('content-type') || '';
  const contentLength = res.headers.get('content-length');
  return {
    stream: res.body,
    contentType,
    contentLength: contentLength != null ? Number(contentLength) : null,
  };
}

const get = (path, query) => request('GET', path, { query });

async function requestWithToken(accessToken, method, pathOrUrl, { query, body, headers } = {}) {
  let url = pathOrUrl.startsWith('http') ? pathOrUrl : `${config.graphUrl}${pathOrUrl}`;
  if (query) {
    const parts = Object.entries(query)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    if (parts.length) url += (url.includes('?') ? '&' : '?') + parts.join('&');
  }
  const opts = {
    method: method || 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(headers || {}),
    },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const data = await readResponseBody(res, url);
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Graph API ${res.status}`;
    const err = new Error(msg);
    err.statusCode = res.status;
    err.graphError = data && data.error;
    throw err;
  }
  return data;
}

function getWithToken(accessToken, path, query) {
  return requestWithToken(accessToken, 'GET', path, { query });
}

async function requestStreamWithToken(accessToken, method, pathOrUrl) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${config.graphUrl}${pathOrUrl}`;
  const opts = {
    method: method || 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  };
  const res = await fetch(url, opts);
  if (!res.ok) {
    const text = await res.text();
    let errData;
    try {
      errData = JSON.parse(text);
    } catch (_) {
      errData = { error: { message: text } };
    }
    const err = new Error(errData?.error?.message || `Graph API ${res.status}`);
    err.statusCode = res.status;
    err.graphError = errData?.error;
    throw err;
  }
  const contentType = res.headers.get('content-type') || '';
  const contentLength = res.headers.get('content-length');
  return {
    stream: res.body,
    contentType,
    contentLength: contentLength != null ? Number(contentLength) : null,
  };
}

module.exports = {
  getToken,
  request,
  requestStream,
  requestStreamWithToken,
  get,
  requestWithToken,
  getWithToken,
  config,
};
