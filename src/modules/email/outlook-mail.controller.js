const { parseMailboxIdParam } = require('../../shared/utils/id.util.js');
/**
 * Outlook Mail module: mailboxes list, folder messages (Inbox/Sent/Drafts/etc.), get message, reply, forward.
 * All endpoints are per mailbox (mailboxId) and require auth; delegated token is resolved from mailbox ownership.
 */

const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const outlookMailboxService = require('./outlook-mailbox.service');
const outlookService = require('../../integrations/outlook/outlook.service');
const {
  sendOutlookMailAndPersistEntityThread,
  sendOutlookMailAndPersistLeadThreadBestEffort,
} = require('../threads/services/persist-outlook-client-email.service');
const emailAssignmentBadgesService = require('./email-assignment-badges.service');
const outlookEntityLookupService = require('./outlook-entity-lookup.service');
const emailMessageDisplay = require('./services/email-message-display.service');
const { pipeRemoteStreamToResponse } = require('../../shared/utils/stream-response.util');
const logger = require('../../infrastructure/logger/logger');

const VALID_FOLDERS = ['inbox', 'sentitems', 'drafts', 'deleteditems', 'junkemail', 'archive'];

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

/**
 * GET /outlook-mail/mailboxes — List Outlook accounts for the current user (for Agent dropdown).
 */
async function listMailboxes(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const mailboxes = await outlookMailboxService.getMailboxesForUser(userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Mailboxes retrieved successfully', {
      mailboxes,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * GET /outlook-mail/mailboxes/:mailboxId/folders/:folder/messages
 * folder: inbox | sentitems | drafts | deleteditems | junkemail | archive
 * Query: page & limit (e.g. page=1&limit=20), or legacy top (page size when page/limit omitted; default 50).
 * Newest messages first (Graph order: received/sent/lastModified by folder).
 * Response: folder, folderTotalItemCount, totalUnreadCount (Graph mailFolder counts), messages with assignments, pagination.
 */
async function listFolderMessages(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const folder = (req.params.folder || 'inbox').toLowerCase();
    if (!VALID_FOLDERS.includes(folder)) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid folder', {
        validFolders: VALID_FOLDERS,
      });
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
    const pageRaw = req.query.page;
    const limitRaw = req.query.limit;
    const topRaw = req.query.top;
    const hasPageLimit = pageRaw !== undefined || limitRaw !== undefined;
    const page = Math.max(1, parseInt(pageRaw, 10) || 1);
    let limit;
    if (limitRaw !== undefined) {
      limit = Math.min(Math.max(1, parseInt(limitRaw, 10) || 20), 100);
    } else if (hasPageLimit && topRaw !== undefined) {
      limit = Math.min(Math.max(1, parseInt(topRaw, 10) || 20), 100);
    } else if (hasPageLimit) {
      limit = 20;
    } else {
      limit = Math.min(Math.max(1, parseInt(topRaw, 10) || 50), 100);
    }
    const skip = (page - 1) * limit;
    const [{ messages, nextLink }, folderCounts] = await Promise.all([
      outlookService.listFolderMessagesWithToken(
        access.accessToken,
        access.mailboxEmail,
        folder,
        { top: limit, skip }
      ),
      outlookService.getMailFolderCountsWithToken(
        access.accessToken,
        access.mailboxEmail,
        folder
      ),
    ]);
    const folderTotalItemCount = folderCounts.totalItemCount;
    const totalUnreadCount = folderCounts.unreadItemCount;
    const mailboxEmail = access.mailboxEmail;
    const badgesMap = await emailAssignmentBadgesService.getAssignmentBadgesBulk(
      messages,
      mailboxEmail
    );
    const enriched = messages.map((msg) => {
      const key = `${msg.conversationId || ''}\0${mailboxEmail}`;
      const badges = badgesMap.get(key) || [];
      return {
        ...msg,
        assignments: badges.map((b) => ({
          entityType: b.entityType,
          entityId: b.entityId,
          displayCode: b.displayCode,
        })),
      };
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Folder messages retrieved successfully', {
      folder,
      folderTotalItemCount,
      totalUnreadCount,
      messages: enriched,
      pagination: {
        page,
        limit,
        hasNextPage: Boolean(nextLink),
      },
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * GET /outlook-mail/mailboxes/:mailboxId/folders/:folder/messages/search
 * Query: q or query (required), page & limit (same rules as list folder messages; default page=1, limit=20).
 * Search targets subject, message body, sender (from), and recipient addresses (to/cc/bcc) via Graph KQL; multiple words are ANDed.
 * Pagination mirrors list; deep pages follow nextLink internally (Graph does not allow $skip with $search).
 */
async function searchFolderMessages(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const folder = (req.params.folder || 'inbox').toLowerCase();
    if (!VALID_FOLDERS.includes(folder)) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid folder', {
        validFolders: VALID_FOLDERS,
      });
    }
    const qRaw = req.query.q != null ? req.query.q : req.query.query;
    const q = qRaw != null ? String(qRaw).trim() : '';
    if (!q) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Query parameter q (or query) is required for search',
        null
      );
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
    const pageRaw = req.query.page;
    const limitRaw = req.query.limit;
    const topRaw = req.query.top;
    const hasPageLimit = pageRaw !== undefined || limitRaw !== undefined;
    const page = Math.max(1, parseInt(pageRaw, 10) || 1);
    let limit;
    if (limitRaw !== undefined) {
      limit = Math.min(Math.max(1, parseInt(limitRaw, 10) || 20), 100);
    } else if (hasPageLimit && topRaw !== undefined) {
      limit = Math.min(Math.max(1, parseInt(topRaw, 10) || 20), 100);
    } else if (hasPageLimit) {
      limit = 20;
    } else {
      limit = Math.min(Math.max(1, parseInt(topRaw, 10) || 20), 100);
    }
    const skip = (page - 1) * limit;
    const { messages, hasNextPage, searchQuery } = await outlookService.searchFolderMessagesWithToken(
      access.accessToken,
      access.mailboxEmail,
      folder,
      { search: q, top: limit, skip }
    );
    const mailboxEmail = access.mailboxEmail;
    const badgesMap = await emailAssignmentBadgesService.getAssignmentBadgesBulk(
      messages,
      mailboxEmail
    );
    const enriched = messages.map((msg) => {
      const key = `${msg.conversationId || ''}\0${mailboxEmail}`;
      const badges = badgesMap.get(key) || [];
      return {
        ...msg,
        assignments: badges.map((b) => ({
          entityType: b.entityType,
          entityId: b.entityId,
          displayCode: b.displayCode,
        })),
      };
    });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Folder messages search completed', {
      folder,
      q: searchQuery,
      messages: enriched,
      pagination: {
        page,
        limit,
        hasNextPage,
      },
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

