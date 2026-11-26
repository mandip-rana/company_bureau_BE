/**
 * Round-robin assignment for auto-created leads (system-generated / cron).
 * Not used for manual lead creation.
 */

const userRepo = require('../../../database/repositories/user.repository');
const systemSettingsRepo = require('../../../database/repositories/system-settings.repository');
const logger = require('../../../infrastructure/logger/logger');

const ROUND_ROBIN_LEAD_LAST_INDEX_KEY = 'round_robin_lead_last_index';

/**
 * Get the next agent user id in round-robin order for lead assignment.
 * Persists last-used index in system_settings. Safe to call from cron (no transaction).
 * @returns {Promise<number|null>} User id of next agent, or null if no active agents
 */
async function getNextLeadAssignmentAgentId() {
  const agentIds = await userRepo.findActiveAgentIdsForAssignment();
  if (!agentIds.length) {
    logger.warn('Round robin: no active agents');
    return null;
  }
  const raw = await systemSettingsRepo.get(ROUND_ROBIN_LEAD_LAST_INDEX_KEY);
  const lastIndex = raw != null && raw !== '' ? parseInt(String(raw), 10) : -1;
  const nextIndex = lastIndex < 0 ? 0 : (lastIndex + 1) % agentIds.length;
  await systemSettingsRepo.set(ROUND_ROBIN_LEAD_LAST_INDEX_KEY, String(nextIndex));
  const userId = agentIds[nextIndex];
  logger.debug('Round robin lead assignment', { nextIndex, userId, totalAgents: agentIds.length });
  return userId;
}

module.exports = {
  getNextLeadAssignmentAgentId,
};
