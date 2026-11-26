/**
 * Email-to-lead automation: orchestration with full DB transactions.
 * One transaction per email: incoming_email -> enquiry -> lead -> client (optional) -> mark processed.
 */

const { pool } = require('../../../config/database');
const outlookService = require('../../../integrations/outlook/outlook.service');
const outlookOAuthService = require('../../email/outlook-oauth.service');
const systemSettingsRepo = require('../../../database/repositories/system-settings.repository');
const incomingEmailRepo = require('../../../database/repositories/incoming-email.repository');
const threadRepo = require('../../../database/repositories/thread.repository');
const enquiryRepo = require('../../../database/repositories/enquiry.repository');
const leadRepo = require('../../../database/repositories/lead.repository');
const departmentRepo = require('../../../database/repositories/department.repository');
const outlookMailboxRepo = require('../../../database/repositories/outlook-mailbox.repository');
const leadNotesRepo = require('../../../database/repositories/lead-notes.repository');
const leadActivityService = require('./lead-activity.service');
const emailParserService = require('./email-parser.service');
const emailGraphRow = require('../../email/services/email-graph-row.mapper');
const emailInboundSync = require('../../email/services/email-inbound-sync.service');
const emailLeadParse = require('../../email/services/email-lead-parse.util');
const { generateLeadCode } = require('../lead-code.generator');
const roundRobinAssignmentService = require('./round-robin-assignment.service');
const notificationService = require('../../notifications/notification.service');
const notificationSocket = require('../../notifications/notification.socket');
const { normalizeId, isValidId } = require('../../../shared/utils/id.util.js');

/** Run optional work inside a savepoint so a failure does not abort the outer transaction. */
async function runInSavepoint(client, savepointName, fn) {
  const sp = `sp_${savepointName}`.replace(/[^a-zA-Z0-9_]/g, '_');
  await client.query(`SAVEPOINT ${sp}`);
  try {
    const result = await fn();
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    return { ok: true, result };
  } catch (err) {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
    return { ok: false, error: err };
  }
}
const constants = require('../../../shared/constants');
const logger = require('../../../infrastructure/logger/logger');

const DEFAULT_DEPARTMENT_NAME = 'Sales(Default)';

const LOCK_KEY = 'email_lead_cron_lock';
const FETCH_LOCK_KEY = 'email_fetch_cron_lock';
const INCOMING_TO_LEAD_LOCK_KEY = 'incoming_to_lead_cron_lock';
const LAST_SYNC_KEY = 'last_email_sync_time';
const DUPLICATE_ENQUIRY_HOURS = 24;
const INCOMING_BATCH_SIZE = 100;

/**
 * When true, SYSTEM incoming emails create enquiry + lead (template / IncomingToLeadCron).
 * Set ENABLE_EMAIL_LEAD_AUTO_CREATE=false to disable lead creation; email fetch to incoming_emails still runs.
 * Default true when unset (preserves existing behaviour).
 */
function isEmailLeadAutoCreateEnabled() {
  const raw = process.env.ENABLE_EMAIL_LEAD_AUTO_CREATE;
  if (raw == null || String(raw).trim() === '') return true;
  return String(raw).toLowerCase() === 'true';
}

/** Subject is considered a lead if it contains "lead" (case-insensitive). */
function isLeadSubject(subject) {
  if (subject == null || typeof subject !== 'string') return false;
  return subject.trim().toLowerCase().includes('lead');
}

function toIncomingEmailRow(msg) {
  return emailGraphRow.mapGraphMessageToIncomingRow(msg, { parseLead: true, direction: 'INBOUND' });
}