function parseIsReadFromBody(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.isRead !== undefined) return b.isRead === true;
  if (b.is_read !== undefined) return b.is_read === true;
  if (b.read !== undefined) return b.read === true;
  return null;
}

/**
 * GET /outlook-mail/mailboxes/:mailboxId/messages/:messageId — Get single message (full body).
 * When hasAttachments, fetches attachments[] + bodyDisplay (file cards above body, inline cid images resolved).
 * Use attachments[].isInline to distinguish file vs inline; render bodyDisplay.content for Outlook-like view.
 * Download: GET .../attachments/{attachmentId}/download
 * Marks the message as read by default (Outlook open behaviour). Pass ?markAsRead=false to skip.
 */
async function getMessage(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    const markAsRead =
      String(req.query.markAsRead ?? req.query.mark_as_read ?? 'true').toLowerCase() !== 'false';
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Mailbox not found or access denied',
        null
      );
    }
    let message = await outlookService.getMessageWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId
    );
    let attachments = [];
    if (message?.hasAttachments) {
      try {
        attachments = await outlookService.getMessageAttachmentsWithToken(
          access.accessToken,
          access.mailboxEmail,
          messageId
        );
      } catch (attErr) {
        logger.warn('getMessage: attachments fetch failed', { error: attErr.message });
      }
    }
    if (markAsRead && message && !message.isRead) {
      const updated = await outlookService.setMessageReadStateWithToken(
        access.accessToken,
        access.mailboxEmail,
        messageId,
        true
      );
      message = { ...message, isRead: updated.isRead };
    }
    const badges = await emailAssignmentBadgesService.getAssignmentBadges(
      message.conversationId,
      access.mailboxEmail
    );
    const display = await emailMessageDisplay.buildMessageDisplay(
      message,
      attachments,
      access,
      mailboxId,
      messageId
    );
    const data = {
      ...message,
      attachments,
      bodyDisplay: display.bodyDisplay,
      assignments: badges.map((b) => ({
        entityType: b.entityType,
        entityId: b.entityId,
        displayCode: b.displayCode,
      })),
    };
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Message retrieved successfully', data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * GET /outlook-mail/mailboxes/:mailboxId/messages/:messageId/attachments/:attachmentId/download
 */
