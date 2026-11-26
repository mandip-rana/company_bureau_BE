const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'commission_settings_history';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    commissionSettingsId: normalizeId(row.commission_settings_id),
    status: row.status,
    changes: row.changes ?? [],
    oldValue: row.old_value ?? null,
    newValue: row.new_value ?? null,
    changedByUserId: row.changed_by_user_id != null ? normalizeId(row.changed_by_user_id) : null,
    createdAt: row.created_at,
    changedByFirstName: row.changed_by_first_name ?? null,
    changedByLastName: row.changed_by_last_name ?? null,
  };
}

async function archiveApplied(db, commissionSettingsId) {
  await db.query(
    `UPDATE ${TABLE}
     SET status = 'archived'
     WHERE commission_settings_id = $1 AND status = 'applied'`,
    [normalizeId(commissionSettingsId)]
  );
}

async function create(db, data) {
  const res = await db.query(
    `INSERT INTO ${TABLE}
     (commission_settings_id, status, changes, old_value, new_value, changed_by_user_id)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6)
     RETURNING *`,
    [
      normalizeId(data.commissionSettingsId),
      data.status ?? 'applied',
      JSON.stringify(data.changes ?? []),
      data.oldValue != null ? JSON.stringify(data.oldValue) : null,
      data.newValue != null ? JSON.stringify(data.newValue) : null,
      data.changedByUserId != null ? normalizeId(data.changedByUserId) : null,
    ]
  );
  return toRow(res.rows[0]);
}

async function listBySettingsId(db, commissionSettingsId, { limit = 50 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const res = await db.query(
    `SELECT h.*,
            u.first_name AS changed_by_first_name,
            u.last_name AS changed_by_last_name
     FROM ${TABLE} h
     LEFT JOIN users u ON u.id = h.changed_by_user_id
     WHERE h.commission_settings_id = $1
     ORDER BY h.created_at DESC
     LIMIT $2`,
    [normalizeId(commissionSettingsId), safeLimit]
  );
  return res.rows.map(toRow);
}

module.exports = {
  toRow,
  archiveApplied,
  create,
  listBySettingsId,
};
