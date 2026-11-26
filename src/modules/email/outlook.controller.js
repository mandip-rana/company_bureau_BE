/**
 * Outlook OAuth: connect (redirect to Microsoft), callback (exchange code, upsert mailbox).
 */

const outlookOAuthService = require('./outlook-oauth.service');
const { pool } = require('../../config/database');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const logger = require('../../infrastructure/logger/logger');
const { requireId } = require('../../shared/utils/id.util.js');

const INBOX_PATH = '/email/inbox';

function getFrontendBaseUrl() {
  const raw = process.env.FRONTEND_URL;
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * After OAuth, send the user back to the SPA inbox (browser tab opened by Microsoft redirect).
 * @param {import('express').Response} res
 * @param {Record<string, string>} [query] — merged into URLSearchParams (values stringified, truncated where needed)
 */
function redirectToFrontendInbox(res, query = {}) {
  const base = getFrontendBaseUrl();
  if (!base) {
    logger.error('FRONTEND_URL is not set; cannot redirect after Outlook OAuth');
    return res.status(500).json({
      error: 'Server misconfiguration',
      detail: 'FRONTEND_URL must be set to complete Outlook sign-in redirect',
    });
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v == null || v === '') continue;
    const s = String(v);
    qs.set(k, s.length > 800 ? `${s.slice(0, 800)}…` : s);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const target = `${base}${INBOX_PATH}${suffix}`;
  return res.redirect(302, target);
}

/**
 * GET /outlook/connect — Build OAuth URL and redirect. Requires auth (req.user).
 */
async function connect(req, res, next) {
  try {
    // Hardcoded for testing without auth
    // let userId = 6;
    const userId = req.user && req.user.userId;
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const userUuid = requireId(userId, 'userId');
    const state = Buffer.from(userUuid, 'utf8').toString('base64url');
    const url = outlookOAuthService.buildAuthorizeUrl(state);
    logger.info('Outlook connect url generated', { userId: userUuid });
    return res.status(200).json({ success: true, redirectUrl: url });
  } catch (err) {
    if (err.statusCode === 503) {
      return res.status(503).json({ error: err.message });
    }
    next(err);
  }
}

/**
 * GET /outlook/callback — Exchange code, get /me, upsert outlook_mailboxes. state = base64(userId).
 */
async function callback(req, res, next) {
  try {
    const { code, state, error: oauthError, error_description: errorDescription } = req.query;
    if (oauthError) {
      const message =
        (typeof errorDescription === 'string' ? errorDescription : oauthError) || 'OAuth error';
      logger.warn('Outlook callback OAuth error', {
        error: oauthError,
        description: errorDescription,
      });
      return redirectToFrontendInbox(res, {
        outlook_error: '1',
        detail: message,
      });
    }
    if (!code) {
      return redirectToFrontendInbox(res, {
        outlook_error: '1',
        detail: 'Missing authorization code',
      });
    }
    let userId = null;
    if (state) {
      try {
        userId = Buffer.from(state, 'base64url').toString('utf8');
      } catch (_) {
        logger.warn('Outlook callback invalid state');
      }
    }
    let userUuid;
    try {
      userUuid = requireId(userId, 'userId');
    } catch (_) {
      return redirectToFrontendInbox(res, {
        outlook_error: '1',
        detail: 'Invalid or missing state',
      });
    }

    const { accessToken, refreshToken, expiresIn } =
      await outlookOAuthService.exchangeCodeForTokens(code);
    const { userPrincipalName } = await outlookOAuthService.getMe(accessToken);
    const mailboxEmail = userPrincipalName || null;
    if (!mailboxEmail) {
      return redirectToFrontendInbox(res, {
        outlook_error: '1',
        detail: 'Could not determine mailbox email from Microsoft',
      });
    }

    const tokenExpiry = new Date(Date.now() + (expiresIn || 3600) * 1000);
    const client = await pool.connect();
    try {
      await outlookMailboxRepo.upsert(client, {
        userId: userUuid,
        mailboxEmail,
        mailboxType: 'PERSONAL',
        refreshToken,
        tokenExpiry,
      });
    } finally {
      client.release();
    }

    logger.info('Outlook mailbox connected', {
      userId: userUuid,
      mailboxEmail: mailboxEmail ? '***' : null,
    });
    if (String(process.env.ENABLE_OUTLOOK_WEBHOOKS || '').toLowerCase() === 'true') {
      void require('../../integrations/outlook/outlook-webhook.service')
        .createInboxSubscription(accessToken, mailboxEmail, 'PERSONAL')
        .catch((e) =>
          logger.warn('Outlook webhook subscription on connect failed', { error: e.message })
        );
    }
    return redirectToFrontendInbox(res, {
      outlook_connected: '1',
      mailbox_email: mailboxEmail,
    });
  } catch (err) {
    if (err.statusCode) {
      return redirectToFrontendInbox(res, {
        outlook_error: '1',
        detail: err.message || 'Connection failed',
      });
    }
    next(err);
  }
}

module.exports = {
  connect,
  callback,
};