/** Derive first/last name when missing: from fromName or email local part. Enquiries require first_name NOT NULL. */
function ensureEnquiryNames(parsed, row) {
  let firstName = parsed.firstName || null;
  let lastName = parsed.lastName || null;
  if (row.fromName && (row.fromName || '').trim()) {
    const parts = row.fromName.trim().split(/\s+/).filter(Boolean);
    if (!firstName && parts[0]) firstName = parts[0].slice(0, 100);
    if (!lastName && parts.length > 1) lastName = parts.slice(1).join(' ').slice(0, 100);
  }
  if (!firstName && parsed.email) {
    const local = parsed.email.split('@')[0];
    if (local) firstName = local.replace(/[._]/g, ' ').trim().slice(0, 100) || 'Unknown';
  }
  if (!firstName) firstName = 'Unknown';
  return { firstName, lastName };
}

function emitLeadAssignmentSocket(result) {
  const assignedToUserId = result?.assignedToUserId;
  if (!assignedToUserId) return;
  const n = result?.assignmentNotification;
  if (n) {
    notificationSocket.emitNewNotification(assignedToUserId, {
      id: n.id,
      title: n.title,
      message: n.message,
    });
  }
  notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
}

/** Process one incoming_emails row: parse, validate, create enquiry+lead if valid lead subject and not duplicate. */
async function processOneIncomingRow(client, row) {
  const incomingId = row.id;
  if (!isLeadSubject(row.subject)) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'not_lead_subject' };
  }

  const rowLike = {
    fromEmail: row.fromEmail ?? null,
    fromName: row.fromName ?? null,
  };

  let parsed;
  try {
    parsed = await emailLeadParse.parseLeadFieldsFromRowAsync(row);
  } catch (err) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'parse_error' };
  }

  parsed.email = parsed.email || row.fromEmail || null;
  const { firstName, lastName } = ensureEnquiryNames(parsed, rowLike);

  if (!firstName || !parsed.email) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'invalid_lead' };
  }

  // No duplicate restriction: multiple leads can be created from the same email. Later they can be assigned to one client via lead.client_id.
  const defaultDept = await departmentRepo.findByName(DEFAULT_DEPARTMENT_NAME);
  const leadCode = await generateLeadCode(client);
  const roundRobinAgentId = await roundRobinAssignmentService.getNextLeadAssignmentAgentId();
  const enquiry = await enquiryRepo.create(client, {
    leadCode,
    companyName: parsed.companyName,
    firstName,
    lastName,
    email: parsed.email,
    phone: parsed.phone,
    source: parsed.source || 'Email',
    formSource: parsed.formSource || 'Contact Us',
    type: 'Company Formation',
    status: 'New Lead',
    sourceWebsite: 'companyformation.ie',
    decisionTimeframe: '1-3 month',
    description: (row.subject && row.subject.trim()) || 'New Lead from Website',
    departmentId: defaultDept ? defaultDept.id : null,
    assignedToUserId: roundRobinAgentId ?? null,
    assignedByUserId: null,
    createdVia: 'cron',
    isAutoAssigned: true,
  });

  const existingLead = await leadRepo.findByEnquiryId(client, enquiry.id);
  if (existingLead) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'lead_already_exists', enquiryId: enquiry.id };
  }

  const lead = await leadRepo.create(client, {
    enquiryId: enquiry.id,
    leadCode,
    leadStage: 'New',
  });
  let assignmentNotification = null;
  if (roundRobinAgentId) {
    const label = leadCode || parsed.companyName || firstName || `Lead #${lead.id}`;
    assignmentNotification = await notificationService.create(client, {
      userId: roundRobinAgentId,
      assignedByUserId: null,
      type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
      entityType: 'lead',
      entityId: lead.id,
      title: 'Lead assigned',
      message: `New lead ${label} assigned to you.`,
      metadata: { leadCode, companyName: parsed.companyName ?? null },
      uniqueKey: `assignment_lead_${lead.id}_user_${roundRobinAgentId}`,
    });
  }

  // Threading: link email to thread by conversationId (non-breaking; legacy rows have no conversation_id)
  if (row.conversationId) {
    const threadLink = await runInSavepoint(client, `thread_${incomingId}`, async () => {
      let thread = await threadRepo.findByConversationId(client, row.conversationId);
      if (!thread) {
        thread = await threadRepo.create(client, {
          conversationId: row.conversationId,
          leadId: lead.id,
          subject: (row.subject && row.subject.trim()) || null,
          lastMessageAt: row.receivedAt,
        });
      } else {
        await threadRepo.updateLastMessageAt(client, thread.id, row.receivedAt);
      }
      await incomingEmailRepo.updateThreadId(client, incomingId, thread.id);
    });
    if (!threadLink.ok) {
      logger.warn('Email thread link failed (lead still created)', {
        incomingId,
        conversationId: row.conversationId,
        error: threadLink.error?.message,
      });
    }
  }

  await incomingEmailRepo.markProcessed(client, incomingId);
  return {
    status: 'created',
    enquiryId: enquiry.id,
    leadId: lead.id,
    assignedToUserId: roundRobinAgentId ?? null,
    assignmentNotification,
  };
}

