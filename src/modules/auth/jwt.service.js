const jwt = require('jsonwebtoken');
const jwtConfig = require('../../config/jwt');
const crypto = require('crypto');

/**
 * Sign access token. Payload must contain userId and role.
 */
function signAccessToken(payload) {
  const secret = jwtConfig.accessToken.secret;
  if (!secret) throw new Error('JWT_SECRET is required');
  return jwt.sign(
    {
      userId: payload.userId,
      role: payload.role,
      email: payload.email,
      // Matrix RBAC role IDs (empty array when user has no roles).
      roles: Array.isArray(payload.roles) ? payload.roles : [],
    },
    secret,
    { expiresIn: jwtConfig.accessToken.expiresIn }
  );
}

/**
 * Sign refresh token (opaque or JWT). We use JWT for refresh with longer expiry.
 */
function signRefreshToken(payload) {
  const secret = jwtConfig.refreshToken.secret;
  if (!secret) throw new Error('JWT_REFRESH_SECRET or JWT_SECRET is required');
  return jwt.sign(
    { userId: payload.userId, type: 'refresh' },
    secret,
    { expiresIn: jwtConfig.refreshToken.expiresIn }
  );
}

/**
 * Verify access token. Tries current secret, then old secret (rotation).
 */
function verifyAccessToken(token) {
  const { current, old } = jwtConfig.secrets;
  if (!current) throw new Error('JWT_SECRET is required');
  try {
    return jwt.verify(token, current);
  } catch (e) {
    if (old) {
      try {
        return jwt.verify(token, old);
      } catch (_) {
        throw e;
      }
    }
    throw e;
  }
}

/**
 * Verify refresh token (same secret as refresh, no rotation for refresh in this setup).
 */
function verifyRefreshToken(token) {
  const secret = jwtConfig.refreshToken.secret;
  if (!secret) throw new Error('JWT_REFRESH_SECRET or JWT_SECRET is required');
  return jwt.verify(token, secret);
}

const SET_PASSWORD_EXPIRY = jwtConfig.setPasswordToken.expiresIn;
const RESET_PASSWORD_EXPIRY = process.env.PASSWORD_RESET_TOKEN_EXPIRES_IN || '15m';

/**
 * Sign a one-time set-password token (e.g. for new user welcome email).
 */
function signSetPasswordToken(userId) {
  const secret = jwtConfig.accessToken.secret;
  if (!secret) throw new Error('JWT_SECRET is required');
  return jwt.sign(
    { userId, type: 'set_password' },
    secret,
    { expiresIn: SET_PASSWORD_EXPIRY }
  );
}

/**
 * Verify set-password token. Returns payload { userId } or throws.
 */
function verifySetPasswordToken(token) {
  const { current } = jwtConfig.secrets;
  if (!current) throw new Error('JWT_SECRET is required');
  const decoded = jwt.verify(token, current);
  if (decoded.type !== 'set_password') throw new Error('Invalid token type');
  return decoded;
}

/**
 * Short-lived token issued after OTP verification (forgot-password reset step).
 */
function signResetPasswordToken(userId) {
  const secret = jwtConfig.accessToken.secret;
  if (!secret) throw new Error('JWT_SECRET is required');
  return jwt.sign({ userId, type: 'reset_password' }, secret, { expiresIn: RESET_PASSWORD_EXPIRY });
}

function verifyResetPasswordToken(token) {
  const { current } = jwtConfig.secrets;
  if (!current) throw new Error('JWT_SECRET is required');
  const decoded = jwt.verify(token, current);
  if (decoded.type !== 'reset_password') throw new Error('Invalid token type');
  return decoded;
}

/**
 * Hash a refresh token for storage. Never store raw refresh tokens.
 */
function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashRefreshToken,
  signSetPasswordToken,
  verifySetPasswordToken,
  signResetPasswordToken,
  verifyResetPasswordToken,
  SET_PASSWORD_EXPIRY,
};
