const crypto = require('crypto');
const { pool } = require('../../config/database');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paPasswordResetOtpRepo = require('../../database/repositories/pa-password-reset-otp.repository');
const otpHashService = require('../auth/otp-hash.service');
const passwordService = require('../auth/password.service');
const authValidation = require('../auth/auth.validation');
const paPortalJwt = require('./pa-portal-jwt.service');
const { sendPaPortalPasswordResetOtpEmail } = require('./pa-portal-forgot-password-email');
const constants = require('../../shared/constants');

const OTP_LENGTH = 6;
const OTP_EXPIRY_MINUTES = parseInt(process.env.PASSWORD_RESET_OTP_EXPIRY_MINUTES || '10', 10);
const RESEND_COOLDOWN_SECONDS = parseInt(
  process.env.PASSWORD_RESET_OTP_RESEND_COOLDOWN_SECONDS || '60',
  10
);
const MAX_VERIFY_ATTEMPTS = parseInt(process.env.PASSWORD_RESET_OTP_MAX_VERIFY_ATTEMPTS || '5', 10);
const VERIFY_LOCK_MINUTES = parseInt(process.env.PASSWORD_RESET_OTP_VERIFY_LOCK_MINUTES || '10', 10);

const OTP_SENT_MESSAGE = 'Verification code sent to your email';
const GENERIC_VERIFY_FAIL_MESSAGE = 'Invalid or expired verification code';

function normalizeEmail(email) {
  return String(email || '').trim();
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
}

function otpExpiresAt() {
  return new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
}

function otpSentPayload(email) {
  return {
    email,
    otpExpiresIn: `${OTP_EXPIRY_MINUTES} minutes`,
    resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
  };
}

function resendCooldownError(existing) {
  const now = Date.now();
  if (existing?.lockedUntil && new Date(existing.lockedUntil).getTime() > now) {
    const wait = Math.max(1, Math.ceil((new Date(existing.lockedUntil).getTime() - now) / 1000));
    const err = new Error(`Please wait ${wait} seconds before trying again`);
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    return err;
  }
  if (existing?.resendAvailableAt && new Date(existing.resendAvailableAt).getTime() > now) {
    const wait = Math.max(1, Math.ceil((new Date(existing.resendAvailableAt).getTime() - now) / 1000));
    const err = new Error(`Please wait ${wait} seconds before requesting another code`);
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    return err;
  }
  const err = new Error('Please wait before requesting another code');
  err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
  return err;
}

function isResendBlocked(row) {
  if (!row) return false;
  if (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()) return true;
  if (row.resendAvailableAt && new Date(row.resendAvailableAt).getTime() > Date.now()) return true;
  return false;
}

