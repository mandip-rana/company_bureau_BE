const jwt = require('jsonwebtoken');
const jwtConfig = require('../../config/jwt');

const PA_PORTAL_TOKEN_TYPE = 'pa_portal';
const PA_PORTAL_RESET_PASSWORD_TYPE = 'pa_portal_reset_password';
const RESET_PASSWORD_EXPIRY = process.env.PASSWORD_RESET_TOKEN_EXPIRES_IN || '15m';

function signPaPortalAccessToken({ paClientId, email }) {
  const secret = jwtConfig.accessToken.secret;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return jwt.sign(
    {
      type: PA_PORTAL_TOKEN_TYPE,
      paClientId: String(paClientId),
      email: String(email || ''),
      sub: String(paClientId),
    },
    secret,
    { expiresIn: process.env.PA_PORTAL_JWT_EXPIRES_IN || '8h' }
  );
}

function verifyPaPortalAccessToken(token) {
  const secret = jwtConfig.secrets?.current || jwtConfig.accessToken.secret;
  const decoded = jwt.verify(token, secret);
  if (decoded.type !== PA_PORTAL_TOKEN_TYPE || !decoded.paClientId) {
    throw new Error('Invalid PA portal token');
  }
  return decoded;
}

function signPaPortalResetPasswordToken(paClientId) {
  const secret = jwtConfig.accessToken.secret;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return jwt.sign(
    { paClientId: String(paClientId), type: PA_PORTAL_RESET_PASSWORD_TYPE },
    secret,
    { expiresIn: RESET_PASSWORD_EXPIRY }
  );
}

function verifyPaPortalResetPasswordToken(token) {
  const secret = jwtConfig.secrets?.current || jwtConfig.accessToken.secret;
  const decoded = jwt.verify(token, secret);
  if (decoded.type !== PA_PORTAL_RESET_PASSWORD_TYPE || !decoded.paClientId) {
    throw new Error('Invalid PA portal reset token');
  }
  return decoded;
}

module.exports = {
  PA_PORTAL_TOKEN_TYPE,
  PA_PORTAL_RESET_PASSWORD_TYPE,
  signPaPortalAccessToken,
  verifyPaPortalAccessToken,
  signPaPortalResetPasswordToken,
  verifyPaPortalResetPasswordToken,
};
