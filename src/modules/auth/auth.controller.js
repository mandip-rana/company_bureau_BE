const authService = require('./auth.service');
const forgotPasswordService = require('./forgot-password.service');
const authValidation = require('./auth.validation');
const constants = require('../../shared/constants');
const { recordAuthAuditEvent } = require('../../infrastructure/request-context/auth-audit.util');
const { hashForLogs } = require('../../infrastructure/request-context/ip-hash.util');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

async function login(req, res, handleResponse) {
  const errors = authValidation.validateLogin(req.body);
  if (errors.length)
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  try {
    const result = await authService.login(req.body.email.trim(), req.body.password);
    const data = {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: result.expiresIn,
      permissions: result.permissions ?? [],
      user: {
        id: result.user.id,
        email: result.user.email,
        first_name: result.user.first_name,
        last_name: result.user.last_name,
        role: result.user.role,
        roles: result.user.roles,
        profile_image_url: result.user.profile_image_url ?? null,
      },
    };
    handleResponse(res, constants.HTTP_STATUS.OK, 'Signed in successfully', data);
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        userId: String(result.user.id),
        action: 'login_success',
        success: true,
      },
      req
    );
  } catch (err) {
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        action: 'login_failed',
        success: false,
        failureReason: err.message,
        metadata: { emailHash: hashForLogs(req.body?.email) },
      },
      req
    );
    sendError(res, handleResponse, err);
  }
}

async function register(req, res, handleResponse) {
  const errors = authValidation.validateRegister(req.body);
  if (errors.length)
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  try {
    const payload = {
      email: req.body.email.trim(),
      password: req.body.password,
      role: req.body.role,
      first_name: req.body.first_name,
      last_name: req.body.last_name,
    };
    if (req.body.role === constants.ROLES.AGENT) {
      payload.department_id =
        req.body.department_id ;
    }
    const result = await authService.register(payload);
    const data = {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: result.expiresIn,
      user: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
        first_name: result.user.first_name,
        last_name: result.user.last_name,
      },
    };
    handleResponse(res, constants.HTTP_STATUS.CREATED, 'Signed up successfully', data);
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        userId: String(result.user.id),
        action: 'signup_success',
        success: true,
      },
      req
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function refresh(req, res, handleResponse) {
  const errors = authValidation.validateRefreshBody(req.body);
  if (errors.length)
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  try {
    const result = await authService.refresh(req.body.refreshToken);
    const data = {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      expiresIn: result.expiresIn,
      user: {
        id: result.user.id,
        email: result.user.email,
        role: result.user.role,
        first_name: result.user.first_name,
        last_name: result.user.last_name,
      },
    };
    handleResponse(res, constants.HTTP_STATUS.OK, 'Token refreshed', data);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function logout(req, res, handleResponse) {
  if (!req.user || !req.user.userId)
    return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Not authenticated', null);
  try {
    await authService.logout(req.user.userId);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Logged out', null);
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        userId: String(req.user.userId),
        action: 'logout',
        success: true,
      },
      req
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function setPassword(req, res, handleResponse) {
  const errors = [];
  if (!req.body || typeof req.body !== 'object') errors.push('Body required');
  if (!req.body.token) errors.push('token is required');
  if (!req.body.newPassword) errors.push('newPassword is required');
  if (errors.length)
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  try {
    await authService.setPasswordWithToken(req.body.token.trim(), req.body.newPassword);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Password set successfully. You can now sign in.',
      null
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function forgotPasswordRequestOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordEmail(req.body);
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await forgotPasswordService.requestOtp(req.body.email);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      forgotPasswordService.OTP_SENT_MESSAGE,
      data
    );
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        action: 'password_reset_requested',
        success: true,
        metadata: { emailHash: hashForLogs(req.body?.email) },
      },
      req
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function forgotPasswordResendOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordEmail(req.body);
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await forgotPasswordService.resendOtp(req.body.email);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      forgotPasswordService.OTP_SENT_MESSAGE,
      data
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function forgotPasswordVerifyOtp(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordOtp(req.body);
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    const data = await forgotPasswordService.verifyOtp(req.body.email, req.body.otp);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Verification code confirmed. You may reset your password.',
      data
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function forgotPasswordReset(req, res, handleResponse) {
  const errors = authValidation.validateForgotPasswordReset(req.body);
  if (errors.length) {
    return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, errors.join('; '), null);
  }
  try {
    await forgotPasswordService.resetPassword(req.body.resetToken, req.body.newPassword);
    handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      'Password reset successfully. You can now sign in.',
      null
    );
    await recordAuthAuditEvent(
      {
        portal: 'crm',
        action: 'password_reset_completed',
        success: true,
      },
      req
    );
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

module.exports = {
  login,
  register,
  refresh,
  logout,
  setPassword,
  forgotPasswordRequestOtp,
  forgotPasswordResendOtp,
  forgotPasswordVerifyOtp,
  forgotPasswordReset,
};
