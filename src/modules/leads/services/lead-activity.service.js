/**
 * Log an activity for a lead (activity section). Use from lead.service, notes, tasks, threads.
 * When client is provided (e.g. inside a transaction), use it; otherwise use pool and release.
 * opts: { activityType, title, description?, performedBy?, performedByDisplay?, isInternal?, activityTag?, activityStatus?, oldValue?, newValue? }
 */
const { pool } = require('../../../config/database');
const activityRepo = require('../../../database/repositories/activity.repository');

const ENTITY_LEAD = 'lead';

async function logLeadActivity(leadId, opts, client = null) {
  const data = {
    entityType: ENTITY_LEAD,
    entityId: leadId,
    activityType: opts.activityType ?? 'stage_update',
    title: opts.title ?? 'Activity',
    description: opts.description ?? null,
    performedBy: opts.performedBy ?? null,
    performedByDisplay: opts.performedByDisplay ?? null,
    isInternal: opts.isInternal === true,
    activityTag: opts.activityTag ?? null,
    activityStatus: opts.activityStatus ?? null,
    oldValue: opts.oldValue ?? null,
    newValue: opts.newValue ?? null,
    callDurationMinutes: opts.callDurationMinutes ?? null,
  };
  if (client) {
    return activityRepo.create(client, data);
  }
  const c = await pool.connect();
  try {
    return await activityRepo.create(c, data);
  } finally {
    c.release();
  }
}

module.exports = { logLeadActivity };
