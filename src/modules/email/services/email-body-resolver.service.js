/**
 * Resolve email display text from Microsoft Graph (DB stores IDs + metadata only).
 */

const outlookService = require('../../../integrations/outlook/outlook.service');
const outlookAuth = require('../../../integrations/outlook/outlook.auth');
const outlookMailboxService = require('../outlook-mailbox.service');
const outlookMailboxRepo = require('../../../database/repositories/outlook-mailbox.repository');
const outlookOAuthService = require('../outlook-oauth.service');
const stageActionRepo = require('../../../database/repositories/stage-action.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const emailBodySnapshot = require('./email-body-snapshot.service');
const emailGraphRow = require('./email-graph-row.mapper');
const outlookEmailConfig = require('../../../config/outlook-email.config');
const { pool } = require('../../../config/database');
const logger = require('../../../infrastructure/logger/logger');
const { sameId } = require('../../../shared/utils/id.util.js');

function graphIdOf(message) {
  return message?.messageGraphId || message?.outlookMessageId || null;
}

function mailboxOf(message) {
  return message?.mailboxEmail || outlookService.config?.leadInboxEmail || null;
}

async function resolveDelegatedAccessForMailboxEmail(mailboxEmail, userId = null) {
  if (!mailboxEmail) return null;

  if (userId) {
    try {
      const mailboxes = await outlookMailboxService.getMailboxesForUser(userId);
      const match = mailboxes.find(
        (m) =>
          String(m.mailboxEmail || m.mailbox_email || '').toLowerCase() ===
          String(mailboxEmail).toLowerCase()
      );
      if (match?.id) {
        const delegated = await outlookMailboxService.getDelegatedAccess(match.id, userId);
        if (delegated?.accessToken) {
          return { accessToken: delegated.accessToken, mailboxEmail: delegated.mailboxEmail };
        }
      }
    } catch (err) {
      logger.debug('resolveDelegatedAccessForMailboxEmail: user mailboxes failed', {
        error: err.message,
      });
    }
  }

  const client = await pool.connect();
  try {
    const mailbox =
      (await outlookMailboxRepo.findActiveByEmailCaseInsensitive(client, mailboxEmail)) ||
      (await outlookMailboxRepo.findByEmailWithToken(client, mailboxEmail));
    if (!mailbox?.refresh_token) return null;
    if (userId && mailbox.user_id != null && !sameId(mailbox.user_id, userId)) return null;

    const refreshed = await outlookOAuthService.refreshAccessToken(
      mailbox.mailbox_email || mailboxEmail,
      mailbox.refresh_token
    );
    if (!refreshed?.accessToken) return null;
    return { accessToken: refreshed.accessToken, mailboxEmail: mailbox.mailbox_email || mailboxEmail };
  } finally {
    client.release();
  }
}

/** Prefer delegated token for the signed-in user; fall back to app token (lead/system inbox). */
async function resolveAccessTokenForMailbox(mailboxEmail, userId = null) {
  if (!mailboxEmail) return null;

  if (userId) {
    const delegated = await resolveDelegatedAccessForMailboxEmail(mailboxEmail, userId);
    if (delegated?.accessToken) return delegated;
  }

  try {
    return {
      accessToken: await outlookAuth.getBackendAccessToken(),
      mailboxEmail,
    };
  } catch (_) {
    /* fall through */
  }

  return resolveDelegatedAccessForMailboxEmail(mailboxEmail, userId);
}

function scheduleGraphIdRepair(emailId, newGraphId, oldGraphId) {
  if (!emailId || !newGraphId || newGraphId === oldGraphId) return;
  setImmediate(async () => {
    const client = await pool.connect();
    try {
      await incomingEmailRepo.updateMessageGraphId(client, emailId, newGraphId);
    } catch (err) {
      logger.debug('scheduleGraphIdRepair failed', { emailId, error: err.message });
    } finally {
      client.release();
    }
  });
}

async function fetchGraphMessageMetadata(message, userId, access) {
  const graphId = graphIdOf(message);
  const mailboxEmail = mailboxOf(message);
  const conversationId = message.conversationId || message.conversation_id || null;

  try {
    return await outlookService.getMessageMetadataWithToken(
      access.accessToken,
      access.mailboxEmail || mailboxEmail,
      graphId
    );
  } catch (err) {
    if (err.statusCode !== 404 || !conversationId) throw err;
    const graphMsg = await outlookService.findMessageInConversationWithToken(
      access.accessToken,
      access.mailboxEmail || mailboxEmail,
      conversationId,
      {
        subject: message.subject,
        receivedAt: message.receivedAt,
        fullBody: false,
      }
    );
    if (graphMsg?.id && graphMsg.id !== graphId) {
      scheduleGraphIdRepair(message.id, graphMsg.id, graphId);
    }
    return graphMsg;
  }
}

async function fetchGraphPreview(message, userId) {
  const graphId = graphIdOf(message);
  const mailboxEmail = mailboxOf(message);
  const conversationId = message.conversationId || message.conversation_id || null;
  if (!mailboxEmail || (!graphId && !conversationId)) return null;

  const access = await resolveAccessTokenForMailbox(mailboxEmail, userId);
  if (!access?.accessToken) return null;

  try {
    let graphMsg = null;
    if (graphId) {
      graphMsg = await fetchGraphMessageMetadata(message, userId, access);
    } else {
      graphMsg = await outlookService.findMessageInConversationWithToken(
        access.accessToken,
        access.mailboxEmail || mailboxEmail,
        conversationId,
        {
          subject: message.subject,
          receivedAt: message.receivedAt,
          fullBody: false,
        }
      );
    }
    return graphMsg?.bodyPreview || null;
  } catch (err) {
    logger.debug('fetchGraphPreview failed', { error: err.message });
    return null;
  }
}

function legacyTextFromRow(message) {
  return emailBodySnapshot.getDisplayTextFromRow(message) || message.body || '';
}

async function applyGraphMessageToResolved(graphMsg, access, mailboxEmail, graphId, includeAttachments) {
  const full = emailGraphRow.getBodyContent(graphMsg);
  const hasAttachments = graphMsg.hasAttachments === true;
  let attachments = [];
  if (includeAttachments && hasAttachments && graphMsg.id) {
    try {
      attachments = await outlookService.getMessageAttachmentsWithToken(
        access.accessToken,
        access.mailboxEmail || mailboxEmail,
        graphMsg.id
      );
    } catch (attErr) {
      logger.debug('applyGraphMessageToResolved: attachments failed', { error: attErr.message });
    }
  }
  return {
    body: full || '',
    bodySource: full ? 'graph' : 'empty',
    fullBodyAvailable: Boolean(full),
    hasAttachments,
    attachments,
    graphMessageId: graphMsg.id || graphId,
    graphPreview: graphMsg.bodyPreview || null,
  };
}

function formatBodyForApi(rawBody, opts = {}) {
  const graphPreview = opts.graphPreview ?? null;
  if (opts.formatForDisplay === false || !rawBody) {
    return {
      body: rawBody || '',
      bodyPreview: null,
      bodySnapshot: null,
      displayPlain: emailBodySnapshot.stripHtmlToPlain(rawBody || ''),
    };
  }
  const fields = emailBodySnapshot.buildDisplayBodyFieldsFromGraph(rawBody, { graphPreview });
  return {
    body: fields.body,
    bodyPreview: fields.bodyPreview,
    bodySnapshot: fields.bodySnapshot,
    displayPlain: emailBodySnapshot.stripHtmlToPlain(fields.body),
  };
}

async function fetchGraphMessageForRow(message, userId, opts = {}) {
  const graphId = graphIdOf(message);
  const mailboxEmail = mailboxOf(message);
  const conversationId = message.conversationId || message.conversation_id || null;
  if (!mailboxEmail || (!graphId && !conversationId)) return null;

  const access = await resolveAccessTokenForMailbox(mailboxEmail, userId);
  if (!access?.accessToken) return null;

  const includeAttachments = opts.includeAttachments === true;

  async function resolveFromGraphMsg(graphMsg, storedGraphId) {
    if (!graphMsg) return null;
    if (graphMsg.id && graphMsg.id !== storedGraphId) {
      scheduleGraphIdRepair(message.id, graphMsg.id, storedGraphId);
    }
    return {
      access,
      mailboxEmail,
      ...(await applyGraphMessageToResolved(
        graphMsg,
        access,
        mailboxEmail,
        storedGraphId || graphMsg.id,
        includeAttachments
      )),
    };
  }

  if (!graphId && conversationId) {
    const direction = String(message.direction || '').toUpperCase();
    const lookupOpts = {
      receivedAt: message.receivedAt,
      fullBody: true,
      ...(direction === 'OUTBOUND' ? { receivedAtOnly: true } : { subject: message.subject }),
    };
    try {
      const graphMsg = await outlookService.findMessageInConversationWithToken(
        access.accessToken,
        access.mailboxEmail || mailboxEmail,
        conversationId,
        lookupOpts
      );
      return resolveFromGraphMsg(graphMsg, null);
    } catch (convErr) {
      logger.debug('fetchGraphMessageForRow: conversation-only lookup failed', {
        messageId: message.id,
        error: convErr.message,
      });
      return null;
    }
  }

  try {
    const graphMsg = await outlookService.getMessageWithToken(
      access.accessToken,
      access.mailboxEmail || mailboxEmail,
      graphId
    );
    return resolveFromGraphMsg(graphMsg, graphId);
  } catch (err) {
    const notFound = err.statusCode === 404;
    if (!notFound || !conversationId) {
      logger.debug('fetchGraphMessageForRow: Graph fetch failed', {
        messageId: message.id,
        error: err.message,
      });
      return null;
    }
    try {
      const graphMsg = await outlookService.findMessageInConversationWithToken(
        access.accessToken,
        access.mailboxEmail || mailboxEmail,
        conversationId,
        {
          subject: message.subject,
          receivedAt: message.receivedAt,
          fullBody: true,
        }
      );
      return resolveFromGraphMsg(graphMsg, graphId);
    } catch (convErr) {
      logger.debug('fetchGraphMessageForRow: conversation lookup failed', {
        messageId: message.id,
        error: convErr.message,
      });
      return null;
    }
  }
}

async function fetchStageActionEmailBody(message) {
  if (!message?.id) return null;
  const client = await pool.connect();
  try {
    return await stageActionRepo.findLatestEmailBodyByIncomingEmailId(client, message.id);
  } catch (err) {
    logger.debug('fetchStageActionEmailBody failed', { error: err.message });
    return null;
  } finally {
    client.release();
  }
}

async function resolveListBody(message, userId) {
  const legacy = legacyTextFromRow(message);
  if (legacy && !outlookEmailConfig.isMetadataOnlyStorage()) {
    return {
      body: legacy,
      bodySource: message.bodySnapshot || message.body_snapshot ? 'snapshot' : message.body ? 'legacy' : 'preview',
    };
  }
  if (legacy && (message.bodySnapshot || message.body_snapshot || message.body)) {
    return { body: legacy, bodySource: 'legacy' };
  }

  const preview = await fetchGraphPreview(message, userId);
  if (preview) return { body: preview, bodySource: 'graph' };

  if (outlookEmailConfig.isMetadataOnlyStorage() && message.isSystemGenerated) {
    const stageEmail = await fetchStageActionEmailBody(message);
    if (stageEmail?.messageBody) {
      const plain = emailBodySnapshot.stripHtmlToPlain(stageEmail.messageBody);
      const snippet = plain.slice(0, emailBodySnapshot.BODY_PREVIEW_MAX);
      return { body: snippet || stageEmail.messageBody.slice(0, emailBodySnapshot.BODY_PREVIEW_MAX), bodySource: 'stage_action' };
    }
  }

  return { body: message.subject || '', bodySource: 'subject' };
}

async function resolveMessageBody(message, userId = null, opts = {}) {
  const preferGraph = opts.preferGraph !== false;
  const includeAttachments = opts.includeAttachments === true;
  const formatForDisplay = opts.formatForDisplay !== false;
  const graphId = graphIdOf(message);
  const mailboxEmail = mailboxOf(message);
  const conversationId = message.conversationId || message.conversation_id || null;
  let body = legacyTextFromRow(message);
  let bodySource = body ? 'legacy' : 'empty';
  let fullBodyAvailable = false;
  let hasAttachments = message.hasAttachments === true;
  let attachments = [];
  let graphPreview = null;

  const isOutboundNoGraph =
    !graphId && String(message.direction || '').toUpperCase() === 'OUTBOUND';

  if (!fullBodyAvailable && preferGraph && message.isSystemGenerated) {
    const stageEmail = await fetchStageActionEmailBody(message);
    if (stageEmail?.messageBody) {
      body = stageEmail.messageBody;
      bodySource = 'stage_action';
      fullBodyAvailable = true;
    }
  }

  if (
    preferGraph &&
    mailboxEmail &&
    (graphId || conversationId) &&
    !fullBodyAvailable
  ) {
    const graphResolved = await fetchGraphMessageForRow(message, userId, { includeAttachments });
    if (graphResolved?.fullBodyAvailable) {
      body = graphResolved.body;
      bodySource = graphResolved.bodySource;
      fullBodyAvailable = true;
      hasAttachments = graphResolved.hasAttachments;
      attachments = graphResolved.attachments || [];
      graphPreview = graphResolved.graphPreview || null;
    } else if (!body && !isOutboundNoGraph) {
      const preview = await fetchGraphPreview(message, userId);
      if (preview) {
        body = preview;
        bodySource = 'graph';
        graphPreview = preview;
      }
    }
  }

  if (!body) {
    const listed = await resolveListBody(message, userId);
    body = listed.body;
    bodySource = listed.bodySource;
  }

  const formatted = formatBodyForApi(body, { graphPreview, formatForDisplay });
  return {
    body: formatted.body,
    bodyPreview: formatted.bodyPreview,
    bodySnapshot: formatted.bodySnapshot,
    bodySource,
    fullBodyAvailable,
    canLoadFullBody: Boolean((graphId || conversationId) && mailboxEmail),
    displayPlain: formatted.displayPlain,
    hasAttachments,
    attachments,
  };
}

async function fetchFullBodyTextForRow(row, userId = null) {
  const resolved = await resolveMessageBody(row, userId, { preferGraph: true });
  return resolved.body || resolved.displayPlain || '';
}

async function enrichMessages(messages, userId, opts = {}) {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const loadFull = opts.loadFullFromGraph === true;
  const out = [];

  for (const m of messages) {
    if (loadFull) {
      const resolved = await resolveMessageBody(m, userId, {
        preferGraph: true,
        includeAttachments: true,
        formatForDisplay: true,
      });
      out.push({
        ...m,
        body: resolved.body,
        bodyPreview: resolved.bodyPreview,
        bodySnapshot: resolved.bodySnapshot,
        bodySource: resolved.bodySource,
        fullBodyAvailable: resolved.fullBodyAvailable,
        canLoadFullBody: resolved.canLoadFullBody,
        displayPlain: resolved.displayPlain,
        hasAttachments: resolved.hasAttachments,
        attachments: resolved.attachments,
      });
    } else {
      const listed = await resolveListBody(m, userId);
      const formatted = formatBodyForApi(listed.body, { formatForDisplay: true });
      out.push({
        ...m,
        body: formatted.body,
        bodyPreview: formatted.bodyPreview,
        bodySnapshot: formatted.bodySnapshot,
        bodySource: listed.bodySource,
        fullBodyAvailable: false,
        canLoadFullBody: Boolean(graphIdOf(m) || m.conversationId),
        displayPlain: formatted.displayPlain,
      });
    }
  }
  return out;
}

module.exports = {
  resolveMessageBody,
  resolveAccessTokenForMailbox,
  fetchFullBodyTextForRow,
  enrichMessages,
};
