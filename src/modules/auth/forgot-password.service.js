const crypto = require('crypto');
const authRepository = require('./auth.repository');
const passwordResetOtpRepo = require('../../database/repositories/password-reset-otp.repository');
const otpHashService = require('./otp-hash.service');
const passwordService = require('./password.service');
const jwtService = require('./jwt.service');
const refreshTokenService = require('./refresh-token.service');
const userRepository = require('../../database/repositories/user.repository');
const { sendPasswordResetOtpEmail } = require('./forgot-password-email');
const constants = require('../../shared/constants');
const authValidation = require('./auth.validation');

const OTP_LENGTH = 6;
const OTP_EXPIRY_MINUTES = parseInt(process.env.PASSWORD_RESET_OTP_EXPIRY_MINUTES || '10', 10);
const RESEND_COOLDOWN_SECONDS = parseInt(process.env.PASSWORD_RESET_OTP_RESEND_COOLDOWN_SECONDS || '60', 10);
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

/** Validates email exists and account is active before sending OTP. */
async function resolveActiveUserForPasswordReset(email) {
  const normalized = normalizeEmail(email);
  const user = await authRepository.findUserByEmailIgnoreCase(normalized);
  if (!user) {
    const err = new Error('No account found with this email address');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }
  if (!user.is_active) {
    const err = new Error('This account is disabled. Contact your administrator.');
    err.statusCode = constants.HTTP_STATUS.FORBIDDEN;
    throw err;
  }
  return user;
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

async function issueAndEmailOtp(user) {
  const existing = await passwordResetOtpRepo.findActiveByUserId(user.id);
  if (isResendBlocked(existing)) {
    return false;
  }

  const otp = generateSixDigitOtp();
  const otpHash = await otpHashService.hashOtp(otp);
  const expiresAt = otpExpiresAt();

  await passwordResetOtpRepo.upsertOtp({
    userId: user.id,
    email: user.email,
    otpHash,
    expiresAt,
    resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
  });

  await sendPasswordResetOtpEmail({
    to: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    otp,
    validMinutes: OTP_EXPIRY_MINUTES,
  });

  return true;
}

async function requestOtp(email) {
  const user = await resolveActiveUserForPasswordReset(email);
  const sent = await issueAndEmailOtp(user);
  if (!sent) {
    const existing = await passwordResetOtpRepo.findActiveByUserId(user.id);
    throw resendCooldownError(existing);
  }
  return otpSentPayload(user.email);
}

async function resendOtp(email) {
  const user = await resolveActiveUserForPasswordReset(email);
  const existing = await passwordResetOtpRepo.findActiveByUserId(user.id);
  if (isResendBlocked(existing)) {
    throw resendCooldownError(existing);
  }
  await issueAndEmailOtp(user);
  return otpSentPayload(user.email);
}

function isVerifyLocked(row) {
  return row?.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now();
}

async function verifyOtp(email, otp) {
  const normalized = normalizeEmail(email);
  const user = await authRepository.findUserByEmailIgnoreCase(normalized);

  const fail = () => {
    const err = new Error(GENERIC_VERIFY_FAIL_MESSAGE);
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  };

  if (!user || !user.is_active) {
    fail();
  }

  const row = await passwordResetOtpRepo.findActiveByUserId(user.id);
  if (!row) fail();

  if (row.usedAt) fail();
  if (isVerifyLocked(row)) fail();
  if (new Date(row.expiresAt).getTime() <= Date.now()) fail();

  const otpStr = String(otp || '').trim();
  const valid = await otpHashService.compareOtp(otpStr, row.otpHash);
  if (!valid) {
    await passwordResetOtpRepo.incrementVerifyAttemptsAndMaybeLock({
      userId: user.id,
      maxAttempts: MAX_VERIFY_ATTEMPTS,
      lockMinutes: VERIFY_LOCK_MINUTES,
    });
    fail();
  }

  const marked = await passwordResetOtpRepo.markUsedAt(user.id);
  if (!marked) fail();

  const resetToken = jwtService.signResetPasswordToken(user.id);
  const expiresIn = process.env.PASSWORD_RESET_TOKEN_EXPIRES_IN || '15m';

  return {
    resetToken,
    expiresIn,
    email: user.email,
  };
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
    decoded = jwtService.verifyResetPasswordToken(String(resetToken || '').trim());
  } catch (e) {
    rethrowJwtError(e);
  }
  const passwordHash = await passwordService.hash(newPassword);
  const updated = await userRepository.updatePassword(decoded.userId, passwordHash);
  if (!updated) {
    const err = new Error('User not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  await passwordResetOtpRepo.deleteByUserId(decoded.userId);
  await refreshTokenService.revokeAllForUser(decoded.userId);

  return { ok: true };
}

module.exports = {
  requestOtp,
  resendOtp,
  verifyOtp,
  resetPassword,
  OTP_SENT_MESSAGE,
  GENERIC_VERIFY_FAIL_MESSAGE,
  OTP_EXPIRY_MINUTES,
  RESEND_COOLDOWN_SECONDS,
};
