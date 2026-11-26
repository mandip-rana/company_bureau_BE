const TABLE = 'service_client_document_requirements';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    serviceKey: row.service_key,
    requirementKey: row.requirement_key,
    documentName: row.document_name,
    requirementKind: row.requirement_kind,
    stageKey: row.stage_key ?? null,
    sequenceNo: row.sequence_no,
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listActiveByServiceKey(client, serviceKey) {
  const k = String(serviceKey || '').trim();
  if (!k) return [];
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE service_key = $1 AND is_active = true
     ORDER BY sequence_no ASC, id ASC`,
    [k]
  );
  return res.rows.map((r) => toRow(r));
}

module.exports = {
  toRow,
  listActiveByServiceKey,
};
