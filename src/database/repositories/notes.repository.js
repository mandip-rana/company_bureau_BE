/**
 * Generic notes table (entity_type, entity_id). Legacy use only.
 * Lead notes use lead_notes table; client notes use client_notes; order notes use order_notes.
 */

const { query } = require('../index');

const TABLE = 'notes';
const ENTITY_LEAD = 'lead';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    note: row.note,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

async function listByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE entity_type = $1 AND entity_id = $2 ORDER BY created_at DESC`,
    [ENTITY_LEAD, leadId]
  );
  return res.rows.map(toRow);
}

module.exports = { listByLeadId, toRow };
