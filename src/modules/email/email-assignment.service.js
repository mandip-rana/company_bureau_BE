const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Email assignment: Create Lead from Email, Assign Email to Entity (LEAD/CLIENT/ORDER).
 * Does not modify manual lead creation (lead.service.createManual).
 */

const { pool } = require('../../config/database');
const incomingEmailRepo = require('../../database/repositories/incoming-email.repository');
const threadRepo = require('../../database/repositories/thread.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderRepo = require('../../database/repositories/order.repository');
const leadService = require('../leads/lead.service');
const emailLeadParse = require('./services/email-lead-parse.util');
const logger = require('../../infrastructure/logger/logger');

function deriveFirstLastName(fromName, fromEmail) {
  let first = null;
  let last = null;
  if (fromName && (fromName || '').trim()) {
    const parts = String(fromName).trim().split(/\s+/).filter(Boolean);
    if (parts[0]) first = parts[0].slice(0, 100);
    if (parts.length > 1) last = parts.slice(1).join(' ').slice(0, 100);
  }
  if (!first && fromEmail) {
    const local = String(fromEmail).split('@')[0];
    if (local) first = local.replace(/[._]/g, ' ').trim().slice(0, 100) || 'Unknown';
  }
  if (!first) first = 'Unknown';
  return { firstName: first, lastName: last };
}

/**
 * Build a suggested lead payload from an incoming email (Flow 1 helper).
 * Does NOT create a lead; just derives basic info so the caller can present
 * a pre-filled form to the user.
 */
async function buildLeadPayloadFromEmail(emailId, assignedByUserId = null) {
  const client = await pool.connect();
  try {
    const email = await incomingEmailRepo.findById(client, emailId);
    if (!email) {
      return { success: false, error: 'Email not found' };
    }

    const { firstName, lastName } = deriveFirstLastName(email.fromName, email.fromEmail);
    let companyName = 'TBD';
    let phone = null;
    try {
      const parsed = await emailLeadParse.parseLeadFieldsFromRowAsync(email);
      if (parsed.companyName) companyName = parsed.companyName;
      if (parsed.phone) phone = parsed.phone;
    } catch (_) {}

    const payload = {
      first_name: firstName,
      last_name: lastName,
      email: email.fromEmail || '',
      phone: phone,
      company_name: companyName,
      source: 'Email',
      form_source: 'Contact Us',
      enquiry_type: 'Company Formation',
      source_website: 'companyformation.ie',
      decision_timeframe: '1-3 month',
      description: (email.subject && email.subject.trim()) || 'New Lead from Email',
      lead_status: 'New Lead',
      department_id: null,
      assigned_to_user_id: null,
      assigned_by_user_id: assignedByUserId,
    };

    return { success: true, payload };
  } catch (err) {
    logger.error('buildLeadPayloadFromEmail failed', { emailId, error: err.message });
    throw err;
  } finally {
    client.release?.();
  }
}

/**
 * Internal helper: find client ids by email (normalized), up to 2 results (for "multiple" detection).
 */
async function findClientIdsByEmailInternal(dbClient, email) {
  if (!email || typeof email !== 'string' || !email.trim()) return [];
  const normalized = email.trim().toLowerCase();
  const res = await dbClient.query(
    `SELECT id FROM clients WHERE LOWER(TRIM(email)) = $1 ORDER BY created_at DESC NULLS LAST, id DESC LIMIT 2`,
    [normalized]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/**
 * Internal helper: find lead ids by email (normalized), up to 2 results (for "multiple" detection).
 * Mirrors leadRepo.findLeadIdByEmail semantics but returns up to two ids for safety.
 */
async function findLeadIdsByEmailInternal(dbClient, email) {
  if (!email || typeof email !== 'string' || !email.trim()) return [];
  const normalized = email.trim().toLowerCase();
  const res = await dbClient.query(
    `SELECT l.id
       FROM leads l
       JOIN enquiries e ON e.id = l.enquiry_id
      WHERE LOWER(TRIM(e.email)) = $1
      ORDER BY l.created_at DESC NULLS LAST, l.id DESC
      LIMIT 2`,
    [normalized]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/**
 * Try to auto-assign an inbound email, with priority:
 * 1) Existing thread for (conversationId, mailboxEmail)
 * 2) CLIENT by fromEmail
 * 3) LEAD by fromEmail
 *
 * Safe for multi-entity threads:
 * - If any thread already exists for (conversationId, mailboxEmail), we attach this email to that thread only
 *   and do NOT override existing entity assignments.
 *
 * Call after inserting an inbound email (e.g. staff-mail-fetcher). Uses its own transaction.
 *
 * @param {{ emailId: number, conversationId: string, mailboxEmail: string, fromEmail: string, subject?: string, receivedAt?: Date }} payload
 * @returns {Promise<{ assigned: boolean, source?: string, reason?: string, clientId?: number, leadId?: number, threadId?: number }>}
 */
async function tryAutoAssignInboundEmail(payload) {
  const { emailId, conversationId, mailboxEmail, fromEmail, subject, receivedAt } = payload || {};
  if (!fromEmail || !conversationId || !mailboxEmail) {
    return { assigned: false };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 1) THREAD-FIRST: if any thread already exists for this conversation+mailbox,
    //    attach this email to that thread and do NOT change entity assignments.
    const existingThreads = await threadRepo.findByConversationAndMailbox(
      client,
      conversationId,
      mailboxEmail
    );
    if (existingThreads && existingThreads.length > 0) {
      const thread = existingThreads[0];
      const email = await incomingEmailRepo.findById(client, emailId);

      // Safety: if this email is already linked to this thread with same entity, no-op.
      const sameThread =
        email &&
        email.threadId != null &&
        thread.id != null &&
        String(email.threadId) === String(thread.id) &&
        (email.entityType || null) === (thread.entityType || null) &&
        (email.entityId == null ||
          sameId(email.entityId, thread.entityId || email.entityId));

      if (!sameThread) {
        // Only update this email's thread id; do not touch entity_type/entity_id to avoid overriding manual assignment.
        await incomingEmailRepo.updateThreadId(client, emailId, thread.id);
      }

      await client.query('COMMIT');
      logger.info('tryAutoAssignInboundEmail attached to existing thread', {
        emailId,
        threadId: thread.id,
        entityType: thread.entityType,
        entityId: thread.entityId,
      });
      return {
        assigned: true,
        source: 'existing-thread',
        leadId: thread.entityType === 'LEAD' ? thread.entityId : undefined,
        threadId: thread.id,
      };
    }

    // 2) No existing thread: CLIENT-FIRST match by sender email.
    const clientIds = await findClientIdsByEmailInternal(client, fromEmail);
    if (clientIds.length > 1) {
      await client.query('ROLLBACK');
      return { assigned: false, reason: 'multiple-clients' };
    }
    if (clientIds.length === 1) {
      const clientId = clientIds[0];

      let thread = await threadRepo.findByConversationMailboxAndEntity(
        client,
        conversationId,
        mailboxEmail,
        'CLIENT',
        clientId
      );
      if (!thread) {
        thread = await threadRepo.createWithEntity(client, {
          conversationId,
          entityType: 'CLIENT',
          entityId: clientId,
          mailboxEmail,
          subject: subject ?? null,
          lastMessageAt: receivedAt ?? null,
        });
      }

      await incomingEmailRepo.updateThreadAndEntityForConversationAndMailbox(
        client,
        conversationId,
        mailboxEmail,
        thread.id,
        'CLIENT',
        clientId
      );

      await client.query('COMMIT');
      logger.info('tryAutoAssignInboundEmail assigned via auto-client-match', {
        emailId,
        clientId,
        threadId: thread.id,
      });
      return { assigned: true, source: 'auto-client', clientId, threadId: thread.id };
    }

    // 3) No client match: attempt LEAD match by sender email.
    const leadIds = await findLeadIdsByEmailInternal(client, fromEmail);
    if (leadIds.length > 1) {
      await client.query('ROLLBACK');
      return { assigned: false, reason: 'multiple-leads' };
    }
    if (leadIds.length === 0) {
      await client.query('ROLLBACK');
      return { assigned: false };
    }
    const leadId = leadIds[0];

    let thread = await threadRepo.findByConversationMailboxAndEntity(
      client,
      conversationId,
      mailboxEmail,
      'LEAD',
      leadId
    );
    if (!thread) {
      // threadRepo.createWithEntity is already idempotent for (conversationId, mailboxEmail, entity).
      thread = await threadRepo.createWithEntity(client, {
        conversationId,
        entityType: 'LEAD',
        entityId: leadId,
        mailboxEmail,
        subject: subject ?? null,
        lastMessageAt: receivedAt ?? null,
      });
    }

    // Safety: if emails in this conversation+mailbox are already linked to this LEAD+thread,
    // this update is effectively a no-op; we keep it simple and rely on SQL idempotence.
    await incomingEmailRepo.updateThreadAndEntityForConversationAndMailbox(
      client,
      conversationId,
      mailboxEmail,
      thread.id,
      'LEAD',
      leadId
    );

    await client.query('COMMIT');
    logger.info('tryAutoAssignInboundEmail assigned via auto-lead-match', {
      emailId,
      leadId,
      threadId: thread.id,
    });
    return { assigned: true, source: 'auto-lead', leadId, threadId: thread.id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('tryAutoAssignInboundEmail failed', {
      emailId,
      fromEmail: fromEmail ? '***' : null,
      error: err.message,
    });
    return { assigned: false };
  } finally {
    client.release();
  }
}

/**
 * Backwards-compatible alias for existing callers.
 * Delegates to tryAutoAssignInboundEmail while preserving the old name.
 */
async function tryAutoAssignInboundToLead(payload) {
  return tryAutoAssignInboundEmail(payload);
}

/**
 * Assign email (and its conversation in same mailbox) to an existing entity. Creates thread if needed.
 */
async function assignEmailToEntity(emailId, entityType, entityId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const email = await incomingEmailRepo.findById(client, emailId);
    if (!email) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Email not found' };
    }

    const allowed = ['LEAD', 'CLIENT', 'ORDER'];
    if (!allowed.includes(entityType)) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Invalid entity_type' };
    }

    if (entityType === 'LEAD') {
      const lead = await leadRepo.findById(client, entityId);
      if (!lead) {
        await client.query('ROLLBACK');
        return { success: false, error: 'Lead not found' };
      }
    } else if (entityType === 'CLIENT') {
      const c = await clientRepo.findById(client, entityId);
      if (!c) {
        await client.query('ROLLBACK');
        return { success: false, error: 'Client not found' };
      }
    } else if (entityType === 'ORDER') {
      const order = await orderRepo.findById(client, entityId);
      if (!order) {
        await client.query('ROLLBACK');
        return { success: false, error: 'Order not found' };
      }
    }

    const conversationId = email.conversationId;
    const mailboxEmail = email.mailboxEmail || '';
    if (!conversationId || !mailboxEmail) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Email has no conversation or mailbox; cannot assign' };
    }

    let thread = await threadRepo.findByConversationMailboxAndEntity(
      client,
      conversationId,
      mailboxEmail,
      entityType,
      entityId
    );
    if (!thread) {
      thread = await threadRepo.createWithEntity(client, {
        conversationId,
        entityType,
        entityId,
        mailboxEmail,
        subject: email.subject,
        lastMessageAt: email.receivedAt,
      });
    }

    await incomingEmailRepo.updateThreadAndEntityForConversationAndMailbox(
      client,
      conversationId,
      mailboxEmail,
      thread.id,
      entityType,
      entityId
    );
    await client.query('COMMIT');
    return { success: true, thread };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('assignEmailToEntity failed', {
      emailId,
      entityType,
      entityId,
      error: err.message,
    });
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  buildLeadPayloadFromEmail,
  assignEmailToEntity,
  tryAutoAssignInboundEmail,
  tryAutoAssignInboundToLead,
};
