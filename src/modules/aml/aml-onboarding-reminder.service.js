const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const logger = require('../../infrastructure/logger/logger');
const { pool } = require('../../config/database');
const { isClientQuestionnaireTemplateConfigured } = require('../../config/aml-hq-credentials');
const reminderRepo = require('../../database/repositories/client-aml-onboarding-reminder.repository');
const amlProfileRepo = require('../../database/repositories/aml-profile.repository');
const amlAssessmentRepo = require('../../database/repositories/aml-assessment.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const {
  buildReminderEmailHtml,
  reminderSubjectLine,
  htmlToPlainReminder,
} = require('./aml-onboarding-reminder-email.builder');

/** Next 10:00 UTC slot at least `intervalDays` calendar days ahead, strictly after `now`. */
function computeNextReminderRunAtUtc(intervalDays) {
  const now = new Date();
  const days = Number(intervalDays);
  let t = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10, 0, 0, 0)
  );
  t.setUTCDate(t.getUTCDate() + days);
  while (t.getTime() <= now.getTime()) {
    t.setUTCDate(t.getUTCDate() + 1);
  }
  return t;
}

/**
 * Whether flagged onboarding items for this reminder are satisfied in CRM DB.
 * - aml / vif / corp / rel: aml_profiles.status === 'completed' (covers manual items once profile onboarding is complete).
 * - asm: latest aml_assessments.status === 'completed' when questionnaire template is configured; otherwise N/A.
 */
async function areReminderFlaggedItemsComplete(row) {
  const anyFlag =
    row.flag_aml === true ||
    row.flag_asm === true ||
    row.flag_vif === true ||
    row.flag_corp === true ||
    row.flag_rel === true;
  if (!anyFlag) return false;

  const needProfileCompleted =
    row.flag_aml === true ||
    row.flag_vif === true ||
    row.flag_corp === true ||
    row.flag_rel === true;
  const needAsmCompleted =
    row.flag_asm === true && isClientQuestionnaireTemplateConfigured();

  const dbClient = await pool.connect();
  try {
    const profile =
      needProfileCompleted || needAsmCompleted
        ? await amlProfileRepo.findByClientId(dbClient, row.client_id)
        : null;

    if (needProfileCompleted) {
      if (!profile || String(profile.status || '').toLowerCase() !== 'completed') return false;
    }

    if (needAsmCompleted) {
      const assessment = profile
        ? await amlAssessmentRepo.findByProfileId(dbClient, profile.id)
        : null;
      if (!assessment || String(assessment.status || '').toLowerCase() !== 'completed') {
        return false;
      }
    }

    return true;
  } finally {
    dbClient.release();
  }
}

async function logReminderAutoStopActivity(row, description) {
  try {
    await clientActivityService.logClientActivity(
      row.client_id,
      {
        activityType: 'aml_onboarding_reminder',
        itemKind: 'system',
        referenceCode: 'REMINDER_STOP',
        title: 'AML onboarding reminders stopped (requirements met)',
        description:
          description ||
          'Scheduled onboarding reminders were stopped automatically after flagged items were completed.',
        performedByDisplay: 'System',
        activityTag: 'CRON',
        activityStatus: 'COMPLETED',
        metadata: {
          reminderId: row.id,
          orderServiceId: row.order_service_id,
          flags: {
            aml: row.flag_aml === true,
            asm: row.flag_asm === true,
            vif: row.flag_vif === true,
            corp: row.flag_corp === true,
            rel: row.flag_rel === true,
          },
        },
      },
      null
    );
  } catch (actErr) {
    logger.warn('AML onboarding reminder stop: activity log failed', {
      reminderId: row.id,
      err: actErr?.message,
    });
  }
}

/**
 * Deactivate reminders whose flagged items are complete (runs before sending due reminders).
 */
async function deactivateCompletedAmlOnboardingReminders() {
  let stopped = 0;
  let scanned = 0;
  let afterId = 0;
  const batchSize = 300;

  for (;;) {
    const rows = await reminderRepo.listActiveAfterId(afterId, batchSize);
    if (!rows.length) break;
    scanned += rows.length;
    afterId = rows[rows.length - 1].id;

    for (const row of rows) {
      if (!(await areReminderFlaggedItemsComplete(row))) continue;
      await reminderRepo.deactivate(row.id);
      await logReminderAutoStopActivity(row);
      stopped++;
    }
  }

  return { scanned, stopped };
}

/**
 * Cron: send due AML onboarding reminder emails (SES), reschedule or deactivate.
 */
