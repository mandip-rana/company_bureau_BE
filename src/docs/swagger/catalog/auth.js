const { defineModule, jsonBody } = require('../helpers');

module.exports = defineModule({
  tag: 'Auth',
  description:
    'Sign-in, sign-up, token refresh, and logout. Most CRM routes require a JWT from sign-in.',
  basePath: '/auth',
  endpoints: [
    {
      method: 'post',
      path: '/signin',
      summary: 'Sign in',
      description: 'Authenticate with email and password. Returns access + refresh tokens and user profile.',
      secured: false,
      requestBody: jsonBody('#/components/schemas/AuthSignInRequest'),
      responses: {
        200: {
          description: 'Signed in',
          content: {
            'application/json': {
              example: {
                status: 200,
                message: 'Signed in successfully',
                data: {
                  accessToken: '<jwt>',
                  refreshToken: '<jwt>',
                  expiresIn: 3600,
                  permissions: [],
                  user: { id: 1, email: 'agent@companybureau.ie', role: 'agent' },
                },
              },
            },
          },
        },
      },
    },
    {
      method: 'post',
      path: '/signup',
      summary: 'Register user',
      description: 'Create a new CRM user (admin/setup flows).',
      secured: false,
      requestExample: {
        email: 'new.agent@companybureau.ie',
        password: 'SecurePass123!',
        role: 'agent',
        first_name: 'Jane',
        last_name: 'Doe',
        department_id: 22,
      },
    },
    {
      method: 'post',
      path: '/refresh',
      summary: 'Refresh access token',
      description: 'Exchange a valid refresh token for a new access token pair.',
      secured: false,
      requestExample: { refreshToken: '<refresh-jwt>' },
    },
    {
      method: 'post',
      path: '/set-password',
      summary: 'Set password',
      description: 'Complete invite / reset-password flow with a one-time token.',
      secured: false,
      requestExample: { token: '<invite-token>', newPassword: 'NewSecurePass123!' },
    },
    {
      method: 'post',
      path: '/forgot-password/request-otp',
      summary: 'Forgot password – send OTP',
      description:
        'Validates email exists (404 if not found). Sends 6-digit OTP via AWS SES when account is active.',
      secured: false,
      requestExample: { email: 'agent@companybureau.ie' },
    },
    {
      method: 'post',
      path: '/forgot-password/resend-otp',
      summary: 'Forgot password – resend OTP',
      description:
        'Same email validation as request-otp. Respects resend cooldown; 400 if called too soon.',
      secured: false,
      requestExample: { email: 'agent@companybureau.ie' },
    },
    {
      method: 'post',
      path: '/forgot-password/verify-otp',
      summary: 'Forgot password – verify OTP',
      description: 'Returns short-lived resetToken for the final password step.',
      secured: false,
      requestExample: { email: 'agent@companybureau.ie', otp: '123456' },
    },
    {
      method: 'post',
      path: '/forgot-password/reset-password',
      summary: 'Forgot password – set new password',
      description: 'Uses resetToken from verify-otp. Same password rules as registration.',
      secured: false,
      requestExample: { resetToken: '<jwt>', newPassword: 'NewSecurePass123!' },
    },
    {
      method: 'post',
      path: '/logout',
      summary: 'Logout',
      description: 'Invalidate refresh token for the current session.',
    },
  ],
});
