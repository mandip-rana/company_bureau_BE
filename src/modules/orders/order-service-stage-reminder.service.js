const logger = require('../../infrastructure/logger/logger');
const { pool } = require('../../config/database');
const stageReminderRepo = require('../../database/repositories/order-service-stage-reminder.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const stageActionRepo = require('../../database/repositories/stage-action.repository');
const stageActionDocumentRepo = require('../../database/repositories/stage-action-document.repository');
const stageActionGeneratedDocumentRepo = require('../../database/repositories/stage-action-generated-document.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const {
  buildOrderServiceStageReminderHtml,
  reminderSubjectFromOriginal,
  htmlToPlainReminder,
} = require('./order-service-stage-reminder-email.builder');

const TERMINAL = new Set(['completed', 'skipped', 'cancelled']);

/** Same next-run rule as AML onboarding reminders: next 10:00 UTC slot, intervalDays ahead. */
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

async function deactivateRemindersForTerminalStages() {
  let stopped = 0;
  let scanned = 0;
  let afterId = 0;
  const batchSize = 300;
  const db = await pool.connect();
  try {
    for (;;) {
      const rows = await stageReminderRepo.listActiveAfterId(afterId, batchSize);
      if (!rows.length) break;
      for (const row of rows) {
        scanned++;
        try {
          const st = await orderServiceStageRepo.findById(db, row.stage_id);
          if (st && TERMINAL.has(String(st.status || '').toLowerCase())) {
            await stageReminderRepo.deactivate(row.id);
            stopped++;
          }
        } catch (e) {
          logger.error('Order service stage reminder terminal check failed', {
            reminderId: row.id,
            err: e?.message || e,
          });
        }
      }
      afterId = rows[rows.length - 1].id;
      if (rows.length < batchSize) break;
    }
  } finally {
    db.release();
  }
  return { scanned, stopped };
}

async function processDueOrderServiceStageReminders() {
  let autoStopped = { scanned: 0, stopped: 0 };
  try {
    autoStopped = await deactivateRemindersForTerminalStages();
  } catch (e) {
    logger.error('Order service stage reminder auto-stop sweep failed', { err: e?.message || e });
  }

  const rows = await stageReminderRepo.listDueForProcessing(new Date());
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    const reminderId = row.id;
    try {
      const db = await pool.connect();
      let stageName = 'Order stage';
      let stageStatus = '';
      try {
        const st = await orderServiceStageRepo.findById(db, row.stage_id);
        if (st) {
          stageName = st.stageName || stageName;
          stageStatus = String(st.status || '').toLowerCase();
        }
      } finally {
        db.release();
      }

      if (TERMINAL.has(stageStatus)) {
        await stageReminderRepo.deactivate(reminderId);
        continue;
      }

      const action = await stageActionRepo.findById(row.stage_action_id);
      if (!action || !action.meta) {
        await stageReminderRepo.deactivate(reminderId);
        continue;
      }

      const meta = action.meta;
      const originalSubject = meta.subject || '';
      const originalBody = meta.message_body || meta.messageBody || '';

      const uploadedDocs = await stageActionDocumentRepo.listLinkedDocumentsWithUrls(row.stage_action_id);
      const generatedDocs = await stageActionGeneratedDocumentRepo.listLinkedGeneratedDocumentsWithUrls(
        row.stage_action_id
      );
      const docs = [...uploadedDocs, ...generatedDocs];
      const clientName = row.client_display_name || 'Client';
      const html = buildOrderServiceStageReminderHtml({
        clientDisplayName: clientName,
        stageName,
        actionType: meta.action_type || meta.actionType,
        originalMessageBodyHtml: originalBody,
        documents: docs,
      });
      const subject = reminderSubjectFromOriginal(originalSubject);
      const text = htmlToPlainReminder(clientName, stageName, html);

      const emailTo = String(row.client_email || '').trim();
      if (!emailTo) {
        await stageReminderRepo.deactivate(reminderId);
        failed++;
        continue;
      }

      const emailService = require('../../infrastructure/email/ses.service');
      const r = await emailService.sendMail({ to: emailTo, subject, text, html });
      if (r.skipped) {
        failed++;
        continue;
      }

      const nextAt = computeNextReminderRunAtUtc(row.reminder_interval_days);
      await stageReminderRepo.markReminderSent(reminderId, nextAt);

      const clientId = row.client_id != null ? Number(row.client_id) : null;
      if (clientId) {
        try {
          await clientActivityService.logClientActivity(
            clientId,
            {
              activityType: 'order_service_stage_reminder',
              itemKind: 'system',
              referenceCode: 'STAGE_REMINDER',
              title: 'Order service stage reminder sent',
              description: `Scheduled reminder emailed to ${emailTo}`,
              performedByDisplay: 'System',
              activityTag: 'CRON',
              activityStatus: 'COMPLETED',
              metadata: {
                reminderId,
                orderId: row.order_id,
                stageId: row.stage_id,
                stageActionId: row.stage_action_id,
                intervalDays: row.reminder_interval_days,
              },
            },
            null
          );
        } catch (actErr) {
          logger.error('Order service stage reminder activity log failed', {
            reminderId,
            err: actErr?.message,
          });
        }
      }

      sent++;
    } catch (e) {
      failed++;
      logger.error('Order service stage reminder send failed', {
        reminderId: row?.id,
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

module.exports = {
  processDueOrderServiceStageReminders,
  deactivateRemindersForTerminalStages,
  computeNextReminderRunAtUtc,
};
