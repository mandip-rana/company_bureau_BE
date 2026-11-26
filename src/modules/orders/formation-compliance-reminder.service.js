const {
  normalizeId,
  parseRouteId,
  isValidId,
} = require('../../shared/utils/id.util.js');
const constants = require('../../shared/constants');
const { pool } = require('../../config/database');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const formationComplianceReminderRepo = require('../../database/repositories/formation-compliance-reminder.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const logger = require('../../infrastructure/logger/logger');
const {
  buildRboFilingReminderHtml,
  buildFirstAnnualReturnReminderHtml,
  rboFilingReminderSubject,
  firstAnnualReturnReminderSubject,
  htmlToPlain,
} = require('./formation-compliance-reminder-email.builder');

const REMINDER_TYPES = Object.freeze({
  RBO: 'rbo_filing',
  FIRST_AR: 'first_annual_return_filing',
});

const ELIGIBLE_FORMATION_SERVICE_KEYS = new Set([
  'company_formation',
  'express_formation',
  'readymade_formation',
]);

const RBO_SERVICE_KEYS = new Set(['rbo_filing_aos', 'rbo_filing']);
const FIRST_AR_SERVICE_KEYS = new Set(['first_annual_return_filing_aos', 'first_annual_return']);

const REMINDER_CONFIG = Object.freeze({
  [REMINDER_TYPES.RBO]: {
    label: 'RBO Filing',
    monthsAfterIncorporation: 3,
    serviceKeys: RBO_SERVICE_KEYS,
  },
  [REMINDER_TYPES.FIRST_AR]: {
    label: 'First Annual Return Filing',
    monthsAfterIncorporation: 6,
    serviceKeys: FIRST_AR_SERVICE_KEYS,
  },
});

function normalizeServiceKey(key) {
  return String(key || '')
    .trim()
    .toLowerCase();
}

function parseDateOnlyInput(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function addMonthsToDateOnly(dateOnly, months) {
  const base = parseDateOnlyInput(dateOnly);
  if (!base) return null;
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCMonth(dt.getUTCMonth() + Number(months));
  return dt.toISOString().slice(0, 10);
}

/** Next 10:00 UTC on or after the target calendar date; if already past, next 10:00 UTC after now. */
function computeScheduledSendAt(incorporationDate, monthsAfter) {
  const targetDateOnly = addMonthsToDateOnly(incorporationDate, monthsAfter);
  if (!targetDateOnly) return null;
  const [y, m, d] = targetDateOnly.split('-').map(Number);
  let scheduled = new Date(Date.UTC(y, m - 1, d, 10, 0, 0, 0));
  const now = new Date();
  if (scheduled.getTime() <= now.getTime()) {
    scheduled = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10, 0, 0, 0)
    );
    while (scheduled.getTime() <= now.getTime()) {
      scheduled.setUTCDate(scheduled.getUTCDate() + 1);
    }
  }
  return scheduled;
}

function orderHasPurchasedService(lines, serviceKeys) {
  const wanted = serviceKeys instanceof Set ? serviceKeys : new Set(serviceKeys);
  return (lines || []).some((line) => {
    if (!line || line.isActive === false || line.status === 'cancelled') return false;
    return wanted.has(normalizeServiceKey(line.serviceKey));
  });
}

function findEligibleFormationService(lines) {
  return (lines || []).find((line) => {
    if (!line || line.isActive === false || line.status === 'cancelled') return false;
    return ELIGIBLE_FORMATION_SERVICE_KEYS.has(normalizeServiceKey(line.serviceKey));
  });
}

function mapScheduledRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    scheduled_at: row.scheduledAt,
    sent_at: row.sentAt,
    is_active: row.isActive,
    incorporation_date: row.incorporationDate,
  };
}