/** Process one SYSTEM row: create enquiry+lead only, NO thread. Subject/body filter applied. */
async function processOneSystemRow(client, row) {
  const incomingId = row.id;
  if (!emailLeadParse.isSystemEmailSubjectOrBody(row)) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'not_system_template' };
  }

  const rowLike = {
    fromEmail: row.fromEmail ?? null,
    fromName: row.fromName ?? null,
  };

  let parsed;
  try {
    parsed = await emailLeadParse.parseLeadFieldsFromRowAsync(row);
  } catch (err) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'parse_error' };
  }

  parsed.email = parsed.email || row.fromEmail || null;
  const { firstName, lastName } = ensureEnquiryNames(parsed, rowLike);

  if (!firstName || !parsed.email) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'invalid_lead' };
  }

  // No duplicate restriction: multiple leads can be created from the same email. Later assign to one client via lead.client_id.
  const defaultDept = await departmentRepo.findByName(DEFAULT_DEPARTMENT_NAME);
  const leadCode = await generateLeadCode(client);
  const roundRobinAgentId = await roundRobinAssignmentService.getNextLeadAssignmentAgentId();
  const enquiry = await enquiryRepo.create(client, {
    leadCode,
    companyName: parsed.companyName,
    firstName,
    lastName,
    email: parsed.email,
    phone: parsed.phone,
    source: parsed.source || 'Email',
    formSource: parsed.formSource || 'Contact Us',
    type: 'Company Formation',
    status: 'New Lead',
    sourceWebsite: 'companyformation.ie',
    decisionTimeframe: '1-3 month',
    description: (row.subject && row.subject.trim()) || 'New Lead from Website',
    departmentId: defaultDept ? defaultDept.id : null,
    assignedToUserId: roundRobinAgentId ?? null,
    assignedByUserId: null,
    createdVia: 'cron',
    isAutoAssigned: true,
  });

  const existingLead = await leadRepo.findByEnquiryId(client, enquiry.id);
  if (existingLead) {
    await incomingEmailRepo.markProcessed(client, incomingId);
    return { status: 'skipped', reason: 'lead_already_exists', enquiryId: enquiry.id };
  }

  const lead = await leadRepo.create(client, {
    enquiryId: enquiry.id,
    leadCode,
    leadStage: 'New',
  });
  let assignmentNotification = null;
  if (roundRobinAgentId) {
    const label = leadCode || parsed.companyName || firstName || `Lead #${lead.id}`;
    assignmentNotification = await notificationService.create(client, {
      userId: roundRobinAgentId,
      assignedByUserId: null,
      type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
      entityType: 'lead',
      entityId: lead.id,
      title: 'Lead assigned',
      message: `New lead ${label} assigned to you.`,
      metadata: { leadCode, companyName: parsed.companyName ?? null },
      uniqueKey: `assignment_lead_${lead.id}_user_${roundRobinAgentId}`,
    });
  }

  await leadActivityService.logLeadActivity(
    lead.id,
    {
      activityType: 'stage_update',
      title: 'Lead created',
      description: 'Lead created from system-generated email',
      performedByDisplay: 'System Generated',
      activityTag: 'AUTO',
    },
    client
  );

  const noteText = await emailLeadParse.noteTextFromRowAsync(row);
  if (noteText) {
    const leadIdForNote = normalizeId(lead.id);
    const noteInsert = await runInSavepoint(client, `lead_note_${incomingId}`, async () => {
      if (!leadIdForNote || !isValidId(leadIdForNote)) {
        throw new Error('invalid lead id for lead_notes insert');
      }
      await leadNotesRepo.create(client, {
        leadId: leadIdForNote,
        note: noteText.slice(0, 65535),
        createdByUserId: null,
        isSystemGenerated: true,
      });
    });
    if (!noteInsert.ok) {
      logger.warn('processOneSystemRow: lead note insert failed (lead still created)', {
        leadId: lead.id,
        error: noteInsert.error?.message,
      });
    }
  }

  await incomingEmailRepo.markProcessed(client, incomingId);
  return {
    status: 'created',
    enquiryId: enquiry.id,
    leadId: lead.id,
    assignedToUserId: roundRobinAgentId ?? null,
    assignmentNotification,
  };
}

