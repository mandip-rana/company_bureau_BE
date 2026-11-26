/**
 * outlook_mailboxes: multi-mailbox support for email fetch cron.
 */

const { normalizeId, sameId } = require('../../shared/utils/id.util.js');

const TABLE = 'outlook_mailboxes';

function toRow(row) {
  if (!row) return null;
  const out = {
    id: row.id,
    userId: normalizeId(row.user_id) ?? row.user_id,
    mailboxEmail: row.mailbox_email,
    mailboxType: row.mailbox_type,
    tokenExpiry: row.token_expiry,
    isActive: row.is_active === true,
    createdAt: row.created_at,
    lastSyncedAt: row.last_synced_at ?? null,
    signatureHtml: row.signature_html ?? null,
    signatureUpdatedAt: row.signature_updated_at ?? null,
  };
  if (row.refresh_token !== undefined) out.refreshToken = row.refresh_token;
  return out;
}

async function findAllActive(client) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE is_active = TRUE ORDER BY id ASC`
  );
  return res.rows.map(toRow);
}

/** Find all active mailboxes for a user (for API: no refresh_token). */
async function findByUserId(client, userId) {
  const res = await client.query(
    `SELECT id, user_id, mailbox_email, mailbox_type, token_expiry, is_active, created_at, last_synced_at,
            signature_html, signature_updated_at
     FROM ${TABLE} WHERE user_id = $1 AND is_active = TRUE ORDER BY id ASC`,
    [userId]
  );
  return res.rows.map((r) => toRow(r));
}

/** Find all active mailboxes for a user with refresh_token (internal: for token refresh + Graph /me). */
async function findByUserIdWithToken(client, userId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE user_id = $1 AND is_active = TRUE ORDER BY id ASC`,
    [userId]
  );
  return res.rows.map((r) => toRow(r));
}

async function findByEmail(client, mailboxEmail) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE mailbox_email = $1 LIMIT 1`,
    [mailboxEmail]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Find by mailbox email; returns row with refresh_token for token refresh. Internal use only. */
async function findByEmailWithToken(client, mailboxEmail) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE mailbox_email = $1 LIMIT 1`,
    [mailboxEmail]
  );
  return res.rows[0] || null;
}

/** Find active mailbox by email (case-insensitive). Returns raw row with refresh_token for Cron 1 delegated token. */
async function findActiveByEmailCaseInsensitive(client, mailboxEmail) {
  if (!mailboxEmail || typeof mailboxEmail !== 'string') return null;
  const normalized = String(mailboxEmail).trim().toLowerCase();
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE LOWER(TRIM(mailbox_email)) = $1 AND is_active = TRUE LIMIT 1`,
    [normalized]
  );
  return res.rows[0] || null;
}

const UPSERT_RETURN_COLS =
  'id, user_id, mailbox_email, mailbox_type, token_expiry, is_active, created_at, last_synced_at, signature_html, signature_updated_at';

/** Insert or update mailbox (by mailbox_email). Used by OAuth callback. */
async function upsert(client, data) {
  const mailboxEmail = data.mailboxEmail != null ? String(data.mailboxEmail).trim() : '';
  if (!mailboxEmail) return null;

  const mailboxType = data.mailboxType || 'PERSONAL';
  const params = [
    data.userId ?? null,
    mailboxEmail,
    mailboxType,
    data.refreshToken,
    data.tokenExpiry ?? null,
  ];

  const existing = await client.query(
    `SELECT id FROM ${TABLE}
     WHERE LOWER(TRIM(mailbox_email)) = LOWER(TRIM($1))
     LIMIT 1`,
    [mailboxEmail]
  );

  if (existing.rows[0]) {
    const res = await client.query(
      `UPDATE ${TABLE} SET
         user_id = $2,
         mailbox_type = $3,
         refresh_token = $4,
         token_expiry = $5,
         is_active = TRUE
       WHERE id = $1
       RETURNING ${UPSERT_RETURN_COLS}`,
      [
        existing.rows[0].id,
        data.userId ?? null,
        mailboxType,
        data.refreshToken,
        data.tokenExpiry ?? null,
      ]
    );
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }

  const res = await client.query(
    `INSERT INTO ${TABLE} (user_id, mailbox_email, mailbox_type, refresh_token, token_expiry, is_active)
     VALUES ($1, $2, $3, $4, $5, TRUE)
     RETURNING ${UPSERT_RETURN_COLS}`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Update refresh_token and token_expiry (after refresh). */
async function updateToken(client, mailboxEmail, refreshToken, tokenExpiry) {
  await client.query(
    `UPDATE ${TABLE} SET refresh_token = $2, token_expiry = $3 WHERE mailbox_email = $1`,
    [mailboxEmail, refreshToken, tokenExpiry]
  );
}

/** Set is_active = false (e.g. invalid_grant). */
async function setInactive(client, mailboxEmail) {
  await client.query(
    `UPDATE ${TABLE} SET is_active = FALSE WHERE mailbox_email = $1`,
    [mailboxEmail]
  );
}

/** Set is_active = false and clear refresh_token for a mailbox by id (user disconnect). */
async function setInactiveById(client, id) {
  await client.query(
    `UPDATE ${TABLE} SET is_active = FALSE, refresh_token = NULL, token_expiry = NULL WHERE id = $1`,
    [id]
  );
}

/** Update last_synced_at for a mailbox. */
async function updateLastSyncedAt(client, mailboxEmail, at) {
  await client.query(
    `UPDATE ${TABLE} SET last_synced_at = $2 WHERE mailbox_email = $1`,
    [mailboxEmail, at]
  );
}

async function updateSignatureHtml(client, id, signatureHtml) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET signature_html = $2,
         signature_updated_at = NOW()
     WHERE id = $1
     RETURNING id, signature_html, signature_updated_at`,
    [id, signatureHtml]
  );
  return res.rows[0] || null;
}

async function clearSignatureHtml(client, id) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET signature_html = NULL,
         signature_updated_at = NOW()
     WHERE id = $1
     RETURNING id, signature_html, signature_updated_at`,
    [id]
  );
  return res.rows[0] || null;
}

/** Find by id without refresh_token (signature APIs). */
async function findByIdForUser(client, id, userId) {
  const res = await client.query(
    `SELECT id, user_id, mailbox_email, mailbox_type, token_expiry, is_active, created_at, last_synced_at,
            signature_html, signature_updated_at
     FROM ${TABLE} WHERE id = $1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return null;
  const mapped = toRow(row);
  if (!sameId(mapped.userId, userId)) return null;
  return mapped;
}

/** Find all active mailboxes; include refresh_token for cron (internal). */
async function findAllActiveWithToken(client) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE is_active = TRUE ORDER BY id ASC`
  );
  return res.rows;
}

module.exports = {
  findAllActive,
  findAllActiveWithToken,
  findByUserId,
  findByUserIdWithToken,
  findByEmail,
  findByEmailWithToken,
  findActiveByEmailCaseInsensitive,
  findById,
  upsert,
  updateToken,
  setInactive,
  setInactiveById,
  updateLastSyncedAt,
  updateSignatureHtml,
  clearSignatureHtml,
  findByIdForUser,
  toRow,
};
