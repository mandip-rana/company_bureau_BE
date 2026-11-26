const { query } = require('../index');

async function create({ userId, tokenHash, expiresAt }) {
  const res = await query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     RETURNING id, user_id, expires_at, created_at`,
    [userId, tokenHash, expiresAt]
  );
  return res.rows[0];
}

async function findByTokenHash(tokenHash) {
  const res = await query(
    `SELECT id, user_id, expires_at, revoked_at, replaced_by, created_at
     FROM refresh_tokens
     WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()`,
    [tokenHash]
  );
  return res.rows[0] || null;
}

async function revokeById(id, replacedBy = null) {
  await query(
    'UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1',
    [id, replacedBy]
  );
}

async function revokeAllForUser(userId) {
  await query(
    'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [userId]
  );
}

module.exports = {
  create,
  findByTokenHash,
  revokeById,
  revokeAllForUser,
};
