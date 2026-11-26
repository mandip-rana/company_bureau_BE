const express = require('express');
const rateLimit = require('express-rate-limit');
const authController = require('./auth.controller');
const authMiddleware = require('../../middleware/auth.middleware');

const router = express.Router();

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.FORGOT_PASSWORD_RATE_LIMIT_MAX || '20', 10),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      status: 429,
      message: 'Too many password reset attempts. Please try again later.',
      data: null,
    });
  },
});

/**
 * Standard auth API response: { status, message, data }.
 * Use for signin, signup, refresh, logout, and dev token.
 */
const handleResponse = (res, status, message, data = null) => {
  res.status(status).json({
    status,
    message,
    data,
  });
};

// Public – Signin & Signup
router.post('/signin', (req, res) => authController.login(req, res, handleResponse));
router.post('/signup', (req, res) => authController.register(req, res, handleResponse));
router.post('/refresh', (req, res) => authController.refresh(req, res, handleResponse));
router.post('/set-password', (req, res) => authController.setPassword(req, res, handleResponse));

router.post('/forgot-password/request-otp', forgotPasswordLimiter, (req, res) =>
  authController.forgotPasswordRequestOtp(req, res, handleResponse)
);
router.post('/forgot-password/resend-otp', forgotPasswordLimiter, (req, res) =>
  authController.forgotPasswordResendOtp(req, res, handleResponse)
);
router.post('/forgot-password/verify-otp', forgotPasswordLimiter, (req, res) =>
  authController.forgotPasswordVerifyOtp(req, res, handleResponse)
);
router.post('/forgot-password/reset-password', forgotPasswordLimiter, (req, res) =>
  authController.forgotPasswordReset(req, res, handleResponse)
);

// Protected
router.post('/logout', authMiddleware, (req, res) =>
  authController.logout(req, res, handleResponse)
);

module.exports = router;
module.exports.handleResponse = handleResponse;
