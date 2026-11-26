const { normalizeId, sameId } = require('../../shared/utils/id.util.js');
/**
 * Attachment download: fetch live from Microsoft Graph, stream to client. No S3 or DB binary storage.
 * Production: validate CRM user owns mailbox for PERSONAL; never store file or binary in DB.
 */

const incomingEmailRepo = require('../../database/repositories/incoming-email.repository');
const emailAttachmentRepo = require('../../database/repositories/email-attachment.repository');
const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const outlookService = require('../../integrations/outlook/outlook.service');
const { resolveAccessTokenForMailbox } = require('./services/email-body-resolver.service');
const { pipeRemoteStreamToResponse } = require('../../shared/utils/stream-response.util');
const logger = require('../../infrastructure/logger/logger');
const { pool } = require('../../config/database');

async function resolveAttachmentRow(emailId, attachmentId) {
  const client = await pool.connect();
  try {
    const attachment = await emailAttachmentRepo.findById(client, attachmentId);
    if (!attachment || !sameId(attachment.emailId, emailId)) return null;
    return attachment;
  } finally {
    client.release();
  }
}

/**
 * Resolve email and attachment; return metadata and mailbox/message ids for Graph. Returns null if not found.
 */
async function getAttachmentMeta(emailId, attachmentId) {
  const client = await pool.connect();
  try {
    const email = await incomingEmailRepo.findById(client, emailId);
    if (!email) return null;
    const attachment = await emailAttachmentRepo.findById(client, attachmentId);
    if (!attachment || !sameId(attachment.emailId, emailId)) return null;
    const mailboxEmail = email.mailboxEmail || (outlookService.config && outlookService.config.leadInboxEmail);
    const messageGraphId = email.messageGraphId || email.outlookMessageId;
    if (!mailboxEmail || !messageGraphId) return null;
    return {
      attachment,
      email,
      mailboxEmail,
      messageGraphId,
      attachmentGraphId: attachment.attachmentGraphId,
    };
  } finally {
    client.release();
  }
}

function scheduleMessageGraphIdRepair(emailId, newGraphId, oldGraphId) {
  if (!emailId || !newGraphId || newGraphId === oldGraphId) return;
  setImmediate(async () => {
    const db = await pool.connect();
    try {
      await incomingEmailRepo.updateMessageGraphId(db, emailId, newGraphId);
    } catch (repairErr) {
      logger.debug('scheduleMessageGraphIdRepair failed', { emailId, error: repairErr.message });
    } finally {
      db.release();
    }
  });
}

async function resolveMessageGraphIdForDownload(email, access) {
  const mailboxEmail = email.mailboxEmail || outlookService.config?.leadInboxEmail || null;
  const storedGraphId = email.messageGraphId || email.outlookMessageId || null;
  const conversationId = email.conversationId || null;
  if (!mailboxEmail || !storedGraphId || !access?.accessToken) {
    return { mailboxEmail, messageGraphId: storedGraphId };
  }

  try {
    await outlookService.getMessageWithToken(
      access.accessToken,
      access.mailboxEmail || mailboxEmail,
      storedGraphId
    );
    return { mailboxEmail: access.mailboxEmail || mailboxEmail, messageGraphId: storedGraphId };
  } catch (err) {
    if (err.statusCode !== 404 || !conversationId) {
      return { mailboxEmail: access.mailboxEmail || mailboxEmail, messageGraphId: storedGraphId };
    }
    const direction = String(email.direction || '').toUpperCase();
    const graphMsg = await outlookService.findMessageInConversationWithToken(
      access.accessToken,
      access.mailboxEmail || mailboxEmail,
      conversationId,
      {
        receivedAt: email.receivedAt,
        fullBody: false,
        ...(direction === 'OUTBOUND' ? { receivedAtOnly: true } : { subject: email.subject }),
      }
    );
    if (graphMsg?.id && graphMsg.id !== storedGraphId) {
      scheduleMessageGraphIdRepair(email.id, graphMsg.id, storedGraphId);
    }
    return {
      mailboxEmail: access.mailboxEmail || mailboxEmail,
      messageGraphId: graphMsg?.id || storedGraphId,
    };
  }
}

async function streamGraphAttachment(res, access, mailboxEmail, messageGraphId, attachment, attachmentGraphId) {
  const { stream, contentType, contentLength } = await outlookService.getAttachmentContentWithToken(
    access.accessToken,
    access.mailboxEmail || mailboxEmail,
    messageGraphId,
    attachmentGraphId
  );
  await pipeRemoteStreamToResponse(res, stream, {
    contentType: attachment.contentType || contentType || 'application/octet-stream',
    fileName: attachment.fileName || 'attachment',
    contentLength,
  });
}

/**
 * Ensure authenticated CRM user is allowed to access this email's attachment.
 * For PERSONAL mailboxes (in outlook_mailboxes), mailbox must belong to userId. SYSTEM/shared use app token.
 * @returns {Promise<boolean>} true if allowed
 */
async function validateAttachmentAccess(emailId, attachmentId, userId) {
  const meta = await getAttachmentMeta(emailId, attachmentId);
  if (!meta) return false;
  if (!userId) return true;
  const mailboxEmail = meta.email.mailboxEmail;
  if (!mailboxEmail) return true;
  const client = await pool.connect();
  try {
    const mailbox = await outlookMailboxRepo.findByEmail(client, mailboxEmail);
    if (!mailbox) return true;
    if (mailbox.userId != null && !sameId(mailbox.userId, userId)) {
      return false;
    }
    return true;
  } finally {
    client.release();
  }
}

/**
 * Stream attachment content from Graph to the provided response (res).
 * Validates CRM user owns mailbox (if PERSONAL) when userId is provided.
 * Sets Content-Type and Content-Disposition. Never stores file locally or in DB.
 */
async function streamAttachmentToResponse(emailId, attachmentId, res, options = {}) {
  const userId = options.userId ?? null;
  const allowed = await validateAttachmentAccess(emailId, attachmentId, userId);
  if (!allowed) return false;
  const meta = await getAttachmentMeta(emailId, attachmentId);
  if (!meta) return false;

  const { attachment, email, attachmentGraphId } = meta;
  const mailboxEmail = email.mailboxEmail || outlookService.config?.leadInboxEmail || null;
  if (!mailboxEmail || !attachmentGraphId) return false;

  const access = await resolveAccessTokenForMailbox(mailboxEmail, userId);
  if (!access?.accessToken) return false;

  const graphTarget = await resolveMessageGraphIdForDownload(email, access);
  const messageGraphId = graphTarget.messageGraphId;
  if (!messageGraphId) return false;

  try {
    await streamGraphAttachment(
      res,
      access,
      graphTarget.mailboxEmail || mailboxEmail,
      messageGraphId,
      attachment,
      attachmentGraphId
    );
    return true;
  } catch (err) {
    if (err.statusCode !== 404) throw err;
    return false;
  }
}

module.exports = {
  getAttachmentMeta,
  resolveAttachmentRow,
  validateAttachmentAccess,
  streamAttachmentToResponse,
};
