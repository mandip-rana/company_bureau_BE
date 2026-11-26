/**
 * Outlook OAuth (delegated) flow: connect, callback, token refresh.
 * Does NOT expose or log refresh_token. Uses env: OUTLOOK_TENANT_ID, OUTLOOK_CLIENT_ID, OUTLOOK_CLIENT_SECRET, OUTLOOK_REDIRECT_URI.
 */

const fetch = require('node-fetch');
const { pool } = require('../../config/database');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const logger = require('../../infrastructure/logger/logger');

const OAUTH_SCOPES = [
  'offline_access',
  'https://graph.microsoft.com/User.Read',
  'https://graph.microsoft.com/Mail.Read',
  'https://graph.microsoft.com/Mail.ReadWrite',
];
const TENANT_ID = (process.env.OUTLOOK_TENANT_ID || '').trim();
const CLIENT_ID = (process.env.OUTLOOK_CLIENT_ID || '').trim();
const CLIENT_SECRET = (process.env.OUTLOOK_CLIENT_SECRET || '').trim();
const REDIRECT_URI = (process.env.OUTLOOK_REDIRECT_URI || '').trim();

const BASE_AUTH = TENANT_ID ? `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0` : '';
const TOKEN_URL = `${BASE_AUTH}/token`;
const AUTHORIZE_URL = `${BASE_AUTH}/authorize`;

/**
 * Build Microsoft OAuth authorize URL. state should carry CRM user id for callback.
 * @param {string} state - Opaque state (e.g. base64 userId) for callback
 * @returns {string} URL to redirect user to
 */
function buildAuthorizeUrl(state) {
  if (!CLIENT_ID || !REDIRECT_URI || !TENANT_ID) {
    throw Object.assign(
      new Error(
        'Outlook OAuth not configured: OUTLOOK_CLIENT_ID, OUTLOOK_REDIRECT_URI, OUTLOOK_TENANT_ID required'
      ),
      { statusCode: 503 }
    );
  }
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: OAUTH_SCOPES.join(' '),
    response_mode: 'query',
    prompt: 'select_account',
    state: state || '',
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Exchange authorization code for tokens. Does not touch DB.
 * @param {string} code - Authorization code from callback
 * @returns {Promise<{ accessToken, refreshToken, expiresIn }>}
 */
async function exchangeCodeForTokens(code) {
  if (!code || typeof code !== 'string') {
    throw Object.assign(new Error('Missing or invalid code'), { statusCode: 400 });
  }
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI || !TENANT_ID) {
    throw Object.assign(new Error('Outlook OAuth not configured'), { statusCode: 503 });
  }
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    code: code.trim(),
    redirect_uri: REDIRECT_URI,
    grant_type: 'authorization_code',
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = res.ok ? await res.json() : await res.text();
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data.error_description ? data.error_description : String(data);
    logger.warn('Outlook OAuth token exchange failed', { status: res.status, error: msg });
    throw Object.assign(new Error(msg || 'Token exchange failed'), { statusCode: res.status });
  }
  const accessToken = data.access_token;
  const refreshToken = data.refresh_token;
  const expiresIn = data.expires_in != null ? parseInt(data.expires_in, 10) : 3600;
  if (!accessToken) {
    throw Object.assign(new Error('No access_token in response'), { statusCode: 502 });
  }
  return {
    accessToken,
    refreshToken: refreshToken || null,
    expiresIn,
  };
}

/**
 * Get current user profile from Graph (userPrincipalName = mailbox email).
 * @param {string} accessToken - Valid access token
 * @returns {Promise<{ userPrincipalName }>}
 */
async function getMe(accessToken) {
  const url = 'https://graph.microsoft.com/v1.0/me';
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = res.ok ? await res.json() : await res.text();
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data.error && data.error.message
        ? data.error.message
        : String(data);
    throw Object.assign(new Error(msg || 'Graph /me failed'), { statusCode: res.status });
  }
  return {
    userPrincipalName: data.userPrincipalName || data.mail || null,
  };
}

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