function buildReminderEligibility(reminderType, ctx) {
  const config = REMINDER_CONFIG[reminderType];
  const servicePurchased = orderHasPurchasedService(ctx.lines, config.serviceKeys);
  const scheduledRow = ctx.scheduledByType.get(reminderType) || null;
  const alreadySent = scheduledRow?.sentAt != null;
  const scheduledPending =
    scheduledRow?.isActive === true && scheduledRow?.sentAt == null;

  let ineligibleReason = null;
  if (!ctx.formationService) {
    ineligibleReason = 'no_eligible_formation_service';
  } else if (!ctx.isIncorporated) {
    ineligibleReason = 'company_not_incorporated';
  } else if (!ctx.incorporationDate) {
    ineligibleReason = 'incorporation_date_missing';
  } else if (servicePurchased) {
    ineligibleReason = 'service_already_purchased_on_order';
  } else if (alreadySent) {
    ineligibleReason = 'reminder_already_sent';
  }

  const eligibleToSchedule =
    !ineligibleReason && !alreadySent;

  const targetDateOnly = ctx.incorporationDate
    ? addMonthsToDateOnly(ctx.incorporationDate, config.monthsAfterIncorporation)
    : null;

  return {
    key: reminderType,
    label: config.label,
    service_purchased: servicePurchased,
    eligible_to_schedule: eligibleToSchedule,
    default_send_reminder: eligibleToSchedule && !servicePurchased,
    scheduled: mapScheduledRow(scheduledRow),
    scheduled_send_date: targetDateOnly,
    months_after_incorporation: config.monthsAfterIncorporation,
    ineligible_reason: ineligibleReason,
    is_scheduled_pending: scheduledPending,
  };
}

async function loadOrderReminderContext(client, orderId) {
  const oid = normalizeId(orderId);
  const order = await orderRepo.findById(client, oid);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const lines = await orderServiceRepo.listByOrderId(client, oid);
  const formationService = findEligibleFormationService(lines) || null;
  const incorporationDate = formationService?.dateOfIncorporation
    ? parseDateOnlyInput(formationService.dateOfIncorporation)
    : null;
  const isIncorporated =
    formationService?.isCompanyIncorporated === true ||
    (formationService?.companyNo != null && String(formationService.companyNo).trim() !== '') ||
    incorporationDate != null;

  const scheduledRows = await formationComplianceReminderRepo.listByOrderId(client, oid);
  const scheduledByType = new Map(scheduledRows.map((r) => [r.reminderType, r]));

  return {
    order,
    lines,
    formationService,
    incorporationDate,
    isIncorporated,
    scheduledByType,
    clientId: order.clientId != null ? normalizeId(order.clientId) : null,
  };
}

async function getEligibilityByOrderId(orderIdInput) {
  const orderId = parseRouteId(orderIdInput, 'order_id');
  const client = await pool.connect();
  try {
    const ctx = await loadOrderReminderContext(client, orderId);
    const formation = ctx.formationService
      ? {
          id: ctx.formationService.id,
          service_key: ctx.formationService.serviceKey,
          service_name: ctx.formationService.serviceName,
          is_company_incorporated: ctx.isIncorporated,
          date_of_incorporation: ctx.incorporationDate,
          company_no: ctx.formationService.companyNo ?? null,
        }
      : null;

    const reminders = {
      rbo_filing: buildReminderEligibility(REMINDER_TYPES.RBO, ctx),
      first_annual_return_filing: buildReminderEligibility(REMINDER_TYPES.FIRST_AR, ctx),
    };

    return {
      order_id: orderId,
      order_code: ctx.order.orderCode ?? null,
      client_id: ctx.clientId,
      formation_service: formation,
      reminders,
    };
  } finally {
    client.release();
  }
}

function parseScheduleFlags(body) {
  const b = body && typeof body === 'object' ? body : {};
  const readBool = (snake, camel) => {
    if (b[snake] !== undefined) return b[snake] === true;
    if (b[camel] !== undefined) return b[camel] === true;
    return false;
  };
  return {
    sendRbo: readBool('send_rbo_filing_reminder', 'sendRboFilingReminder'),
    sendFirstAr: readBool(
      'send_first_annual_return_filing_reminder',
      'sendFirstAnnualReturnFilingReminder'
    ),
  };
}