async function downloadAttachment(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    const attachmentId = req.params.attachmentId;
    if (!messageId || !attachmentId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'messageId and attachmentId are required', null);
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
    let fileName = 'attachment';
    let contentType = 'application/octet-stream';
    let size = null;
    try {
      const list = await outlookService.getMessageAttachmentsWithToken(
        access.accessToken,
        access.mailboxEmail,
        messageId
      );
      const meta = list.find((a) => a.id === attachmentId);
      if (meta) {
        fileName = meta.name || fileName;
        contentType = meta.contentType || contentType;
        size = meta.size ?? null;
      }
    } catch (_) {
      /* stream anyway if Graph allows $value */
    }
    const {
      stream,
      contentType: streamType,
      contentLength,
    } = await outlookService.getAttachmentContentWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId,
      attachmentId
    );
    await pipeRemoteStreamToResponse(res, stream, {
      contentType: contentType || streamType || 'application/octet-stream',
      fileName,
      contentLength,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * PATCH|POST /outlook-mail/mailboxes/:mailboxId/messages/:messageId/read
 * Body: { "isRead": true } or { "isRead": false } (also accepts is_read / read).
 */
async function updateMessageReadState(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    if (!messageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'messageId is required', null);
    }
    const isRead = parseIsReadFromBody(req.body);
    if (isRead === null) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'isRead (boolean) is required in request body',
        null
      );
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
    const result = await outlookService.setMessageReadStateWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId,
      isRead
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.OK,
      isRead ? 'Message marked as read' : 'Message marked as unread',
      result
    );
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * DELETE /outlook-mail/mailboxes/:mailboxId/messages/:messageId
 * Inbox/Sent/etc. → soft delete (Deleted Items). Already in Deleted Items → permanent delete.
 */
