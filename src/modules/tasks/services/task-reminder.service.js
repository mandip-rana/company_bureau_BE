const { pool } = require('../../../config/database');
const taskReminderEventRepo = require('../../../database/repositories/task-reminder-event.repository');
const taskRepo = require('../../../database/repositories/task.repository');
const userRepo = require('../../../database/repositories/user.repository');
const leadRepo = require('../../../database/repositories/lead.repository');
const emailService = require('../../../infrastructure/email/ses.service');
const logger = require('../../../infrastructure/logger/logger');

/**
 * Format date for ICS (YYYYMMDDTHHMMSSZ).
 */
function toIcsDate(d) {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return date.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}

/**
 * Escape text for ICS (replace \ with \\, ; with \;, , with \,).
 */
function escapeIcsText(str) {
  if (!str || typeof str !== 'string') return '';
  return str.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

/**
 * Build ICS calendar event for task reminder.
 */
function buildTaskIcs(task, subject, description) {
  const uid = `task-reminder-${task.id}-${Date.now()}@companybureau`;
  const dtstamp = toIcsDate(new Date());
  const dtstart = toIcsDate(task.endAt || task.startAt) || toIcsDate(new Date());
  const dtend = dtstart;
  const summary = escapeIcsText(subject || task.subject || 'Task Reminder');
  const desc = escapeIcsText(description || task.description || '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Company Bureau//Task Reminder//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${dtstart}`,
    `DTEND:${dtend}`,
    `SUMMARY:${summary}`,
    desc ? `DESCRIPTION:${desc}` : null,
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
}

/**
 * Build HTML email body for task reminder.
 */
function buildReminderHtml(task, lead, subject, description) {
  const startStr = task.endAt
    ? (task.endAt instanceof Date ? task.endAt : new Date(task.endAt)).toLocaleString('en-GB', {
        dateStyle: 'full',
        timeStyle: 'short',
        timeZone: 'UTC',
      })
    : 'N/A';
  const endStr = null;
  const leadInfo = lead
    ? `${[lead.firstName, lead.lastName].filter(Boolean).join(' ')} - ${lead.companyName || 'N/A'}${lead.email ? ` (${lead.email})` : ''}`
    : 'N/A';
  const parts = [
    '<h2>Task Reminder</h2>',
    `<p><strong>Task:</strong> ${escapeHtml(subject || task.subject)}</p>`,
    description ? `<p><strong>Notes:</strong><br/>${escapeHtml(description).replace(/\n/g, '<br/>')}</p>` : '',
    task.followupType ? `<p><strong>Type:</strong> ${escapeHtml(task.followupType)}</p>` : '',
    `<p><strong>Scheduled end:</strong> ${startStr}</p>`,
    task.priority ? `<p><strong>Priority:</strong> ${escapeHtml(task.priority)}</p>` : '',
    task.territory ? `<p><strong>Territory:</strong> ${escapeHtml(task.territory)}</p>` : '',
    `<p><strong>Lead:</strong> ${escapeHtml(leadInfo)}</p>`,
    '<p>Please add this to your calendar. A calendar event is attached.</p>',
  ];
  return `<!DOCTYPE html><html><body>${parts.filter(Boolean).join('')}</body></html>`;
}

function escapeHtml(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function runDueReminders(limit = 50) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const now = new Date();
    const events = await taskReminderEventRepo.findDueForUpdate(client, now, limit);
    if (!events.length) {
      await client.query('COMMIT');
      return { ran: true, sent: 0, skipped: 0, failed: 0 };
    }

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const ev of events) {
      try {
        const task = await taskRepo.findById(client, ev.taskId);
        if (!task) {
          skipped++;
          await taskReminderEventRepo.markFailed(client, ev.id, 'Task not found');
          continue;
        }
        const userRow = await userRepo.findById(ev.userId);
        if (!userRow || !userRow.email) {
          skipped++;
          await taskReminderEventRepo.markFailed(client, ev.id, 'User or email not found');
          continue;
        }
        const subject = ev.subject || `Task Reminder: ${task.subject}`;
        const description = ev.body || task.description || '';
        const lead = task.leadId ? await leadRepo.findByIdWithEnquiryAndClient(client, task.leadId) : null;
        const text =
          ev.body ||
          `Task Reminder: ${task.subject}\n\n${description ? `Notes: ${description}\n\n` : ''}Scheduled end: ${task.endAt?.toISOString?.() || task.endAt || task.startAt?.toISOString?.() || task.startAt}`;
        const html = buildReminderHtml(task, lead, task.subject, description);
        const icsContent = buildTaskIcs(task, task.subject, description);
        const attachments = [
          {
            filename: 'reminder.ics',
            content: icsContent,
            contentType: 'text/calendar; method=REQUEST',
          },
        ];
        await emailService.sendMail({
          to: userRow.email,
          subject,
          text,
          html,
          attachments,
        });
        await taskReminderEventRepo.markSent(client, ev.id, new Date());
        sent++;
      } catch (err) {
        failed++;
        logger.error('Task reminder send failed', { eventId: ev.id, error: err.message });
        await taskReminderEventRepo.markFailed(client, ev.id, err.message);
      }
    }

    await client.query('COMMIT');
    return { ran: true, sent, skipped, failed };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('runDueReminders failed', { error: err.message });
    return { ran: false, error: err.message };
  } finally {
    client.release();
  }
}

module.exports = {
  runDueReminders,
};

