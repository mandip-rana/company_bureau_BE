/**
 * Shared inbound message persist: snapshot row + attachment metadata + realtime socket.
 */

const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const emailAttachmentRepo = require('../../../database/repositories/email-attachment.repository');
const outlookService = require('../../../integrations/outlook/outlook.service');
const emailGraphRow = require('./email-graph-row.mapper');
const emailSocket = require('../email.socket');
const logger = require('../../../infrastructure/logger/logger');

/**
 * @param {object} db - pg client
 * @param {object} msg - Graph message (with body when fetched with body select)
 * @param {{ mailboxEmail: string, mailboxType: string, isSystemGenerated?: boolean, parseLead?: boolean, accessToken?: string }} ctx
 */
async function persistInboundGraphMessage(db, msg, ctx) {
  const row = emailGraphRow.mapGraphMessageToIncomingRow(msg, {
    parseLead: ctx.parseLead === true,
    direction: 'INBOUND',
  });
  row.mailboxEmail = ctx.mailboxEmail;
  row.mailboxType = (ctx.mailboxType || 'PERSONAL').toUpperCase();
  row.isSystemGenerated = ctx.isSystemGenerated === true;
  row.messageGraphId = msg.id;

  const inserted = await incomingEmailRepo.insertRawWithMailbox(db, row);
  if (!inserted) return { inserted: null, skipped: true };

  if (ctx.accessToken && (row.hasAttachments || msg.hasAttachments)) {
    try {
      const attachments = await outlookService.getMessageAttachmentsWithToken(
        ctx.accessToken,
        ctx.mailboxEmail,
        msg.id
      );
      if (attachments.length) {
        await emailAttachmentRepo.insertMany(db, inserted.id, msg.id, attachments);
      }
    } catch (attErr) {
      logger.warn('persistInboundGraphMessage attachments failed', {
        messageId: msg.id,
        error: attErr.message,
      });
    }
  } else if (!ctx.accessToken && row.hasAttachments) {
    try {
      const attachments = await outlookService.getMessageAttachments(ctx.mailboxEmail, msg.id);
      if (attachments.length) {
        await emailAttachmentRepo.insertMany(db, inserted.id, msg.id, attachments);
      }
    } catch (attErr) {
      logger.warn('persistInboundGraphMessage attachments (app) failed', {
        messageId: msg.id,
        error: attErr.message,
      });
    }
  }

  emailSocket.emitNewEmail({
    mailboxEmail: ctx.mailboxEmail,
    mailboxType: row.mailboxType,
    message: {
      id: inserted.id,
      messageGraphId: inserted.messageGraphId,
      conversationId: inserted.conversationId,
      subject: inserted.subject,
      fromEmail: inserted.fromEmail,
      fromName: inserted.fromName,
      bodyPreview: inserted.bodyPreview,
      receivedAt: inserted.receivedAt,
      hasAttachments: inserted.hasAttachments,
    },
  });

  return { inserted, skipped: false };
}

module.exports = {
  persistInboundGraphMessage,
};