async function deleteMessage(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    if (!messageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'messageId is required', null);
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
    const result = await outlookService.deleteMessageWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId
    );
    logger.info('Outlook message deleted', {
      mailboxId,
      messageId,
      newMessageId: result.messageId,
      action: result.action,
      userId,
    });
    const data = {
      deleted: true,
      messageId: result.messageId,
      permanent: result.permanent === true,
      action: result.action,
    };
    if (result.previousMessageId) {
      data.previousMessageId = result.previousMessageId;
    }
    if (result.folder) {
      data.folder = result.folder;
    }
    const message =
      result.permanent === true
        ? 'Message permanently deleted'
        : 'Message moved to Deleted Items';
    return handleResponse(res, constants.HTTP_STATUS.OK, message, data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/messages/:messageId/restore — Move from Deleted Items to Inbox.
 */
async function restoreMessage(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    if (!messageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'messageId is required', null);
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
    const result = await outlookService.restoreMessageWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId
    );
    logger.info('Outlook message restored', {
      mailboxId,
      messageId,
      newMessageId: result.messageId,
      userId,
    });
    const data = {
      restored: true,
      messageId: result.messageId,
      folder: result.folder,
    };
    if (result.previousMessageId) {
      data.previousMessageId = result.previousMessageId;
    }
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Message restored to Inbox', data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * DELETE /outlook-mail/mailboxes/:mailboxId/messages/:messageId/permanent
 * Permanently delete a message that is in Deleted Items (explicit, Outlook-style).
 */
async function permanentDeleteMessage(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    if (!messageId) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'messageId is required', null);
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
    const result = await outlookService.permanentDeleteMessageWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId
    );
    logger.info('Outlook message permanently deleted', { mailboxId, messageId, userId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Message permanently deleted', {
      deleted: true,
      permanent: true,
      messageId: result.messageId,
      action: result.action,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/messages/:messageId/reply
 * Body: { body } or { comment } — reply content (plain text or HTML).
 * Optional: cc, bcc, attachments.
 */
async function reply(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Mailbox not found or access denied',
        null
      );
    }
    const comment = (req.body && (req.body.body ?? req.body.comment)) || '';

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

    const hasExtras = cc.length > 0 || bcc.length > 0 || attachments.length > 0;

    if (!hasExtras) {
      await outlookService.replyToMessageWithToken(
        access.accessToken,
        access.mailboxEmail,
        messageId,
        comment
      );
    } else {
      await outlookService.replyToMessageWithTokenRich(
        access.accessToken,
        access.mailboxEmail,
        messageId,
        {
          comment,
          cc,
          bcc,
          attachments,
        }
      );
    }
    logger.info('Outlook reply sent', { mailboxId, messageId, userId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Reply sent successfully', {
      success: true,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/drafts
 * Create (save) a draft email in the mailbox Drafts folder.
 * Body: {
 *   to?: string | string[],
 *   cc?: string | string[],
 *   bcc?: string | string[],
 *   subject?: string,
 *   body?: string,
 *   attachments?: Array<{ name?, fileName?, contentType?, contentBytes?, content_base64?, content?, data? }>
 * }
 */
async function saveDraft(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Mailbox not found or access denied',
        null
      );
    }

    const {
      to,
      cc,
      bcc,
      subject,
      body,
      attachments,
    } = req.body || {};

    const draft = await outlookService.createDraftWithToken(access.accessToken, access.mailboxEmail, {
      to,
      cc,
      bcc,
      subject,
      body,
      attachments,
    });

    logger.info('Outlook draft saved', { mailboxId, userId, draftId: draft && draft.id });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Draft saved successfully', {
      id: draft.id,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/send
 * Compose and send a new email from this mailbox (appears in Sent Items).
 * Body: {
 *   to: string | string[] | Array<{ address?, email?, name? }> (required),
 *   cc?: string | string[] | Array<{ address?, email?, name? }>,
 *   bcc?: string | string[] | Array<{ address?, email?, name? }>,
 *   subject?: string,
 *   body?: string,
 *   attachments?: Array<{ name?, fileName?, contentType?, contentBytes?, content_base64?, content?, data? }>
 * }
 */
async function sendMail(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Mailbox not found or access denied',
        null
      );
    }

    const {
      to,
      cc,
      bcc,
      subject,
      body,
      attachments,
    } = req.body || {};

    if (!to || (Array.isArray(to) && to.length === 0)) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'to is required (at least one recipient)',
        null
      );
    }

    const entityTypeRaw = req.body?.entity_type ?? req.body?.entityType;
    const entityIdRaw =
      req.body?.entity_id ??
      req.body?.entityId ??
      req.body?.lead_id ??
      req.body?.leadId ??
      req.body?.client_id ??
      req.body?.clientId ??
      req.body?.order_id ??
      req.body?.orderId;

    const entityType = String(entityTypeRaw || '')
      .trim()
      .toUpperCase();
    const hasEntityContext =
      entityType &&
      entityIdRaw != null &&
      String(entityIdRaw).trim() !== '' &&
      ['LEAD', 'CLIENT', 'ORDER'].includes(entityType);

    if (hasEntityContext) {
      const db = await pool.connect();
      try {
        const persistParams = {
          entityType,
          entityId: entityIdRaw,
          mailboxId,
          userId,
          toEmail: to,
          subject,
          body,
          isHtml: true,
          attachments,
        };
        const threadResult =
          entityType === 'LEAD'
            ? await sendOutlookMailAndPersistLeadThreadBestEffort(db, {
                ...persistParams,
                leadId: entityIdRaw,
              })
            : await sendOutlookMailAndPersistEntityThread(db, persistParams);

        logger.info('Outlook mail sent with CRM thread', {
          mailboxId,
          userId,
          entityType: threadResult.entityType || entityType,
          threadId: threadResult.threadId ?? null,
          threadPersisted: threadResult.threadPersisted !== false,
        });
        return handleResponse(res, constants.HTTP_STATUS.OK, 'Email sent successfully', {
          success: true,
          ...threadResult,
        });
      } finally {
        db.release();
      }
    }

    await outlookService.sendMailWithTokenRich(access.accessToken, access.mailboxEmail, {
      to,
      cc,
      bcc,
      subject,
      body,
      attachments,
    });

    logger.info('Outlook mail sent', { mailboxId, userId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Email sent successfully', {
      success: true,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/messages/:messageId/forward
 * Body: { toRecipients: [{ emailAddress: { address, name? } }], comment?: string }
 */
async function forward(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId)
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    const mailboxId = parseMailboxIdParam(req.params.mailboxId);
    const messageId = req.params.messageId;
    const access = await outlookMailboxService.getDelegatedAccess(mailboxId, userId);
    if (!access) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Mailbox not found or access denied',
        null
      );
    }
    const toRecipients = req.body && req.body.toRecipients;
    if (!Array.isArray(toRecipients) || toRecipients.length === 0) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'toRecipients is required (array with at least one address)',
        null
      );
    }
    const comment = (req.body && req.body.comment) || '';
    await outlookService.forwardMessageWithToken(
      access.accessToken,
      access.mailboxEmail,
      messageId,
      { toRecipients, comment }
    );
    logger.info('Outlook forward sent', { mailboxId, messageId, userId });
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Forward sent successfully', {
      success: true,
    });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * GET /outlook-mail/entities/by-email?entity_type=LEAD|CLIENT|ORDER&email_id=...
 * email_id: contact email (URL-encode @ as %40; use %2B for + because + in query strings is often a space) or numeric incoming_emails.id (uses from_email).
 * Match is exact on the full address (Gmail +tags are distinct: +349 ≠ +479). ORDER matches enquiry, order client, or client from the order's lead.
 * Returns { entities: [{ entityType, entityId, entityCode, email_id, company_name, person_name }] } for assignment pickers.
 */
