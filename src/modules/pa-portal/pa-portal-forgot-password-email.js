const { sendMail } = require('../../infrastructure/email/ses.service');
const logger = require('../../infrastructure/logger/logger');

async function sendPaPortalPasswordResetOtpEmail({ to, contactName, otp, validMinutes }) {
  const name = String(contactName || '').trim() || 'there';
  const mins = Number(validMinutes) > 0 ? Number(validMinutes) : 10;

  const text = [
    `Hello ${name},`,
    '',
    'You requested a password reset for your Company Bureau PA Client Portal account.',
    '',
    `Your verification code is: ${otp}`,
    '',
    `This code is valid for ${mins} minutes.`,
    '',
    'If you did not request this, you can ignore this email.',
    '',
    'Best regards,',
    'Company Bureau',
  ].join('\n');

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: sans-serif; line-height: 1.5; color: #111;">
  <p>Hello ${name},</p>
  <p>You requested a password reset for your Company Bureau PA Client Portal account.</p>
  <p style="font-size: 22px; letter-spacing: 4px; font-weight: bold; margin: 24px 0;">${otp}</p>
  <p>This verification code is valid for <strong>${mins} minutes</strong>.</p>
  <p style="color: #666; font-size: 14px;">If you did not request this, you can ignore this email.</p>
  <p>Best regards,<br/>Company Bureau</p>
</body>
</html>`;

  try {
    const result = await sendMail({
      to,
      subject: 'Company Bureau PA Portal – Password reset verification code',
      text,
      html,
    });
    if (result?.skipped) {
      const err = new Error('Email service is not configured. Unable to send verification code.');
      err.statusCode = 503;
      throw err;
    }
    return result;
  } catch (err) {
    logger.warn('Failed to send PA portal password reset OTP email', { to, error: err.message });
    throw err;
  }
}

module.exports = { sendPaPortalPasswordResetOtpEmail };
