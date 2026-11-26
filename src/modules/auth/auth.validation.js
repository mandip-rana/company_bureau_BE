const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 10;

// Common weak passwords / patterns
const WEAK_PASSWORDS = [
  '123456',
  '123456789',
  'password',
  'password123',
  'abcdef',
  'qwerty',
  '111111',
  '000000',
];

function validatePassword(password) {
  const errors = [];

  if (!password || typeof password !== 'string') {
    errors.push('password is required');
    return errors;
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long`);
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter (A-Z)');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter (a-z)');
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number (0-9)');
  }

  if (!/[!@#$%^&*()_\-+=\[\]{}|;:,.<>?]/.test(password)) {
    errors.push('Password must contain at least one special character');
  }

  const lowerPassword = password.toLowerCase();

  // Block weak exact passwords
  if (WEAK_PASSWORDS.includes(lowerPassword)) {
    errors.push('Password is too common or weak');
  }

  // Block repeated characters (e.g., 11111111, aaaaaaaa)
  if (/(.)\1{4,}/.test(password)) {
    errors.push('Password contains repeated characters');
  }

  // Block sequential numbers (e.g., 123456789)
  if (/123456|234567|345678|456789/.test(password)) {
    errors.push('Password contains sequential numbers');
  }

  return errors;
}

function validateLogin(body) {
  const errors = [];

  if (!body.email || typeof body.email !== 'string') {
    errors.push('email is required');
  } else if (!EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be valid');
  }

  if (!body.password || typeof body.password !== 'string') {
    errors.push('password is required');
  }

  return errors;
}

function validateRegister(body) {
  const errors = [];

  if (!body.email || typeof body.email !== 'string') {
    errors.push('email is required');
  } else if (!EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be valid');
  }

  errors.push(...validatePassword(body.password));

  // If role is provided, just ensure it's a non-empty string; actual role existence is managed in DB.
  if (body.role !== undefined && body.role !== null) {
    if (typeof body.role !== 'string' || !body.role.trim()) {
      errors.push('role must be a non-empty string when provided');
    }
  }

  const deptId = body.department_id;
  if (
    body.role === constants.ROLES.AGENT &&
    deptId !== undefined &&
    deptId !== null &&
    deptId !== '' &&
    !isValidId(deptId)
  ) {
    errors.push('department_id must be a valid id');
  }

  return errors;
}

function validateForgotPasswordEmail(body) {
  const errors = [];
  if (!body?.email || typeof body.email !== 'string') {
    errors.push('email is required');
  } else if (!EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be valid');
  }
  return errors;
}

function validateForgotPasswordOtp(body) {
  const errors = validateForgotPasswordEmail(body);
  const otp = body?.otp != null ? String(body.otp).trim() : '';
  if (!otp) {
    errors.push('otp is required');
  } else if (!/^\d{6}$/.test(otp)) {
    errors.push('otp must be a 6-digit code');
  }
  return errors;
}

function validateForgotPasswordReset(body) {
  const errors = [];
  if (!body?.resetToken || typeof body.resetToken !== 'string' || !body.resetToken.trim()) {
    errors.push('resetToken is required');
  }
  errors.push(...validatePassword(body?.newPassword));
  return errors;
}

function validateRefreshBody(body) {
  const errors = [];

  if (!body.refreshToken || typeof body.refreshToken !== 'string') {
    errors.push('refreshToken is required');
  }

  return errors;
}

module.exports = {
  validateLogin,
  validateRegister,
  validateRefreshBody,
  validatePassword,
  validateForgotPasswordEmail,
  validateForgotPasswordOtp,
  validateForgotPasswordReset,
  MIN_PASSWORD_LENGTH,
};