async function listEntitiesByEmail(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const entityType = req.query.entity_type ?? req.query.entityType;
    const emailId = req.query.email_id ?? req.query.emailId;
    if (!entityType || emailId === undefined || emailId === null || String(emailId).trim() === '') {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'entity_type and email_id query parameters are required',
        null
      );
    }
    const { entities } = await outlookEntityLookupService.listByEntityTypeAndEmail(entityType, emailId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Entities retrieved successfully', { entities });
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * DELETE /outlook-mail/mailboxes/:mailboxId — Disconnect (log out) this Outlook mailbox for the current user.
 * Mailbox must belong to the user (from token). After disconnect it will no longer appear in GET /mailboxes.
 */
async function disconnectMailbox(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const mailboxId = req.params.mailboxId;
    const result = await outlookMailboxService.disconnectMailbox(mailboxId, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Logged out successfully', result);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * GET /outlook-mail/mailboxes/:mailboxId/signature
 */
async function getMailboxSignature(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await outlookMailboxService.getMailboxSignature(req.params.mailboxId, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Signature retrieved successfully', data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * POST /outlook-mail/mailboxes/:mailboxId/signature — create or replace HTML signature.
 * Body: { "signature_html": "<table>..." } (also accepts signatureHtml / html).
 */
async function createMailboxSignature(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const signatureHtml = outlookMailboxService.normalizeSignatureHtmlInput(req.body);
    const data = await outlookMailboxService.upsertMailboxSignature(
      req.params.mailboxId,
      userId,
      signatureHtml
    );
    return handleResponse(
      res,
      constants.HTTP_STATUS.CREATED,
      'Signature saved successfully',
      data
    );
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * PUT /outlook-mail/mailboxes/:mailboxId/signature — update HTML signature (upsert).
 */
async function updateMailboxSignature(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const signatureHtml = outlookMailboxService.normalizeSignatureHtmlInput(req.body);
    const data = await outlookMailboxService.upsertMailboxSignature(
      req.params.mailboxId,
      userId,
      signatureHtml
    );
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Signature updated successfully', data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

/**
 * DELETE /outlook-mail/mailboxes/:mailboxId/signature — remove saved signature.
 */
async function deleteMailboxSignature(req, res, next) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return handleResponse(res, constants.HTTP_STATUS.UNAUTHORIZED, 'Unauthorized', null);
    }
    const data = await outlookMailboxService.deleteMailboxSignature(req.params.mailboxId, userId);
    return handleResponse(res, constants.HTTP_STATUS.OK, 'Signature deleted successfully', data);
  } catch (err) {
    if (err.statusCode) return sendError(res, err);
    next(err);
  }
}

module.exports = {
  listMailboxes,
  listEntitiesByEmail,
  listFolderMessages,
  searchFolderMessages,
  getMessage,
  downloadAttachment,
  updateMessageReadState,
  deleteMessage,
  restoreMessage,
  permanentDeleteMessage,
  reply,
  forward,
  saveDraft,
  sendMail,
  disconnectMailbox,
  getMailboxSignature,
  createMailboxSignature,
  updateMailboxSignature,
  deleteMailboxSignature,
};
