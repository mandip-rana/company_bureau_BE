const TABLE = 'aml_parties';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    amlProfileId: row.aml_profile_id,
    externalPartyId: row.external_party_id != null ? Number(row.external_party_id) : null,
    partyType: row.party_type,
    isCorporate: row.is_corporate === true,
    userRef: row.user_ref,
    sourceData: row.source_data ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function findByUserRef(client, userRef) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE user_ref = $1`, [userRef]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByProfileId(client, profileId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE aml_profile_id = $1 ORDER BY id ASC`,
    [profileId]
  );
  return res.rows.map(toRow);
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (aml_profile_id, external_party_id, party_type, is_corporate, user_ref, source_data)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING *`,
    [
      data.amlProfileId,
      data.externalPartyId ?? null,
      data.partyType,
      data.isCorporate === true,
      data.userRef,
      data.sourceData == null ? null : JSON.stringify(data.sourceData),
    ]
  );
  return toRow(res.rows[0]);
}

async function updateExternalPartyId(client, id, externalPartyId) {
  await client.query(
    `UPDATE ${TABLE} SET external_party_id = $2, updated_at = NOW() WHERE id = $1`,
    [id, externalPartyId]
  );
}

async function deleteById(client, id) {
  await client.query(`DELETE FROM ${TABLE} WHERE id = $1`, [id]);
}

async function deleteByProfileId(client, profileId) {
  await client.query(`DELETE FROM ${TABLE} WHERE aml_profile_id = $1`, [profileId]);
}

module.exports = {
  toRow,
  findByUserRef,
  listByProfileId,
  create,
  updateExternalPartyId,
  deleteById,
  deleteByProfileId,
};