/**
 * Get full user profile from Graph /me (displayName, jobTitle, mail, etc.).
 * @param {string} accessToken - Valid delegated access token
 * @returns {Promise<object|null>} Profile object or null on error
 */
async function getMeProfile(accessToken) {
  if (!accessToken) return null;
  try {
    const res = await fetch(`${GRAPH_BASE}/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = res.ok ? await res.json() : null;
    if (!res.ok) return null;
    return data;
  } catch (e) {
    logger.warn('Graph /me profile failed', { error: e.message });
    return null;
  }
}

/**
 * Get user profile photo from Graph /me/photo/$value. Returns data URL for use in img src.
 * @param {string} accessToken - Valid delegated access token
 * @returns {Promise<string|null>} data:image/jpeg;base64,... or null
 */
async function getMePhoto(accessToken) {
  if (!accessToken) return null;
  try {
    const res = await fetch(`${GRAPH_BASE}/me/photo/$value`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString('base64');
    const contentType = res.headers.get('content-type') || 'image/jpeg';
    return `data:${contentType};base64,${base64}`;
  } catch (e) {
    logger.warn('Graph /me/photo failed', { error: e.message });
    return null;
  }
}

/**
 * Refresh access token using refresh_token. Updates DB (refresh_token rotation, token_expiry).
 * On invalid_grant, sets mailbox is_active = false and does not throw (caller can handle).
 * @param {string} mailboxEmail - Mailbox identifier (for DB update)
 * @param {string} refreshToken - Current refresh token (never logged)
 * @returns {Promise<{ accessToken, expiresIn } | null>} New access token, or null if invalid_grant
 */
async function refreshAccessToken(mailboxEmail, refreshToken) {
  if (!mailboxEmail || !refreshToken) {
    return null;
  }
  if (!CLIENT_ID || !CLIENT_SECRET || !TENANT_ID) {
    logger.warn('Outlook OAuth not configured; cannot refresh token', {
      mailboxEmail: mailboxEmail ? '***' : null,
    });
    return null;
  }
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = res.ok ? await res.json() : await res.text();
  if (!res.ok) {
    const errorCode = typeof data === 'object' ? data.error : null;
    const errorDesc = typeof data === 'object' ? data.error_description : String(data);
    if (errorCode === 'invalid_grant') {
      logger.warn('Outlook token invalidated (invalid_grant)', {
        mailboxEmail: mailboxEmail ? '***' : null,
      });
      const client = await pool.connect();
      try {
        await outlookMailboxRepo.setInactive(client, mailboxEmail);
      } catch (e) {
        logger.error('Outlook mailbox deactivation failed', {
          mailboxEmail: mailboxEmail ? '***' : null,
          error: e.message,
        });
      } finally {
        client.release();
      }
      return null;
    }
    logger.error('Outlook token refresh failed', {
      mailboxEmail: mailboxEmail ? '***' : null,
      status: res.status,
      errorCode,
    });
    throw Object.assign(new Error(errorDesc || 'Token refresh failed'), { statusCode: res.status });
  }
  const newAccessToken = data.access_token;
  const newRefreshToken = data.refresh_token;
  const expiresIn = data.expires_in != null ? parseInt(data.expires_in, 10) : 3600;
  const tokenExpiry = new Date(Date.now() + expiresIn * 1000);
  const client = await pool.connect();
  try {
    await outlookMailboxRepo.updateToken(
      client,
      mailboxEmail,
      newRefreshToken || refreshToken,
      tokenExpiry
    );
  } finally {
    client.release();
  }
  if (newRefreshToken) {
    logger.info('Outlook token refreshed and rotated', {
      mailboxEmail: mailboxEmail ? '***' : null,
    });
  }
  return { accessToken: newAccessToken, expiresIn };
}

module.exports = {
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  getMe,
  getMeProfile,
  getMePhoto,
  refreshAccessToken,
  config: { tenantId: TENANT_ID, clientId: CLIENT_ID, redirectUri: REDIRECT_URI },
};