async function processDueAmlOnboardingReminders() {
  const autoStopped = await deactivateCompletedAmlOnboardingReminders();
  const rows = await reminderRepo.listDueForProcessing(new Date());
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      if (await areReminderFlaggedItemsComplete(row)) {
        await reminderRepo.deactivate(row.id);
        await logReminderAutoStopActivity(
          row,
          'Reminder was due but onboarding requirements were already met; no email sent.'
        );
        logger.info('AML onboarding reminder deactivated before send (requirements met)', {
          reminderId: row.id,
          clientId: row.client_id,
        });
        continue;
      }

      const emailTo = String(row.client_email || '').trim();
      if (!emailTo) {
        await reminderRepo.deactivate(row.id);
        logger.warn('AML onboarding reminder deactivated: no client email', {
          reminderId: row.id,
          clientId: row.client_id,
        });
        continue;
      }

      const flags = {
        aml: row.flag_aml === true,
        asm: row.flag_asm === true,
        vif: row.flag_vif === true,
        corp: row.flag_corp === true,
        rel: row.flag_rel === true,
      };

      const clientName = row.client_display_name || 'Client';
      const html = buildReminderEmailHtml({ clientName, flags });
      const subject = reminderSubjectLine();
      const text = htmlToPlainReminder(clientName, flags);

      const emailService = require('../../infrastructure/email/ses.service');
      const r = await emailService.sendMail({ to: emailTo, subject, text, html });
      if (r.skipped) {
        logger.warn('AML onboarding reminder skipped (SES not configured)', { reminderId: row.id });
        failed++;
        continue;
      }

      const nextAt = computeNextReminderRunAtUtc(row.reminder_interval_days);
      await reminderRepo.markReminderSent(row.id, nextAt);

      try {
        await clientActivityService.logClientActivity(
          row.client_id,
          {
            activityType: 'aml_onboarding_reminder',
            itemKind: 'system',
            referenceCode: 'REMINDER',
            title: 'AML onboarding reminder sent',
            description: `Scheduled reminder emailed to ${emailTo}`,
            performedByDisplay: 'System',
            activityTag: 'CRON',
            activityStatus: 'COMPLETED',
            metadata: {
              reminderId: row.id,
              orderServiceId: row.order_service_id,
              intervalDays: row.reminder_interval_days,
              flags,
            },
          },
          null
        );
      } catch (actErr) {
        logger.error('AML onboarding reminder activity log failed', {
          reminderId: row.id,
          err: actErr?.message,
        });
      }

      sent++;
    } catch (e) {
      failed++;
      logger.error('AML onboarding reminder send failed', {
        reminderId: row.id,
        err: e?.message || e,
      });
    }
  }

  return {
    processed: rows.length,
    sent,
    failed,
    auto_stopped_scanned: autoStopped.scanned,
    auto_stopped: autoStopped.stopped,
  };
}

/**
 * Validate optional schedule; return null if disabled. Call before sending email so invalid schedule never sends half-done.
 */
async function normalizeScheduleReminderOrNull(clientId, body) {
  if (!body || typeof body !== 'object') return null;
  const schedule = body.schedule_reminder === true || body.scheduleReminder === true;
  if (!schedule) return null;

  const orderServiceId = normalizeId(body.order_service_id ?? body.orderServiceId);
  const intervalDays = Number(body.reminder_interval_days ?? body.reminderIntervalDays);
  const flags = body.flags;

  if (!orderServiceId || !isValidId(orderServiceId)) {
    const err = new Error('When schedule_reminder is true, order_service_id is required');
    err.statusCode = 400;
    throw err;
  }
  if (!Number.isFinite(intervalDays) || intervalDays < 1 || intervalDays > 365) {
    const err = new Error('reminder_interval_days must be a number from 1 to 365 (days)');
    err.statusCode = 400;
    throw err;
  }
  if (!flags || typeof flags !== 'object') {
    const err = new Error('flags object is required when schedule_reminder is true');
    err.statusCode = 400;
    throw err;
  }

  const os = await reminderRepo.assertOrderServiceBelongsToClient(orderServiceId, clientId);
  if (!os) {
    const err = new Error('order_service_id does not belong to this client');
    err.statusCode = 400;
    throw err;
  }

  return {
    orderServiceId,
    intervalDays,
    flagAml: flags.aml === true,
    flagAsm: flags.asm === true,
    flagVif: flags.vif === true,
    flagCorp: flags.corp === true,
    flagRel: flags.rel === true,
  };
}

async function persistAmlOnboardingReminder(clientId, normalized, subject, messageBodyHtml) {
  const nextRemindAt = computeNextReminderRunAtUtc(normalized.intervalDays);
  const row = await reminderRepo.upsertReminder({
    clientId,
    orderServiceId: normalized.orderServiceId,
    reminderIntervalDays: normalized.intervalDays,
    flagAml: normalized.flagAml,
    flagAsm: normalized.flagAsm,
    flagVif: normalized.flagVif,
    flagCorp: normalized.flagCorp,
    flagRel: normalized.flagRel,
    initialSubject: subject,
    initialMessageBodyHtml: messageBodyHtml,
    nextRemindAt,
  });

  return {
    reminder_id: row.id,
    order_service_id: row.order_service_id,
    next_remind_at: row.next_remind_at,
    reminder_interval_days: normalized.intervalDays,
    flags: {
      aml: normalized.flagAml,
      asm: normalized.flagAsm,
      vif: normalized.flagVif,
      corp: normalized.flagCorp,
      rel: normalized.flagRel,
    },
  };
}

module.exports = {
  processDueAmlOnboardingReminders,
  deactivateCompletedAmlOnboardingReminders,
  areReminderFlaggedItemsComplete,
  normalizeScheduleReminderOrNull,
  persistAmlOnboardingReminder,
  computeNextReminderRunAtUtc,
};
