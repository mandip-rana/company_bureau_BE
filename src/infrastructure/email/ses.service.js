const { SESClient, SendEmailCommand, SendRawEmailCommand } = require('@aws-sdk/client-ses');
const nodemailer = require('nodemailer');
const logger = require('../logger/logger');

const region = process.env.AWS_REGION || '';
const fromEmail = process.env.SES_FROM_EMAIL || '';
const accessKeyId = process.env.AWS_ACCESS_KEY_ID || '';
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY || '';

function isConfigured() {
  return Boolean(region && accessKeyId && secretAccessKey && fromEmail);
}

let client = null;
function getClient() {
  if (!client) {
    client = new SESClient({
      region,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return client;
}

function getNoReplyAddress() {
  return process.env.NO_REPLY_EMAIL || process.env.SES_FROM_EMAIL || fromEmail;
}

function buildFromAddress(overrideFrom) {
  if (overrideFrom) return overrideFrom;
  const addr = getNoReplyAddress();
  const senderName = process.env.SES_SENDER_NAME || '';
  return senderName ? `"${senderName}" <${addr}>` : addr;
}

function normalizeToAddresses(to) {
  if (Array.isArray(to)) {
    return to.map((x) => String(x || '').trim()).filter(Boolean);
  }
  const s = String(to || '').trim();
  if (!s) return [];
  return s
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

async function sendSimpleEmail({ toAddresses, subject, text, html, from }) {
  const body = {};
  if (html) body.Html = { Data: html, Charset: 'UTF-8' };
  if (text) body.Text = { Data: text, Charset: 'UTF-8' };
  if (!body.Html && !body.Text) {
    throw new Error('html or text is required');
  }

  const result = await getClient().send(
    new SendEmailCommand({
      Source: from,
      Destination: { ToAddresses: toAddresses },
      Message: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: body,
      },
    })
  );

  return { messageId: result.MessageId || null, provider: 'ses' };
}

async function sendRawEmail({ toAddresses, subject, text, html, attachments, from }) {
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'unix',
  });

  const info = await transport.sendMail({
    from,
    to: toAddresses,
    subject,
    text: text || undefined,
    html: html || undefined,
    attachments: attachments || undefined,
  });

  const raw = Buffer.isBuffer(info.message) ? info.message : Buffer.from(info.message || '');
  if (!raw.length) {
    throw new Error('Failed to build raw email message');
  }

  const result = await getClient().send(
    new SendRawEmailCommand({
      Source: from,
      Destinations: toAddresses,
      RawMessage: { Data: raw },
    })
  );

  return { messageId: result.MessageId || null, provider: 'ses' };
}

/**
 * CRM outbound email. Returns { skipped: true } when SES is not configured.
 */
async function sendMail({ to, subject, text, html, attachments, from }) {
  if (!to || !subject) {
    throw new Error('to and subject are required');
  }
  if (!html && !text) {
    throw new Error('html or text is required');
  }

  if (!isConfigured()) {
    logger.info('SES not configured. Skipping email send.', { to, subject });
    return { skipped: true };
  }

  const toAddresses = normalizeToAddresses(to);
  if (!toAddresses.length) {
    throw new Error('to must include at least one email address');
  }

  const fromAddress = buildFromAddress(from);
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;

  const result = hasAttachments
    ? await sendRawEmail({ toAddresses, subject, text, html, attachments, from: fromAddress })
    : await sendSimpleEmail({ toAddresses, subject, text, html, from: fromAddress });

  logger.info('SES mail sent', {
    to: toAddresses,
    subject,
    messageId: result.messageId,
    hasAttachments,
  });

  return { skipped: false, ...result };
}

async function sendHtmlEmail(opts) {
  return sendMail(opts);
}

function getStatus() {
  return {
    configured: isConfigured(),
    provider: isConfigured() ? 'ses' : null,
    region: region || null,
    fromEmail: getNoReplyAddress(),
  };
}

module.exports = {
  isConfigured,
  sendMail,
  sendHtmlEmail,
  sendEmail: sendHtmlEmail,
  getNoReplyAddress,
  getStatus,
};
