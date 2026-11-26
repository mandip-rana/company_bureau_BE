const cron = require('node-cron');
const logger = require('../infrastructure/logger/logger');
const amlOnboardingReminderService = require('../modules/aml/aml-onboarding-reminder.service');
const orderServiceStageReminderService = require('../modules/orders/order-service-stage-reminder.service');
const formationComplianceReminderService = require('../modules/orders/formation-compliance-reminder.service');

/** Daily 10:00 UTC — scheduled manual AML onboarding reminder emails. */
const SCHEDULE = '0 10 * * *';

let task = null;

function isEnabled() {
  return String(process.env.ENABLE_CRON || '').toLowerCase() === 'true';
}

async function run() {
  try {
    const result = await amlOnboardingReminderService.processDueAmlOnboardingReminders();
    const stageResult = await orderServiceStageReminderService.processDueOrderServiceStageReminders();
    const formationComplianceResult =
      await formationComplianceReminderService.processDueFormationComplianceReminders();
    const merged = {
      ...result,
      stage_reminders: stageResult,
      formation_compliance_reminders: formationComplianceResult,
    };
    if (
      (result?.sent || 0) > 0 ||
      (result?.failed || 0) > 0 ||
      (result?.auto_stopped || 0) > 0 ||
      (stageResult?.sent || 0) > 0 ||
      (stageResult?.failed || 0) > 0 ||
      (stageResult?.auto_stopped || 0) > 0 ||
      (formationComplianceResult?.sent || 0) > 0 ||
      (formationComplianceResult?.failed || 0) > 0 ||
      (formationComplianceResult?.skipped || 0) > 0
    ) {
      logger.info('AML onboarding reminder cron', merged);
    }
    return merged;
  } catch (err) {
    logger.error('AML onboarding reminder cron failed', {
      message: err.message,
      stack: err.stack,
    });
    return { processed: 0, sent: 0, failed: 0, error: err.message };
  }
}

function start() {
  if (!isEnabled()) return;
  if (task) return;
  task = cron.schedule(SCHEDULE, run, { timezone: 'UTC' });
  logger.info('AML onboarding reminder cron started (daily 10:00 UTC)');
}

function stop() {
  if (task) {
    task.stop();
    task = null;
  }
}

module.exports = { start, stop, run };
