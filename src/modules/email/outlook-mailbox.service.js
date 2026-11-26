const {
  parseMailboxIdParam,
  sameId,
} = require('../../shared/utils/id.util.js');
/**
 * Outlook mailbox: list mailboxes for user, get delegated access token for a mailbox (by id).
 * Used by email module APIs that operate per account (folder list, reply, forward).
 */

const { pool } = require('../../config/database');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const outlookOAuthService = require('./outlook-oauth.service');

// Align with express JSON limit for signature routes (embedded base64 images).
const MAX_SIGNATURE_HTML_LENGTH = 10 * 1024 * 1024;

function mapSignatureResponse(mailboxRow) {
  if (!mailboxRow) return null;
  return {
    mailboxId: mailboxRow.id,
    mailboxEmail: mailboxRow.mailboxEmail ?? null,
    signatureHtml: mailboxRow.signatureHtml ?? null,
    signatureUpdatedAt: mailboxRow.signatureUpdatedAt ?? null,
  };
}

function normalizeSignatureHtmlInput(body = {}) {
  const raw = body.signature_html ?? body.signatureHtml ?? body.html ?? '';
  if (raw == null) return '';
  return String(raw).trim();
}

async function findOwnedMailbox(mailboxId, userId) {
  const client = await pool.connect();
  try {
    const id = parseMailboxIdParam(mailboxId);
    return await outlookMailboxRepo.findByIdForUser(client, id, userId);
  } finally {
    client.release();
  }
}

async function getMailboxSignature(mailboxId, userId) {
  const mailbox = await findOwnedMailbox(mailboxId, userId);
  if (!mailbox) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }
  return mapSignatureResponse(mailbox);
}

async function upsertMailboxSignature(mailboxId, userId, signatureHtml) {
  const trimmed = typeof signatureHtml === 'string' ? signatureHtml.trim() : '';
  if (!trimmed) {
    const err = new Error('signature_html is required and cannot be empty');
    err.statusCode = 400;
    throw err;
  }
  if (trimmed.length > MAX_SIGNATURE_HTML_LENGTH) {
    const err = new Error(`signature_html exceeds maximum length of ${MAX_SIGNATURE_HTML_LENGTH} characters`);
    err.statusCode = 400;
    throw err;
  }

  const mailbox = await findOwnedMailbox(mailboxId, userId);
  if (!mailbox) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }

  const client = await pool.connect();
  try {
    const updated = await outlookMailboxRepo.updateSignatureHtml(client, mailbox.id, trimmed);
    if (!updated) {
      const err = new Error('Failed to save signature');
      err.statusCode = 500;
      throw err;
    }
    return {
      mailboxId: mailbox.id,
      mailboxEmail: mailbox.mailboxEmail,
      signatureHtml: updated.signature_html ?? trimmed,
      signatureUpdatedAt: updated.signature_updated_at ?? null,
    };
  } finally {
    client.release();
  }
}

async function deleteMailboxSignature(mailboxId, userId) {
  const mailbox = await findOwnedMailbox(mailboxId, userId);
  if (!mailbox) {
    const err = new Error('Mailbox not found or access denied');
    err.statusCode = 404;
    throw err;
  }

  const client = await pool.connect();
  try {
    const updated = await outlookMailboxRepo.clearSignatureHtml(client, mailbox.id);
    return {
      mailboxId: mailbox.id,
      mailboxEmail: mailbox.mailboxEmail,
      signatureHtml: null,
      signatureUpdatedAt: updated?.signature_updated_at ?? null,
    };
  } finally {
    client.release();
  }
}

/**
 * Pick profile fields from Graph /me for API response (no sensitive data).
 */
function toProfileFields(profile) {
  if (!profile || typeof profile !== 'object') return null;
  return {
    displayName: profile.displayName ?? null,
    jobTitle: profile.jobTitle ?? null,
    mail: profile.mail ?? null,
    givenName: profile.givenName ?? null,
    surname: profile.surname ?? null,
    userPrincipalName: profile.userPrincipalName ?? null,
    id: profile.id ?? null,
  };
}