async function resolveActivePaClientForPasswordReset(email) {
  const client = await pool.connect();
  try {
    const row = await paClientRepo.findByEmailNormalized(client, normalizeEmail(email));
    if (!row) {
      const err = new Error('No account found with this email address');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (!row.isActive) {
      const err = new Error('This account is disabled. Contact Company Bureau support.');
      err.statusCode = constants.HTTP_STATUS.FORBIDDEN;
      throw err;
    }
    return row;
  } finally {
    client.release();
  }
}

async function issueAndEmailOtp(paClient) {
  const existing = await paPasswordResetOtpRepo.findActiveByPaClientId(paClient.id);
  if (isResendBlocked(existing)) {
    return false;
  }

  const otp = generateSixDigitOtp();
  const otpHash = await otpHashService.hashOtp(otp);
  const expiresAt = otpExpiresAt();

  await paPasswordResetOtpRepo.upsertOtp({
    paClientId: paClient.id,
    email: paClient.email,
    otpHash,
    expiresAt,
    resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
  });

  await sendPaPortalPasswordResetOtpEmail({
    to: paClient.email,
    contactName: paClient.contactName || paClient.firmName,
    otp,
    validMinutes: OTP_EXPIRY_MINUTES,
  });

  return true;
}

async function requestOtp(email) {
  const paClient = await resolveActivePaClientForPasswordReset(email);
  const sent = await issueAndEmailOtp(paClient);
  if (!sent) {
    const existing = await paPasswordResetOtpRepo.findActiveByPaClientId(paClient.id);
    throw resendCooldownError(existing);
  }
  return otpSentPayload(paClient.email);
}

async function resendOtp(email) {
  const paClient = await resolveActivePaClientForPasswordReset(email);
  const existing = await paPasswordResetOtpRepo.findActiveByPaClientId(paClient.id);
  if (isResendBlocked(existing)) {
    throw resendCooldownError(existing);
  }
  await issueAndEmailOtp(paClient);
  return otpSentPayload(paClient.email);
}

function isVerifyLocked(row) {
  return row?.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now();
}

async function verifyOtp(email, otp) {
  const client = await pool.connect();
  try {
    const paClient = await paClientRepo.findByEmailNormalized(client, normalizeEmail(email));

    const fail = () => {
      const err = new Error(GENERIC_VERIFY_FAIL_MESSAGE);
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    };

    if (!paClient || !paClient.isActive) {
      fail();
    }

    const row = await paPasswordResetOtpRepo.findActiveByPaClientId(paClient.id);
    if (!row) fail();
    if (row.usedAt) fail();
    if (isVerifyLocked(row)) fail();
    if (new Date(row.expiresAt).getTime() <= Date.now()) fail();

    const otpStr = String(otp || '').trim();
    const valid = await otpHashService.compareOtp(otpStr, row.otpHash);
    if (!valid) {
      await paPasswordResetOtpRepo.incrementVerifyAttemptsAndMaybeLock({
        paClientId: paClient.id,
        maxAttempts: MAX_VERIFY_ATTEMPTS,
        lockMinutes: VERIFY_LOCK_MINUTES,
      });
      fail();
    }

    const marked = await paPasswordResetOtpRepo.markUsedAt(paClient.id);
    if (!marked) fail();

    const resetToken = paPortalJwt.signPaPortalResetPasswordToken(paClient.id);
    const expiresIn = process.env.PASSWORD_RESET_TOKEN_EXPIRES_IN || '15m';

    return {
      resetToken,
      expiresIn,
      email: paClient.email,
    };
  } finally {
    client.release();
  }
}

function rethrowJwtError(err) {
  if (err?.name === 'TokenExpiredError') {
    throw Object.assign(
      new Error('Password reset session expired. Please verify your code again.'),
      { statusCode: constants.HTTP_STATUS.UNAUTHORIZED }
    );
  }
  if (err?.name === 'JsonWebTokenError') {
    throw Object.assign(new Error('Invalid or expired reset token'), {
      statusCode: constants.HTTP_STATUS.UNAUTHORIZED,
    });
  }
  throw err;
}

async function resetPassword(resetToken, newPassword) {
  const passwordErrors = authValidation.validatePassword(newPassword);
  if (passwordErrors.length) {
    const err = new Error(passwordErrors.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  let decoded;
  try {
    decoded = paPortalJwt.verifyPaPortalResetPasswordToken(String(resetToken || '').trim());
  } catch (e) {
    rethrowJwtError(e);
  }

  const db = await pool.connect();
  try {
    const row = await paClientRepo.findById(db, decoded.paClientId);
    if (!row || !row.isActive) {
      const err = new Error('PA client account not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const passwordHash = await passwordService.hash(newPassword);
    await paClientRepo.updatePassword(db, row.id, {
      passwordHash,
      mustChangePassword: false,
    });
    await paPasswordResetOtpRepo.deleteByPaClientId(row.id);
    return { ok: true };
  } finally {
    db.release();
  }
}

module.exports = {
  requestOtp,
  resendOtp,
  verifyOtp,
  resetPassword,
  OTP_SENT_MESSAGE,
  GENERIC_VERIFY_FAIL_MESSAGE,
};
