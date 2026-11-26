
/**
 * Email thread controller: threads per lead/client, messages per thread, reply.
 */

const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const {
  parseRouteId,
  parsePositiveInt,
  parseMailboxIdParam,
} = require('../../shared/utils/id.util.js');
const emailThreadService = require('./services/email-thread.service');
const emailMessageService = require('./services/email-message.service');
const threadAttachmentService = require('./services/thread-attachment.service');
const outlookMailboxService = require('../email/outlook-mailbox.service');
const threadRepo = require('../../database/repositories/thread.repository');
const leadActivityService = require('../leads/services/lead-activity.service');

function sendError(res, handleResponse, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

function searchPagination(req) {
  const page = parsePositiveInt(req.query.page, 1);
  const limit = Math.min(100, parsePositiveInt(req.query.limit, 20));
  return { page, limit };
}

async function listThreads(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const userId = req.user?.userId ?? null;
    const threads = await emailThreadService.listThreadsByLeadId(leadId, { userId });
    if (threads === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Threads retrieved successfully', { threads });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

/**
 * GET /threads/lead/:lead_id/search?q=...&page=1&limit=20 — Search emails for a lead with pagination.
 */
async function searchLeadEmails(req, res, handleResponse) {
  try {
    const leadId = parseRouteId(req.params.lead_id, 'lead_id');
    const searchTerm =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const { page, limit } = searchPagination(req);
    const result = await emailMessageService.searchEmailsByLeadId(leadId, searchTerm, { page, limit });
    if (result === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Lead not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Emails search completed successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

/**
 * GET /threads/client/:client_id/search?q=...&page=1&limit=10 — Search emails in CLIENT + ORDER threads for this client.
 */
async function searchClientEmails(req, res, handleResponse) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const searchTerm =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const { page, limit } = searchPagination(req);
    const result = await emailMessageService.searchEmailsByClientId(clientId, searchTerm, {
      page,
      limit,
    });
    if (result === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Emails search completed successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

/**
 * GET /threads/order/:order_id/search?q=...&page=1&limit=20 — Search emails in threads for this order.
 */
async function searchOrderEmails(req, res, handleResponse) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const searchTerm =
      typeof req.query.q === 'string'
        ? req.query.q.trim()
        : (req.query.search && String(req.query.search).trim()) || '';
    const { page, limit } = searchPagination(req);
    const result = await emailMessageService.searchEmailsByOrderId(orderId, searchTerm, { page, limit });
    if (result === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Order not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Emails search completed successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listThreadsForClient(req, res, handleResponse) {
  try {
    const clientId = parseRouteId(req.params.client_id, 'client_id');
    const userId = req.user?.userId ?? null;
    const threads = await emailThreadService.listThreadsByClientId(clientId, { userId });
    if (threads === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Client not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Threads retrieved successfully', { threads });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listThreadsForOrder(req, res, handleResponse) {
  try {
    const orderId = parseRouteId(req.params.order_id, 'order_id');
    const userId = req.user?.userId ?? null;
    const threads = await emailThreadService.listThreadsByOrderId(orderId, { userId });
    if (threads === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Order not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Threads retrieved successfully', { threads });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getThreadMessages(req, res, handleResponse) {
  try {
    const threadId = parseRouteId(req.params.thread_id, 'thread_id');
    const userId = req.user?.userId ?? null;
    const rawFullBody = req.query.full_body ?? req.query.fullBody;
    const loadFullFromGraph =
      rawFullBody === undefined || rawFullBody === null || String(rawFullBody).trim() === ''
        ? undefined
        : ['true', '1'].includes(String(rawFullBody).toLowerCase());
    const result = await emailMessageService.getMessagesByThreadId(threadId, {
      userId,
      ...(loadFullFromGraph !== undefined ? { loadFullFromGraph } : {}),
    });
    if (!result) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Thread not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Messages retrieved successfully', {
      thread: result.thread,
      messages: result.messages,
    });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function getMessageFullBody(req, res, handleResponse) {
  try {
    const threadId = parseRouteId(req.params.thread_id, 'thread_id');
    const emailId = parseRouteId(req.params.email_id, 'email_id');
    const userId = req.user?.userId ?? null;
    const result = await emailMessageService.getMessageFullBody(threadId, emailId, userId);
    if (!result) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Message not found', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Message body retrieved successfully', result);
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function listThreadAttachments(req, res, handleResponse) {
  try {
    const threadId = parseRouteId(req.params.thread_id, 'thread_id');
    const attachments = await threadAttachmentService.listAttachmentsForThread(threadId);
    if (attachments === null) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Thread not found', null);
    }
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Attachments retrieved successfully', {
      attachments,
    });
  } catch (err) {
    sendError(res, handleResponse, err);
  }
}

async function downloadThreadAttachment(req, res, handleResponse) {
  try {
    const threadId = parseRouteId(req.params.thread_id, 'thread_id');
    const attachmentId = parseRouteId(req.params.attachment_id, 'attachment_id');
    const userId = req.user?.userId ?? null;
    const piped = await threadAttachmentService.streamThreadAttachmentToResponse(
      threadId,
      attachmentId,
      res,
      { userId }
    );
    if (!piped && !res.headersSent) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Thread, attachment not found, or attachment not in this thread',
        null
      );
    }
  } catch (err) {
    if (!res.headersSent) sendError(res, handleResponse, err);
  }
}

function deriveFromNameFromMailbox(mailboxEmail) {
  if (!mailboxEmail || typeof mailboxEmail !== 'string') return 'Company Bureau Support';
  const local = mailboxEmail.split('@')[0];
  if (!local) return 'Company Bureau Support';
  const name = local.replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return name.trim() || 'Company Bureau Support';
}

async function replyToThread(req, res, handleResponse) {
  try {
    const threadId = parseRouteId(req.params.thread_id, 'thread_id');
    const body = req.body && req.body.body;
    const replyToMessageId = req.body && (req.body.reply_to_message_id ?? req.body.replyToMessageId);
    const mailboxIdRaw = req.body && (req.body.mailbox_id ?? req.body.mailboxId);
    const userId = req.user && req.user.userId;

    let fromEmail = req.body && (req.body.from_email ?? req.body.fromEmail);
    let fromName = req.body && (req.body.from_name ?? req.body.fromName);
    let accessToken = null;

    if (mailboxIdRaw != null && mailboxIdRaw !== '') {
      const mailboxId = parseMailboxIdParam(mailboxIdRaw);
      if (!userId) {
        return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
      }
      const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
      if (!access) {
        return handleResponse(
          res,
          constants.HTTP_STATUS.NOT_FOUND,
          'Mailbox not found or access denied',
          null
        );
      }
      fromEmail = access.mailboxEmail;
      fromName = fromName || deriveFromNameFromMailbox(access.mailboxEmail);
      accessToken = access.accessToken;
    }

    const rawCc = req.body && (req.body.cc ?? req.body.ccEmails ?? req.body.cc_emails);
    const rawBcc = req.body && (req.body.bcc ?? req.body.bccEmails ?? req.body.bcc_emails);
    const rawAttachments = req.body && req.body.attachments;

    const normalizeEmails = (value) => {
      if (!value) return [];
      if (Array.isArray(value)) {
        return value
          .map((v) => {
            if (!v) return null;
            if (typeof v === 'string') {
              const addr = v.trim();
              return addr || null;
            }
            if (typeof v === 'object') {
              const addr = (v.address || v.email || '').trim();
              return addr || null;
            }
            return null;
          })
          .filter(Boolean);
      }
      if (typeof value === 'string') {
        return value
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
      }
      return [];
    };

    const cc = normalizeEmails(rawCc);
    const bcc = normalizeEmails(rawBcc);

    const attachments = Array.isArray(rawAttachments)
      ? rawAttachments
          .map((a) => {
            if (!a) return null;
            const content =
              a.contentBytes || a.content_base64 || a.content || a.data || null;
            if (!content) return null;
            return {
              name: a.name || a.fileName || 'attachment',
              contentType: a.contentType || 'application/octet-stream',
              contentBytes: content,
            };
          })
          .filter(Boolean)
      : [];

    const result = await emailMessageService.replyInThread(
      threadId,
      typeof body === 'string' ? body : '',
      replyToMessageId,
      { fromEmail, fromName, accessToken, cc, bcc, attachments }
    );
    if (!result.success) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        result.error || 'Reply failed',
        null
      );
    }
    const thread = await threadRepo.findById(pool, threadId);
    if (thread) {
      const leadId = thread.leadId ?? (thread.entityType === 'LEAD' ? thread.entityId : null);
      if (leadId && isValidId(leadId)) {
        await leadActivityService.logLeadActivity(
          leadId,
          {
            activityType: 'email',
            title: 'Email reply sent',
            description: 'Reply sent in thread',
            performedBy: userId ?? null,
            activityTag: 'EXTERNAL',
          },
          null
        );
      }
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Reply sent successfully', result.message);
  } catch (err) {
    if (err.statusCode === 403) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.FORBIDDEN,
        'Mail.Send permission required for reply',
        null
      );
    }
    sendError(res, handleResponse, err);
  }
}

module.exports = {
  listThreads,
  searchLeadEmails,
  searchClientEmails,
  searchOrderEmails,
  listThreadsForClient,
  listThreadsForOrder,
  getThreadMessages,
  getMessageFullBody,
  listThreadAttachments,
  downloadThreadAttachment,
  replyToThread,
};