async function processOneEmail(client, msg) {
  const row = toIncomingEmailRow(msg);
  const inserted = await incomingEmailRepo.insertRaw(client, row);
  if (!inserted) {
    return { status: 'skipped', reason: 'duplicate_outlook_message_id' };
  }
  const rowWithId = { id: inserted.id, ...row };
  return processOneIncomingRow(client, rowWithId);
}

async function runEmailToLeadCycle() {
  if (!isEmailLeadAutoCreateEnabled()) {
    logger.info('EmailLeadCron skipped: ENABLE_EMAIL_LEAD_AUTO_CREATE is not true', {});
    return { ran: false, reason: 'email_lead_auto_create_disabled' };
  }

  const startTime = Date.now();
  logger.info('EmailLeadCron started', { timestamp: new Date().toISOString() });

  const acquired = await systemSettingsRepo.acquireLock(LOCK_KEY);
  if (!acquired) {
    logger.warn('EmailLeadCron skipped: lock held (overlap)', {});
    return { ran: false, reason: 'lock_held' };
  }

  let lastSyncTime;
  let emailsFetched = 0;
  let processed = 0;
  let skipped = 0;
  let errors = 0;

  try {
    lastSyncTime = await systemSettingsRepo.get(LAST_SYNC_KEY);
    const sinceIso = lastSyncTime || '1970-01-01T00:00:00.000Z';

    const messages = await outlookService.fetchEmailsSince(sinceIso, 100);
    emailsFetched = messages.length;
    logger.info('EmailLeadCron emails fetched', { count: emailsFetched, since: sinceIso });

    let latestReceived = sinceIso;
    for (const msg of messages) {
      if (!isLeadSubject(msg.subject)) {
        skipped++;
        if (msg.receivedDateTime && msg.receivedDateTime > latestReceived)
          latestReceived = msg.receivedDateTime;
        continue;
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let result;
        try {
          result = await processOneEmail(client, msg);
          await client.query('COMMIT');
        } catch (parseOrLogicErr) {
          await client.query('ROLLBACK').catch(() => {});
          errors++;
          logger.error('EmailLeadCron email failed', {
            outlookMessageId: msg.id,
            error: parseOrLogicErr.message,
            stack: parseOrLogicErr.stack,
          });
          try {
            const c2 = await pool.connect();
            await c2.query('BEGIN');
            await incomingEmailRepo.insertRawOrSetError(
              c2,
              toIncomingEmailRow(msg),
              parseOrLogicErr.message
            );
            await c2.query('COMMIT');
            c2.release();
          } catch (e) {
            logger.error('EmailLeadCron failed to save error_message', { error: e.message });
          }
          result = { status: 'skipped', reason: 'error' };
        }
        if (result.status === 'created') processed++;
        else skipped++;
        if (result.status === 'created') {
          emitLeadAssignmentSocket(result);
        }
        if (msg.receivedDateTime && msg.receivedDateTime > latestReceived)
          latestReceived = msg.receivedDateTime;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        errors++;
        logger.error('EmailLeadCron email failed', {
          outlookMessageId: msg.id,
          error: err.message,
          stack: err.stack,
        });
        try {
          const c2 = await pool.connect();
          await c2.query('BEGIN');
          await incomingEmailRepo.insertRawOrSetError(c2, toIncomingEmailRow(msg), err.message);
          await c2.query('COMMIT');
          c2.release();
        } catch (e) {
          logger.error('EmailLeadCron failed to save error_message', { error: e.message });
        }
      } finally {
        client.release();
      }
    }

    const newLastSync = latestReceived;
    await systemSettingsRepo.set(LAST_SYNC_KEY, newLastSync);
    logger.info('EmailLeadCron finished', {
      durationMs: Date.now() - startTime,
      emailsFetched,
      processed,
      skipped,
      errors,
      lastSyncTime: newLastSync,
    });
    return { ran: true, emailsFetched, processed, skipped, errors };
  } finally {
    await systemSettingsRepo.releaseLock(LOCK_KEY);
  }
}

