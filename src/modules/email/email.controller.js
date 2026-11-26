const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Email module: Create Lead from Email, Assign to Entity, Attachment download.
 */

const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const incomingEmailRepo = require('../../database/repositories/incoming-email.repository');
const emailAssignmentService = require('./email-assignment.service');
const attachmentService = require('./attachment.service');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function sendError(res, err) {
  const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
  const message = err.message || 'Internal server error';
  handleResponse(res, status, message, null);
}

/**
 * Resolve :messageId param to internal email id. Accepts numeric (legacy email_id) or Outlook Graph message id string.
 * @returns {Promise<number|null>} email id or null if not found
 */
async function resolveEmailIdFromMessageParam(messageIdParam) {
  if (messageIdParam == null || String(messageIdParam).trim() === '') return null;
  const str = String(messageIdParam).trim();
  const client = await pool.connect();
  try {
    if (isValidId(str)) {
      const byId = await incomingEmailRepo.findById(client, normalizeId(str));
      if (byId) return byId.id;
    }
    const email = await incomingEmailRepo.findByMessageGraphId(client, str);
    return email ? email.id : null;
  } finally {
    client.release();
  }
}

/**
 * POST /emails/:messageId/create-lead
 * :messageId = Outlook Graph message id (from folder messages API) or legacy numeric email_id.
 * Returns suggested lead payload derived from the email (does not create lead).
 */
async function createLeadFromEmail(req, res) {
  try {
    const messageIdParam = req.params.messageId;
    const emailId = await resolveEmailIdFromMessageParam(messageIdParam);
    if (emailId == null) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid messageId or email not found',
        null
      );
    }
    const assignedByUserId = req.user?.userId ?? null;
    const result = await emailAssignmentService.buildLeadPayloadFromEmail(
      emailId,
      assignedByUserId
    );
    if (!result.success) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, result.error || 'Failed', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Lead data fetched successfully', result.payload);
  } catch (err) {
    if (err.statusCode === 409) {
      return handleResponse(res, constants.HTTP_STATUS.CONFLICT, err.message, null);
    }
    sendError(res, err);
  }
}

/**
 * POST /emails/:messageId/assign
 * :messageId = Outlook Graph message id (from folder messages API) or legacy numeric email_id.
 * Body: { entity_type: 'LEAD'|'CLIENT'|'ORDER', entity_id: uuid }
 */
async function assignEmail(req, res) {
  try {
    const messageIdParam = req.params.messageId;
    const emailId = await resolveEmailIdFromMessageParam(messageIdParam);
    if (emailId == null) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid messageId or email not found',
        null
      );
    }
    const entityType = String(req.body?.entity_type ?? req.body?.entityType ?? '')
      .trim()
      .toUpperCase();
    let entityId;
    try {
      entityId = requireId(req.body?.entity_id ?? req.body?.entityId, 'entity_id');
    } catch {
      entityId = null;
    }
    if (!entityType || !entityId) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'entity_type and entity_id required',
        null
      );
    }
    const result = await emailAssignmentService.assignEmailToEntity(emailId, entityType, entityId);
    if (!result.success) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, result.error || 'Failed', null);
    }
    handleResponse(res, constants.HTTP_STATUS.OK, 'Email assigned successfully', result.thread);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * GET /emails/:messageId/attachments/:attachment_id/download
 * :messageId = Outlook Graph message id (from folder messages API) or legacy numeric email_id.
 * :attachment_id = internal attachment id (from email/thread attachment list). Streams attachment from Graph to response.
 */
async function downloadAttachment(req, res) {
  try {
    const messageIdParam = req.params.messageId;
    const attachmentId = parseRouteId(req.params.attachment_id, 'attachment_id');
    const emailId = await resolveEmailIdFromMessageParam(messageIdParam);
    if (emailId == null) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.BAD_REQUEST,
        'Invalid messageId or email not found',
        null
      );
    }
    const userId = req.user?.userId ?? null;
    const piped = await attachmentService.streamAttachmentToResponse(emailId, attachmentId, res, {
      userId,
    });
    if (!piped && !res.headersSent) {
      return handleResponse(
        res,
        constants.HTTP_STATUS.NOT_FOUND,
        'Email or attachment not found, or access denied',
        null
      );
    }
  } catch (err) {
    if (!res.headersSent) sendError(res, err);
  }
}

module.exports = {
  createLeadFromEmail,
  assignEmail,
  downloadAttachment,
};
