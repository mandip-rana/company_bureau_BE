const TABLE = 'aml_assessments';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    amlProfileId: row.aml_profile_id,
    externalAssessmentId: row.external_assessment_id != null ? Number(row.external_assessment_id) : null,
    templateId: row.template_id != null ? Number(row.template_id) : null,
    status: row.status,
    accessToken: row.access_token ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findByProfileId(client, profileId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE aml_profile_id = $1 ORDER BY id DESC LIMIT 1`,
    [profileId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (aml_profile_id, external_assessment_id, template_id, status, access_token)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      data.amlProfileId,
      data.externalAssessmentId,
      data.templateId ?? null,
      data.status ?? 'inprogress',
      data.accessToken ?? null,
    ]
  );
  return toRow(res.rows[0]);
}

async function updateStatus(client, id, status) {
  const res = await client.query(
    `UPDATE ${TABLE} SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, status]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByExternalId(client, externalAssessmentId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE external_assessment_id = $1`, [
    externalAssessmentId,
  ]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  findByProfileId,
  create,
  updateStatus,
  findByExternalId,
};