/**
 * List active Outlook mailboxes for a user with Outlook profile (Graph /me + /me/photo/$value).
 * @param {number} userId - Current user id
 * @returns {Promise<Array<{ id, mailboxEmail, mailboxType, createdAt, profile, profilePhoto }>>}
 */
async function getMailboxesForUser(userId) {
  if (!userId) return [];
  const client = await pool.connect();
  let rows;
  try {
    rows = await outlookMailboxRepo.findByUserIdWithToken(client, userId);
  } finally {
    client.release();
  }
  const result = [];
  for (const m of rows) {
    const base = {
      id: m.id,
      mailboxEmail: m.mailboxEmail,
      mailboxType: m.mailboxType || 'PERSONAL',
      createdAt: m.createdAt,
      signatureHtml: m.signatureHtml ?? null,
      signatureUpdatedAt: m.signatureUpdatedAt ?? null,
    };
    const refreshed = await outlookOAuthService.refreshAccessToken(m.mailboxEmail, m.refreshToken);
    if (!refreshed || !refreshed.accessToken) {
      result.push({ ...base, profile: null, profilePhoto: null });
      continue;
    }
    const [profile, profilePhoto] = await Promise.all([
      outlookOAuthService.getMeProfile(refreshed.accessToken),
      outlookOAuthService.getMePhoto(refreshed.accessToken),
    ]);
    result.push({
      ...base,
      profile: toProfileFields(profile),
      profilePhoto: profilePhoto || null,
    });
  }
  return result;
}

/**
 * Get delegated access token for a mailbox. Verifies mailbox belongs to user.
 * @param {number} mailboxId - outlook_mailboxes.id
 * @param {number} userId - Current user id (must own the mailbox)
 * @returns {Promise<{ accessToken, mailboxEmail }>}
 */
async function getDelegatedAccess(mailboxId, userId) {
  if (!mailboxId || !userId) return null;
  const client = await pool.connect();
  let row;
  try {
    row = await outlookMailboxRepo.findById(client, mailboxId);
  } finally {
    client.release();
  }
  if (!row || !sameId(row.userId, userId)) return null;
  const refreshToken = row.refreshToken;
  if (!refreshToken) return null;
  const refreshed = await outlookOAuthService.refreshAccessToken(row.mailboxEmail, refreshToken);
  if (!refreshed) return null;
  return {
    accessToken: refreshed.accessToken,
    mailboxEmail: row.mailboxEmail,
    mailboxType: row.mailboxType || 'PERSONAL',
  };
}

/**
 * Disconnect (log out) a specific mailbox for the current user. Sets is_active = false and clears refresh token.
 * @param {number|string} mailboxId - outlook_mailboxes.id (numeric) or mailbox email
 * @param {number} userId - Current user id from token (must own the mailbox)
 * @returns {Promise<{ disconnected: true, mailboxEmail: string }>}
 * @throws Error with statusCode 400|404|403
 */
async function disconnectMailbox(mailboxId, userId) {
  if (!userId) {
    const err = new Error('Unauthorized');
    err.statusCode = 401;
    throw err;
  }
  const isEmail = typeof mailboxId === 'string' && mailboxId.includes('@');
  const client = await pool.connect();
  let row;
  try {
    if (isEmail) {
      row = await outlookMailboxRepo.findByEmail(client, String(mailboxId).trim());
    } else {
      const id = parseMailboxIdParam(mailboxId);
      row = await outlookMailboxRepo.findById(client, id);
    }
    if (!row) {
      const err = new Error('Mailbox not found');
      err.statusCode = 404;
      throw err;
    }
    if (!sameId(row.userId, userId)) {
      const err = new Error('Access denied to this mailbox');
      err.statusCode = 403;
      throw err;
    }
    await outlookMailboxRepo.setInactiveById(client, row.id);
    return { disconnected: true, mailboxEmail: row.mailboxEmail };
  } finally {
    client.release();
  }
}

module.exports = {
  getMailboxesForUser,
  getDelegatedAccess,
  disconnectMailbox,
  getMailboxSignature,
  upsertMailboxSignature,
  deleteMailboxSignature,
  normalizeSignatureHtmlInput,
  mapSignatureResponse,
  MAX_SIGNATURE_HTML_LENGTH,
};
