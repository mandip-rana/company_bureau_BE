const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'public.order_submission_services';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    submissionId: row.submission_id,
    serviceKey: row.service_key,
    serviceName: row.service_name,
    extractedPayload: row.extracted_payload ?? null,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (submission_id, service_key, service_name, extracted_payload)
     VALUES ($1::uuid, $2, $3, $4::jsonb)
     RETURNING *`,
    [
      normalizeId(data.submissionId),
      data.serviceKey,
      data.serviceName,
      data.extractedPayload == null ? null : JSON.stringify(data.extractedPayload),
    ]
  );
  return toRow(res.rows[0]);
}

module.exports = {
  toRow,
  create,
};