/**
 * Cron 1: Fetch emails per mailbox. SYSTEM from env only. Store with mailbox_email, mailbox_type, is_system_generated; insert attachment metadata. No thread/lead here.
 * Lock is released right after fetching from Graph so the next cron run is not blocked during the insert/attachment phase.
 */
async function runFetchEmailsToIncomingCycle() {
  const startTime = Date.now();
  logger.info('EmailFetchCron started', { timestamp: new Date().toISOString() });

  const acquired = await systemSettingsRepo.acquireLock(FETCH_LOCK_KEY);
  if (!acquired) {
    logger.warn('EmailFetchCron skipped: lock held (overlap)', {});
    return { ran: false, reason: 'lock_held' };
  }

  let saved = 0;
  let skipped = 0;
  let latestReceived;

  try {
    const lastSyncTime = await systemSettingsRepo.get(LAST_SYNC_KEY);
    const sinceRaw = (lastSyncTime && String(lastSyncTime).trim()) || '1970-01-01T00:00:00.000Z';
    const sinceIso = /^\d{4}-\d{2}-\d{2}T[\d.:]+Z?$/i.test(sinceRaw)
      ? sinceRaw.trim()
      : '1970-01-01T00:00:00.000Z';

    const mailboxes = [];
    const leadInbox = (outlookService.config && outlookService.config.leadInboxEmail) || '';
    if (leadInbox) {
      mailboxes.push({ mailboxEmail: leadInbox, mailboxType: 'SYSTEM' });
    }
    if (mailboxes.length === 0) {
      logger.warn(
        'EmailFetchCron: no SYSTEM inbox (OUTLOOK_LEAD_INBOX_EMAIL). Staff mailboxes are synced by staff-mail-fetcher cron.'
      );
      await systemSettingsRepo.releaseLock(FETCH_LOCK_KEY);
      return { ran: true, saved: 0, skipped: 0 };
    }

    // When SYSTEM mailbox is also in outlook_mailboxes (same email in test, or shared mailbox connected), use delegated token so fetch works without application Mail.Read. In prod, SYSTEM is usually a different mailbox so we use app token.
    let delegatedTokenForLeadInbox = null;
    const sysMailboxEmail =
      (mailboxes[0] && (mailboxes[0].mailboxEmail || mailboxes[0].mailbox_email)) || '';
    const sysMailboxTrimmed = sysMailboxEmail ? String(sysMailboxEmail).trim() : '';
    if (sysMailboxTrimmed) {
      const clientForToken = await pool.connect();
      try {
        const row = await outlookMailboxRepo.findActiveByEmailCaseInsensitive(
          clientForToken,
          sysMailboxTrimmed
        );
        if (row && row.refresh_token) {
          const mailboxForRefresh = row.mailbox_email || sysMailboxTrimmed;
          const refreshed = await outlookOAuthService.refreshAccessToken(
            mailboxForRefresh,
            row.refresh_token
          );
          if (refreshed && refreshed.accessToken) {
            delegatedTokenForLeadInbox = refreshed.accessToken;
            logger.info('EmailFetchCron using delegated token for SYSTEM mailbox', {
              mailbox: mailboxForRefresh ? '***' : null,
            });
          } else {
            logger.debug(
              'EmailFetchCron delegated token refresh failed for SYSTEM mailbox, will try app token'
            );
          }
        } else {
          logger.debug(
            'EmailFetchCron SYSTEM mailbox not in outlook_mailboxes or inactive, using app token',
            {
              hasRow: !!row,
            }
          );
        }
      } finally {
        clientForToken.release();
      }
    }

    const messagesByMailbox = [];
    for (const mb of mailboxes) {
      const mailboxEmail = mb.mailboxEmail || mb.mailbox_email;
      const mailboxType = (mb.mailboxType || mb.mailbox_type || 'PERSONAL').toUpperCase();
      let messages = [];
      try {
        const useDelegated =
          delegatedTokenForLeadInbox &&
          String(mailboxEmail || '')
            .trim()
            .toLowerCase() === sysMailboxTrimmed.toLowerCase();
        if (useDelegated) {
          messages = await outlookService.fetchEmailsSinceWithToken(
            delegatedTokenForLeadInbox,
            mailboxEmail,
            sinceIso,
            100
          );
        } else {
          messages = await outlookService.fetchEmailsSince(sinceIso, 100, mailboxEmail);
        }
      } catch (err) {
        logger.error('EmailFetchCron fetch failed', {
          mailboxEmail: mailboxEmail ? '***' : null,
          error: err.message,
          statusCode: err.statusCode,
          hint:
            err.statusCode === 403
              ? 'Check Mail.Read permission (delegated or application) and tenant consent'
              : undefined,
        });
        continue;
      }
      if (messages.length === 0) {
        logger.info('EmailFetchCron no messages in range (empty inbox or filter)', {
          mailbox: mailboxEmail ? '***' : null,
          since: sinceIso,
        });
      } else {
        logger.info('EmailFetchCron fetched messages', {
          mailbox: mailboxEmail ? '***' : null,
          count: messages.length,
        });
      }
      messagesByMailbox.push({ mailboxEmail, mailboxType, messages });
    }

    await systemSettingsRepo.releaseLock(FETCH_LOCK_KEY);

    const db = await pool.connect();
    try {
      for (const { mailboxEmail, mailboxType, messages } of messagesByMailbox) {
        const isSystem = mailboxType === 'SYSTEM';

        for (const msg of messages) {
          await db.query('BEGIN');
          try {
            const tokenForMailbox =
              delegatedTokenForLeadInbox &&
              String(mailboxEmail || '')
                .trim()
                .toLowerCase() === sysMailboxTrimmed.toLowerCase()
                ? delegatedTokenForLeadInbox
                : null;
            const { inserted, skipped: rowSkipped } = await emailInboundSync.persistInboundGraphMessage(
              db,
              msg,
              {
                mailboxEmail,
                mailboxType,
                isSystemGenerated: isSystem,
                parseLead: isSystem && isEmailLeadAutoCreateEnabled(),
                accessToken: tokenForMailbox,
              }
            );
            if (inserted) {
              saved++;
            } else if (rowSkipped) {
              skipped++;
            }
            if (
              msg.receivedDateTime &&
              (!latestReceived || msg.receivedDateTime > latestReceived)
            ) {
              latestReceived = msg.receivedDateTime;
            }
            await db.query('COMMIT');
          } catch (err) {
            await db.query('ROLLBACK').catch(() => {});
            logger.error('EmailFetchCron insert failed', {
              outlookMessageId: msg.id,
              error: err.message,
            });
          }
        }
      }
      if (latestReceived === undefined) latestReceived = sinceIso;
      await systemSettingsRepo.set(LAST_SYNC_KEY, latestReceived);
    } finally {
      db.release();
    }

    if (saved === 0 && skipped === 0) {
      logger.info('EmailFetchCron no messages to save (empty fetch or no mailboxes)', {
        since: sinceIso,
      });
    }
    logger.info('EmailFetchCron finished', {
      durationMs: Date.now() - startTime,
      saved,
      skipped,
      lastSyncTime: latestReceived,
    });
    return { ran: true, saved, skipped };
  } finally {
    await systemSettingsRepo.releaseLock(FETCH_LOCK_KEY);
  }
}

