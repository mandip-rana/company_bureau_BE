const refreshTokenRepository = require('../../database/repositories/refresh-token.repository');
const jwtService = require('./jwt.service');

/**
 * Create and store hashed refresh token; return raw token for client (one-time).
 */
function createRefreshToken(userId) {
  const raw = jwtService.signRefreshToken({ userId });
  const tokenHash = jwtService.hashRefreshToken(raw);
  const decoded = jwtService.verifyRefreshToken(raw);
  const expiresAt = new Date(decoded.exp * 1000);
  return refreshTokenRepository
    .create({ userId, tokenHash, expiresAt })
    .then(() => raw);
}

/**
 * Validate refresh token: verify JWT and check DB (hashed, not revoked, not expired).
 * Returns payload { userId } on success. Implements rotation: old token is revoked.
 */
async function validateAndRotate(refreshToken) {
  const decoded = jwtService.verifyRefreshToken(refreshToken);
  const tokenHash = jwtService.hashRefreshToken(refreshToken);
  const stored = await refreshTokenRepository.findByTokenHash(tokenHash);
  if (!stored) return null;

  const newRaw = jwtService.signRefreshToken({ userId: decoded.userId });
  const newHash = jwtService.hashRefreshToken(newRaw);
  const newDecoded = jwtService.verifyRefreshToken(newRaw);
  const newExpiresAt = new Date(newDecoded.exp * 1000);

  const newStored = await refreshTokenRepository.create({
    userId: decoded.userId,
    tokenHash: newHash,
    expiresAt: newExpiresAt,
  });
  await refreshTokenRepository.revokeById(stored.id, newStored.id);

  return { userId: decoded.userId, newRefreshToken: newRaw };
}

/**
 * Revoke all refresh tokens for a user (logout from all devices).
 */
function revokeAllForUser(userId) {
  return refreshTokenRepository.revokeAllForUser(userId);
}

module.exports = {
  createRefreshToken,
  validateAndRotate,
  revokeAllForUser,
};
