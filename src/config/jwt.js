require('dotenv').config();

/**
 * JWT configuration. All secrets from environment.
 * Supports secret rotation: verify with current, then old secret as fallback.
 */
module.exports = {
  accessToken: {
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    secret: process.env.JWT_SECRET,
  },
  refreshToken: {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    secret: process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
  },
  /** Invite / welcome email set-password link (one-time token). */
  setPasswordToken: {
    expiresIn: process.env.JWT_SET_PASSWORD_EXPIRES_IN || '24h',
  },
  /** For secret rotation: verify access token with current or old secret */
  secrets: {
    current: process.env.JWT_SECRET,
    old: process.env.JWT_SECRET_OLD || null,
  },
};
