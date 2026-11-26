/**
 * Staff mailbox background sync: fetch emails from PERSONAL/SHARED mailboxes (outlook_mailboxes)
 * using delegated tokens. Hybrid snapshot storage; attachment metadata only.
 */

const { pool } = require('../config/database');
const outlookMailboxRepo = require('../database/repositories/outlook-mailbox.repository');
const outlookOAuthService = require('../modules/email/outlook-oauth.service');
const outlookService = require('../integrations/outlook/outlook.service');
const emailAssignmentService = require('../modules/email/email-assignment.service');
const emailInboundSync = require('../modules/email/services/email-inbound-sync.service');
const logger = require('../infrastructure/logger/logger');

const DEFAULT_TOP = 100;
const RETRY_BACKOFF_MS = [1000, 2000, 4000];
const RATE_LIMIT_STATUS = 429;

async function fetchOneMailbox(db, mailbox) {
  const mailboxEmail = mailbox.mailbox_email || mailbox.mailboxEmail;
  const result = { saved: 0, skipped: 0, latestReceived: null, error: null };

  const refreshToken = mailbox.refresh_token;
  if (!refreshToken) {
    result.error = 'No refresh token';
    logger.warn('StaffMailFetcher mailbox skipped', {
      mailboxEmail: mailboxEmail ? '***' : null,
      reason: result.error,
    });
    return result;
  }

  const refreshResult = await outlookOAuthService.refreshAccessToken(mailboxEmail, refreshToken);
  if (!refreshResult) {
    result.error = 'Token refresh failed or invalidated';
    return result;
  }
  let accessToken = refreshResult.accessToken;

  const sinceIso = mailbox.last_synced_at
    ? new Date(mailbox.last_synced_at).toISOString()
    : '1970-01-01T00:00:00.000Z';

  let messages = [];
  let retries = 0;
  const maxRetries = RETRY_BACKOFF_MS.length;
  while (retries <= maxRetries) {
    try {
      messages = await outlookService.fetchEmailsSinceWithToken(
        accessToken,
        mailboxEmail,
        sinceIso,
        DEFAULT_TOP
      );
      break;
    } catch (err) {
      if (err.statusCode === 401 && retries === 0) {
        const refreshed = await outlookOAuthService.refreshAccessToken(mailboxEmail, refreshToken);
        if (refreshed) {
          accessToken = refreshed.accessToken;
          retries++;
          continue;
        }
      }
      if (err.statusCode === RATE_LIMIT_STATUS && retries < maxRetries) {
        const delay = RETRY_BACKOFF_MS[retries] || 4000;
        await new Promise((r) => setTimeout(r, delay));
        retries++;
        continue;
      }
      if (err.statusCode === 403) {
        result.error = err.message;
        return result;
      }
      result.error = err.message;
      logger.error('StaffMailFetcher fetch failed', {
        mailboxEmail: mailboxEmail ? '***' : null,
        error: err.message,
      });
      return result;
    }
  }

  logger.info('StaffMailFetcher mailbox fetch start', {
    mailboxEmail: mailboxEmail ? '***' : null,
    messageCount: messages.length,
  });

  let latestReceived = sinceIso;
  for (const msg of messages) {
    try {
      const { inserted, skipped } = await emailInboundSync.persistInboundGraphMessage(db, msg, {
        mailboxEmail,
        mailboxType: (mailbox.mailbox_type || 'PERSONAL').toUpperCase(),
        isSystemGenerated: false,
        parseLead: false,
        accessToken,
      });
      if (inserted) {
        result.saved++;
        if (
          inserted.conversationId &&
          inserted.mailboxEmail &&
          inserted.fromEmail &&
          !inserted.isSystemGenerated
        ) {
          try {
            const autoAssign = await emailAssignmentService.tryAutoAssignInboundToLead({
              emailId: inserted.id,
              conversationId: inserted.conversationId,
              mailboxEmail: inserted.mailboxEmail,
              fromEmail: inserted.fromEmail,
              subject: inserted.subject,
              receivedAt: inserted.receivedAt,
            });
            if (autoAssign.assigned) {
              logger.info('StaffMailFetcher auto-assigned to lead', {
                emailId: inserted.id,
                leadId: autoAssign.leadId,
              });
            }
          } catch (assignErr) {
            logger.warn('StaffMailFetcher auto-assign failed', {
              emailId: inserted.id,
              error: assignErr.message,
            });
          }
        }
      } else if (skipped) {
        result.skipped++;
      }
      if (msg.receivedDateTime && msg.receivedDateTime > latestReceived) {
        latestReceived = msg.receivedDateTime;
      }
    } catch (err) {
      logger.error('StaffMailFetcher insert failed', { messageId: msg.id, error: err.message });
    }
  }

  result.latestReceived = latestReceived;
  if (result.latestReceived) {
    try {
      await outlookMailboxRepo.updateLastSyncedAt(db, mailboxEmail, new Date(result.latestReceived));
    } catch (e) {
      logger.error('StaffMailFetcher update last_synced_at failed', { error: e.message });
    }
  }

  return result;
}

async function run() {
  const startTime = Date.now();
  logger.info('StaffMailFetcher started', { timestamp: new Date().toISOString() });

  const db = await pool.connect();
  let rows = [];
  try {
    rows = await outlookMailboxRepo.findAllActiveWithToken(db);
  } catch (err) {
    logger.error('StaffMailFetcher load mailboxes failed', { error: err.message });
    db.release();
    return { ran: true, mailboxes: 0, saved: 0, skipped: 0, errors: 1 };
  }

  if (!rows?.length) {
    db.release();
    return { ran: true, mailboxes: 0, saved: 0, skipped: 0, errors: 0 };
  }

  let totalSaved = 0;
  let totalSkipped = 0;
  let errors = 0;
  for (const mailbox of rows) {
    try {
      const result = await fetchOneMailbox(db, mailbox);
      totalSaved += result.saved || 0;
      totalSkipped += result.skipped || 0;
      if (result.error) errors++;
    } catch (err) {
      errors++;
      logger.error('StaffMailFetcher mailbox error', { error: err.message });
    }
  }
  db.release();

  logger.info('StaffMailFetcher finished', {
    durationMs: Date.now() - startTime,
    mailboxes: rows.length,
    saved: totalSaved,
    skipped: totalSkipped,
    errors,
  });
  return {
    ran: true,
    mailboxes: rows.length,
    saved: totalSaved,
    skipped: totalSkipped,
    errors,
  };
}

module.exports = { run, fetchOneMailbox };
