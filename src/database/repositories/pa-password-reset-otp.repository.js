const { query } = require('../index');
const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'pa_password_reset_otps';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    paClientId: normalizeId(row.pa_client_id),
    email: row.email,
    otpHash: row.otp_hash,
    expiresAt: row.expires_at,
    resendAvailableAt: row.resend_available_at,
    verifyAttempts: row.verify_attempts ?? 0,
    lockedUntil: row.locked_until,
    usedAt: row.used_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resendAvailableAtFromCooldown(cooldownSeconds) {
  return new Date(Date.now() + cooldownSeconds * 1000);
}

async function upsertOtp({ paClientId, email, otpHash, expiresAt, resendCooldownSeconds }) {
  const resendAvailableAt = resendAvailableAtFromCooldown(resendCooldownSeconds);
  const res = await query(
    `INSERT INTO ${TABLE} (
       pa_client_id, email, otp_hash, expires_at, resend_available_at,
       verify_attempts, locked_until, used_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, 0, NULL, NULL, NOW())
     ON CONFLICT (pa_client_id) DO UPDATE SET
       email = EXCLUDED.email,
       otp_hash = EXCLUDED.otp_hash,
       expires_at = EXCLUDED.expires_at,
       resend_available_at = EXCLUDED.resend_available_at,
       verify_attempts = 0,
       locked_until = NULL,
       used_at = NULL,
       updated_at = NOW()
     RETURNING *`,
    [paClientId, email, otpHash, expiresAt, resendAvailableAt]
  );
  return toRow(res.rows[0]);
}

async function findActiveByPaClientId(paClientId) {
  const res = await query(
    `SELECT * FROM ${TABLE}
     WHERE pa_client_id = $1 AND used_at IS NULL`,
    [paClientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function incrementVerifyAttemptsAndMaybeLock({ paClientId, maxAttempts, lockMinutes }) {
  const res = await query(
    `UPDATE ${TABLE}
     SET
       verify_attempts = verify_attempts + 1,
       locked_until = CASE
         WHEN verify_attempts + 1 >= $2 THEN NOW() + ($3::text || ' minutes')::interval
         ELSE locked_until
       END,
       updated_at = NOW()
     WHERE pa_client_id = $1 AND used_at IS NULL
     RETURNING *`,
    [paClientId, maxAttempts, String(lockMinutes)]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markUsedAt(paClientId) {
  const res = await query(
    `UPDATE ${TABLE}
     SET used_at = NOW(), updated_at = NOW()
     WHERE pa_client_id = $1 AND used_at IS NULL
     RETURNING *`,
    [paClientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function deleteByPaClientId(paClientId) {
  await query(`DELETE FROM ${TABLE} WHERE pa_client_id = $1`, [paClientId]);
}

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
  upsertOtp,
  findActiveByPaClientId,
  incrementVerifyAttemptsAndMaybeLock,
  markUsedAt,
  deleteByPaClientId,
  deleteExpiredOlderThanDays,
};