/**
 * Cron 2: (1) Legacy unprocessed (no mailbox) -> enquiry+lead+thread. (2) System unprocessed -> enquiry+lead only, no thread.
 */
async function runIncomingToEnquiryLeadCycle() {
  if (!isEmailLeadAutoCreateEnabled()) {
    logger.info('IncomingToLeadCron skipped: ENABLE_EMAIL_LEAD_AUTO_CREATE is not true', {});
    return { ran: false, reason: 'email_lead_auto_create_disabled' };
  }

  const startTime = Date.now();
  logger.info('IncomingToLeadCron started', { timestamp: new Date().toISOString() });

  const acquired = await systemSettingsRepo.acquireLock(INCOMING_TO_LEAD_LOCK_KEY);
  if (!acquired) {
    logger.warn('IncomingToLeadCron skipped: lock held (overlap)', {});
    return { ran: false, reason: 'lock_held' };
  }

  let processed = 0;
  let skipped = 0;
  let errors = 0;

  try {
    const client = await pool.connect();
    try {
      const legacyRows = await incomingEmailRepo.findUnprocessedLegacy(client, INCOMING_BATCH_SIZE);
      for (const row of legacyRows) {
        try {
          await client.query('BEGIN');
          const result = await processOneIncomingRow(client, row);
          await client.query('COMMIT');
          if (result.status === 'created') processed++;
          else skipped++;
          if (result.status === 'created') {
            emitLeadAssignmentSocket(result);
          }
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          errors++;
          logger.error('IncomingToLeadCron legacy row failed', {
            incomingId: row.id,
            outlookMessageId: row.outlookMessageId,
            error: err.message,
          });
        }
      }

      const systemRows = await incomingEmailRepo.findUnprocessedSystem(client, INCOMING_BATCH_SIZE);
      for (const row of systemRows) {
        try {
          await client.query('BEGIN');
          const result = await processOneSystemRow(client, row);
          await client.query('COMMIT');
          if (result.status === 'created') processed++;
          else skipped++;
          if (result.status === 'created') {
            emitLeadAssignmentSocket(result);
          }
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          errors++;
          logger.error('IncomingToLeadCron system row failed', {
            incomingId: row.id,
            outlookMessageId: row.outlookMessageId,
            error: err.message,
          });
        }
      }
    } finally {
      client.release();
    }

    logger.info('IncomingToLeadCron finished', {
      durationMs: Date.now() - startTime,
      processed,
      skipped,
      errors,
    });
    return { ran: true, processed, skipped, errors };
  } finally {
    await systemSettingsRepo.releaseLock(INCOMING_TO_LEAD_LOCK_KEY);
  }
}

module.exports = {
  isEmailLeadAutoCreateEnabled,
  runEmailToLeadCycle,
  runFetchEmailsToIncomingCycle,
  runIncomingToEnquiryLeadCycle,
  processOneEmail,
  processOneIncomingRow,
};
