const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'password_reset_otps';
const PURPOSE_FORGOT_PASSWORD = 'forgot_password';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    userId: normalizeId(row.user_id),
    email: row.email,
    otpHash: row.otp_hash,
    expiresAt: row.expires_at,
    resendAvailableAt: row.resend_available_at,
    verifyAttempts: row.verify_attempts ?? 0,
    lockedUntil: row.locked_until,
    usedAt: row.used_at,
    purpose: row.purpose,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resendAvailableAtFromCooldown(cooldownSeconds) {
  return new Date(Date.now() + cooldownSeconds * 1000);
}

async function upsertOtp({
  userId,
  email,
  otpHash,
  expiresAt,
  resendCooldownSeconds,
  purpose = PURPOSE_FORGOT_PASSWORD,
}) {
  const resendAvailableAt = resendAvailableAtFromCooldown(resendCooldownSeconds);
  const res = await query(
    `INSERT INTO ${TABLE} (
       user_id, email, otp_hash, expires_at, resend_available_at,
       verify_attempts, locked_until, used_at, purpose, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, 0, NULL, NULL, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       email = EXCLUDED.email,
       otp_hash = EXCLUDED.otp_hash,
       expires_at = EXCLUDED.expires_at,
       resend_available_at = EXCLUDED.resend_available_at,
       verify_attempts = 0,
       locked_until = NULL,
       used_at = NULL,
       purpose = EXCLUDED.purpose,
       updated_at = NOW()
     RETURNING *`,
    [userId, email, otpHash, expiresAt, resendAvailableAt, purpose]
  );
  return toRow(res.rows[0]);
}

async function findActiveByUserId(userId, purpose = PURPOSE_FORGOT_PASSWORD) {
  const res = await query(
    `SELECT * FROM ${TABLE}
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL`,
    [userId, purpose]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function incrementVerifyAttemptsAndMaybeLock({
  userId,
  maxAttempts,
  lockMinutes,
  purpose = PURPOSE_FORGOT_PASSWORD,
}) {
  const res = await query(
    `UPDATE ${TABLE}
     SET
       verify_attempts = verify_attempts + 1,
       locked_until = CASE
         WHEN verify_attempts + 1 >= $2 THEN NOW() + ($3::text || ' minutes')::interval
         ELSE locked_until
       END,
       updated_at = NOW()
     WHERE user_id = $1 AND purpose = $4 AND used_at IS NULL
     RETURNING *`,
    [userId, maxAttempts, String(lockMinutes), purpose]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markUsedAt(userId, purpose = PURPOSE_FORGOT_PASSWORD) {
  const res = await query(
    `UPDATE ${TABLE}
     SET used_at = NOW(), updated_at = NOW()
     WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL
     RETURNING *`,
    [userId, purpose]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deleteByUserId(userId) {
  await query(`DELETE FROM ${TABLE} WHERE user_id = $1`, [userId]);
}

/**
 * Remove stale OTP rows (expired longer than retention window).
 * @returns {Promise<number>} deleted row count
 */
async function deleteExpiredOlderThanDays(retentionDays = 7) {
  const days = Math.max(1, parseInt(String(retentionDays), 10) || 7);
  const res = await query(
    `DELETE FROM ${TABLE}
     WHERE expires_at < NOW() - ($1::text || ' days')::interval`,
    [String(days)]
  );
  return res.rowCount ?? 0;
}

module.exports = {
  PURPOSE_FORGOT_PASSWORD,
  upsertOtp,
  findActiveByUserId,
  incrementVerifyAttemptsAndMaybeLock,
  markUsedAt,
  deleteByUserId,
  deleteExpiredOlderThanDays,
};