async function scheduleRemindersForOrder(orderIdInput, body, performedByUserId) {
  const orderId = parseRouteId(orderIdInput, 'order_id');
  const flags = parseScheduleFlags(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ctx = await loadOrderReminderContext(client, orderId);

    if (!ctx.formationService) {
      const err = new Error(
        'Order has no eligible formation service (company, express, or readymade)'
      );
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!ctx.isIncorporated || !ctx.incorporationDate) {
      const err = new Error('Company must be incorporated with a date of incorporation');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (!ctx.clientId || !isValidId(ctx.clientId)) {
      const err = new Error('Order has no linked client');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }

    const results = [];

    for (const [reminderType, enabled] of [
      [REMINDER_TYPES.RBO, flags.sendRbo],
      [REMINDER_TYPES.FIRST_AR, flags.sendFirstAr],
    ]) {
      const eligibility = buildReminderEligibility(reminderType, ctx);

      if (!enabled) {
        const deactivated = await formationComplianceReminderRepo.deactivatePendingByOrderAndType(
          client,
          orderId,
          reminderType
        );
        results.push({
          reminder_type: reminderType,
          action: deactivated ? 'cancelled' : 'skipped',
          scheduled: mapScheduledRow(deactivated),
        });
        continue;
      }

      if (!eligibility.eligible_to_schedule) {
        const err = new Error(
          `Cannot schedule ${eligibility.label}: ${eligibility.ineligible_reason || 'not eligible'}`
        );
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }

      const config = REMINDER_CONFIG[reminderType];
      const scheduledAt = computeScheduledSendAt(
        ctx.incorporationDate,
        config.monthsAfterIncorporation
      );

      const row = await formationComplianceReminderRepo.upsertReminder(client, {
        orderId,
        formationOrderServiceId: ctx.formationService.id,
        clientId: ctx.clientId,
        reminderType,
        incorporationDate: ctx.incorporationDate,
        scheduledAt,
        createdByUserId: performedByUserId ?? null,
      });

      if (!row) {
        const err = new Error(`${eligibility.label} reminder was already sent and cannot be rescheduled`);
        err.statusCode = constants.HTTP_STATUS.CONFLICT;
        throw err;
      }

      results.push({
        reminder_type: reminderType,
        action: 'scheduled',
        scheduled: mapScheduledRow(row),
      });
    }

    if (ctx.clientId) {
      const scheduledLabels = results
        .filter((r) => r.action === 'scheduled')
        .map((r) => REMINDER_CONFIG[r.reminder_type]?.label || r.reminder_type);
      const cancelledLabels = results
        .filter((r) => r.action === 'cancelled')
        .map((r) => REMINDER_CONFIG[r.reminder_type]?.label || r.reminder_type);

      let description = 'Formation compliance reminders updated.';
      if (scheduledLabels.length) {
        description += ` Scheduled: ${scheduledLabels.join(', ')}.`;
      }
      if (cancelledLabels.length) {
        description += ` Cancelled: ${cancelledLabels.join(', ')}.`;
      }

      await clientActivityService.logClientActivity(
        ctx.clientId,
        {
          activityType: 'order_updated',
          itemKind: 'system',
          referenceCode: ctx.order.orderCode || 'System',
          title: 'Formation compliance reminders scheduled',
          description,
          performedBy: performedByUserId ?? null,
          performedByDisplay: performedByUserId ? null : 'System',
          activityTag: 'EXTERNAL',
          activityStatus: 'COMPLETED',
          metadata: {
            orderId,
            results,
            incorporationDate: ctx.incorporationDate,
          },
        },
        client
      );
    }

    await client.query('COMMIT');

    const scheduledRows = await formationComplianceReminderRepo.listByOrderId(client, orderId);
    const scheduledByType = new Map(scheduledRows.map((r) => [r.reminderType, r]));

    return {
      order_id: orderId,
      incorporation_date: ctx.incorporationDate,
      results,
      eligibility: {
        rbo_filing: buildReminderEligibility(REMINDER_TYPES.RBO, { ...ctx, scheduledByType }),
        first_annual_return_filing: buildReminderEligibility(REMINDER_TYPES.FIRST_AR, {
          ...ctx,
          scheduledByType,
        }),
      },
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function shouldSkipReminderBeforeSend(dbClient, row) {
  const lines = await orderServiceRepo.listByOrderId(dbClient, row.order_id);
  const type = row.reminder_type;
  if (type === REMINDER_TYPES.RBO && orderHasPurchasedService(lines, RBO_SERVICE_KEYS)) {
    return 'rbo_service_purchased';
  }
  if (
    type === REMINDER_TYPES.FIRST_AR &&
    orderHasPurchasedService(lines, FIRST_AR_SERVICE_KEYS)
  ) {
    return 'first_annual_return_service_purchased';
  }
  return null;
}

async function processDueFormationComplianceReminders() {
  const dbClient = await pool.connect();
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  try {
    const rows = await formationComplianceReminderRepo.listDueForProcessing(
      dbClient,
      new Date()
    );

    for (const row of rows) {
      const reminderId = row.id;
      try {
        const skipReason = await shouldSkipReminderBeforeSend(dbClient, row);
        if (skipReason) {
          await formationComplianceReminderRepo.deactivate(dbClient, reminderId);
          skipped++;
          logger.info('Formation compliance reminder skipped before send', {
            reminderId,
            orderId: row.order_id,
            reason: skipReason,
          });
          continue;
        }

        const emailTo = String(row.client_email || '').trim();
        if (!emailTo) {
          await formationComplianceReminderRepo.deactivate(dbClient, reminderId);
          failed++;
          logger.warn('Formation compliance reminder deactivated: no client email', {
            reminderId,
            clientId: row.client_id,
          });
          continue;
        }

        const clientName = row.client_display_name || 'Client';
        const companyName = row.company_display_name || 'your company';
        let html;
        let subject;

        if (row.reminder_type === REMINDER_TYPES.RBO) {
          html = buildRboFilingReminderHtml({ clientName, companyName });
          subject = rboFilingReminderSubject(companyName);
        } else if (row.reminder_type === REMINDER_TYPES.FIRST_AR) {
          html = buildFirstAnnualReturnReminderHtml({ clientName, companyName });
          subject = firstAnnualReturnReminderSubject(companyName);
        } else {
          await formationComplianceReminderRepo.deactivate(dbClient, reminderId);
          failed++;
          continue;
        }

        const text = htmlToPlain(html);
        const emailService = require('../../infrastructure/email/ses.service');
        const r = await emailService.sendMail({ to: emailTo, subject, text, html });
        if (r.skipped) {
          logger.warn('Formation compliance reminder skipped (SES not configured)', {
            reminderId,
          });
          failed++;
          continue;
        }

        await formationComplianceReminderRepo.markSent(dbClient, reminderId);
        sent++;

        try {
          await clientActivityService.logClientActivity(
            row.client_id,
            {
              activityType: 'formation_compliance_reminder',
              itemKind: 'system',
              referenceCode: 'REMINDER',
              title:
                row.reminder_type === REMINDER_TYPES.RBO
                  ? 'RBO filing reminder sent'
                  : 'First annual return reminder sent',
              description: `Automated reminder emailed to ${emailTo}`,
              performedByDisplay: 'System',
              activityTag: 'CRON',
              activityStatus: 'COMPLETED',
              metadata: {
                reminderId,
                orderId: row.order_id,
                reminderType: row.reminder_type,
              },
            },
            null
          );
        } catch (actErr) {
          logger.warn('Formation compliance reminder activity log failed', {
            reminderId,
            err: actErr?.message,
          });
        }
      } catch (e) {
        failed++;
        logger.error('Formation compliance reminder send failed', {
          reminderId,
          err: e?.message || e,
        });
      }
    }
  } finally {
    dbClient.release();
  }

  return { sent, failed, skipped };
}

module.exports = {
  REMINDER_TYPES,
  getEligibilityByOrderId,
  scheduleRemindersForOrder,
  processDueFormationComplianceReminders,
};
