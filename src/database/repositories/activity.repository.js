const { query } = require('../index');

const TABLE = 'activities';
const ENTITY_LEAD = 'lead';

const TAG_LABELS = { AUTO: 'Auto', INTERNAL: 'Internal', EXTERNAL: 'External' };
const STATUS_LABELS = { COMPLETED: 'Completed', PENDING: 'Pending' };

function toRow(row) {
  if (!row) return null;
  const userName =
    row.performed_by_display != null && String(row.performed_by_display).trim()
      ? String(row.performed_by_display).trim()
      : row.performer_first_name != null || row.performer_last_name != null
        ? [row.performer_first_name, row.performer_last_name].filter(Boolean).join(' ').trim() || null
        : null;
  const activityTag = row.activity_tag ? (TAG_LABELS[row.activity_tag] || row.activity_tag) : null;
  const activityStatus = row.activity_status ? (STATUS_LABELS[row.activity_status] || row.activity_status) : null;
  return {
    id: row.id,
    leadId: row.entity_type === ENTITY_LEAD ? row.entity_id : null,
    entityType: row.entity_type,
    entityId: row.entity_id,
    activityType: row.activity_type,
    title: row.title,
    description: row.description,
    timestamp: row.created_at,
    performedBy: row.performed_by,
    userName: userName || null,
    isInternal: row.is_internal === true,
    createdAt: row.created_at,
    callDurationMinutes: row.call_duration_minutes != null ? row.call_duration_minutes : null,
    activityTag,
    activityStatus,
    oldValue: row.old_value || null,
    newValue: row.new_value || null,
  };
}

/**
 * Create an activity record (e.g. for lead). Pass client when inside a transaction.
 * data: { entityType, entityId, activityType, title, description?, performedBy?, performedByDisplay?, isInternal?, activityTag?, activityStatus?, oldValue?, newValue?, callDurationMinutes? }
 */
async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (entity_type, entity_id, activity_type, title, description, performed_by, performed_by_display, is_internal, activity_tag, activity_status, old_value, new_value, call_duration_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id, entity_type, entity_id, activity_type, title, description, performed_by, performed_by_display, is_internal, activity_tag, activity_status, old_value, new_value, call_duration_minutes, created_at`,
    [
      data.entityType ?? 'lead',
      data.entityId,
      data.activityType ?? 'stage_update',
      data.title ?? '',
      data.description ?? null,
      data.performedBy ?? null,
      data.performedByDisplay ?? null,
      data.isInternal === true,
      data.activityTag ?? null,
      data.activityStatus ?? null,
      data.oldValue ?? null,
      data.newValue ?? null,
      data.callDurationMinutes ?? null,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * List all activities for a lead (lead activity section). Includes performer name and UI fields.
 */
async function listByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT a.id, a.entity_type, a.entity_id, a.activity_type, a.title, a.description,
            a.performed_by, a.performed_by_display, a.is_internal, a.created_at,
            a.call_duration_minutes, a.activity_tag, a.activity_status, a.old_value, a.new_value,
            u.first_name AS performer_first_name, u.last_name AS performer_last_name
     FROM ${TABLE} a
     LEFT JOIN users u ON u.id = a.performed_by
     WHERE a.entity_type = $1 AND a.entity_id = $2
     ORDER BY a.created_at DESC`,
    [ENTITY_LEAD, leadId]
  );
  return res.rows.map(toRow);
}

module.exports = { create, listByLeadId, toRow };
