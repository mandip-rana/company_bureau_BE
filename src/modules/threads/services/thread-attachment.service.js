/**
 * Thread attachments: list attachments for a thread, stream download.
 * Reuses email attachment storage and Graph streaming; validates attachment belongs to a message in the thread.
 */

const { idKey, sameId } = require('../../../shared/utils/id.util.js');
const { pool } = require('../../../config/database');
const threadRepo = require('../../../database/repositories/thread.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const emailAttachmentRepo = require('../../../database/repositories/email-attachment.repository');
const attachmentService = require('../../email/attachment.service');
const emailBodyResolver = require('../../email/services/email-body-resolver.service');

/**
 * List all attachments for messages in a thread.
 * @param {string} threadId - email_threads.id (UUID)
 * @returns {Promise<Array<{ id, emailId, messageId, fileName, contentType, size, isInline }>|null>} null if thread not found
 */
async function listAttachmentsForThread(threadId) {
  const client = await pool.connect();
  try {
    const thread = await threadRepo.findById(client, threadId);
    if (!thread) return null;
    const messages = await incomingEmailRepo.findByThreadId(client, threadId);
    const emailIds = messages.map((m) => m.id);
    if (emailIds.length === 0) return [];
    const attachments = await emailAttachmentRepo.findByEmailIds(client, emailIds);
    return attachments.map((a) => ({
      id: a.id,
      attachmentId: a.id,
      emailId: a.emailId,
      messageId: a.emailId,
      fileName: a.fileName ?? null,
      contentType: a.contentType ?? null,
      size: a.size ?? null,
      isInline: a.isInline === true,
    }));
  } finally {
    client.release();
  }
}

/**
 * Resolve attachment row for (threadId, attachmentId).
 * Accepts CRM attachment UUID or Graph attachment id within the thread.
 * @returns {Promise<{ emailId: string, attachmentId: string }|null>}
 */
async function resolveThreadAttachment(threadId, attachmentId) {
  const client = await pool.connect();
  try {
    const thread = await threadRepo.findById(client, threadId);
    if (!thread) return null;
    const messages = await incomingEmailRepo.findByThreadId(client, threadId);
    const emailIds = messages.map((m) => m.id).filter(Boolean);
    if (emailIds.length === 0) return null;

    const attachment = await emailAttachmentRepo.findByIdOrGraphIdInEmails(
      client,
      emailIds,
      attachmentId
    );
    if (!attachment) return null;
    return { emailId: attachment.emailId, attachmentId: attachment.id };
  } finally {
    client.release();
  }
}

/** @deprecated use resolveThreadAttachment */
async function resolveEmailIdForThreadAttachment(threadId, attachmentId) {
  const resolved = await resolveThreadAttachment(threadId, attachmentId);
  return resolved?.emailId ?? null;
}

function mapAttachmentForApi(row, threadId) {
  return {
    id: row.id,
    attachmentId: row.id,
    attachmentGraphId: row.attachmentGraphId ?? null,
    emailId: row.emailId,
    messageId: row.emailId,
    fileName: row.fileName ?? null,
    name: row.fileName ?? null,
    contentType: row.contentType ?? null,
    size: row.size ?? null,
    isInline: row.isInline === true,
    downloadUrl: `/api/v1/threads/${threadId}/attachments/${row.id}/download`,
  };
}

/**
 * Persist Graph attachment metadata for thread messages and expose CRM download ids.
 */
async function syncThreadMessageAttachments(threadId, messages) {
  if (!Array.isArray(messages) || messages.length === 0) return messages;
  const client = await pool.connect();
  try {
    const out = [];
    for (const message of messages) {
      const graphAttachments = Array.isArray(message.attachments) ? message.attachments : [];
      if (graphAttachments.length === 0) {
        out.push(message);
        continue;
      }
      const messageGraphId = message.messageGraphId || message.outlookMessageId || null;
      const rows = await emailAttachmentRepo.upsertManyFromGraph(
        client,
        message.id,
        messageGraphId,
        graphAttachments
      );
      out.push({
        ...message,
        attachments: rows.map((row) => mapAttachmentForApi(row, threadId)),
      });
    }
    return out;
  } finally {
    client.release();
  }
}

async function hydrateThreadAttachmentsFromGraph(threadId, userId) {
  const client = await pool.connect();
  try {
    const messages = await incomingEmailRepo.findByThreadId(client, threadId);
    for (const message of messages) {
      if (message.hasAttachments !== true) continue;
      const resolved = await emailBodyResolver.resolveMessageBody(message, userId, {
        preferGraph: true,
        includeAttachments: true,
        formatForDisplay: false,
      });
      if (!Array.isArray(resolved.attachments) || resolved.attachments.length === 0) continue;
      await emailAttachmentRepo.upsertManyFromGraph(
        client,
        message.id,
        message.messageGraphId || message.outlookMessageId || null,
        resolved.attachments
      );
    }
  } finally {
    client.release();
  }
}

/**
 * Stream attachment content to response. Validates attachment belongs to this thread then reuses email attachment streaming.
 * @returns {Promise<boolean>} true if streamed, false if not found / access denied
 */
async function streamThreadAttachmentToResponse(threadId, attachmentId, res, options = {}) {
  let resolved = await resolveThreadAttachment(threadId, attachmentId);
  if (resolved == null) {
    await hydrateThreadAttachmentsFromGraph(threadId, options.userId ?? null);
    resolved = await resolveThreadAttachment(threadId, attachmentId);
  }
  if (resolved == null) return false;
  return attachmentService.streamAttachmentToResponse(
    resolved.emailId,
    resolved.attachmentId,
    res,
    options
  );
}

module.exports = {
  listAttachmentsForThread,
  resolveThreadAttachment,
  resolveEmailIdForThreadAttachment,
  syncThreadMessageAttachments,
  streamThreadAttachmentToResponse,
};
