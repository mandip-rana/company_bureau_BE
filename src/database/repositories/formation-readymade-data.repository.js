const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'formation_readymade_data';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    existingCompanyName: row.existing_company_name ?? null,
    proposedNewName: row.proposed_new_name ?? null,
    dateOfChanges: row.date_of_changes ?? null,
    companyObjectives: row.company_objectives ?? null,
    newRegisteredOfficeAddress: row.new_registered_office_address ?? null,
    companyActivities: row.company_activities ?? null,
    naceCodeUpdateRequested: row.nace_code_update_requested ?? null,
    increaseIssuedSharesRequested: row.increase_issued_shares_requested ?? null,
    issuedSharesTarget: row.issued_shares_target ?? null,
    rawPayloadJson: row.raw_payload_json ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function jsonParam(rawPayloadJson) {
  if (rawPayloadJson != null && typeof rawPayloadJson === 'object') {
    return JSON.stringify(rawPayloadJson);
  }
  return rawPayloadJson ?? null;
}

/**
 * @param {object} client
 * @param {object} data
 */
async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (
       order_id, lead_id, order_form_request_id,
       existing_company_name, proposed_new_name, date_of_changes, company_objectives,
       new_registered_office_address, company_activities,
       nace_code_update_requested, increase_issued_shares_requested, issued_shares_target,
       raw_payload_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
     RETURNING *`,
    [
      data.orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.existingCompanyName ?? null,
      data.proposedNewName ?? null,
      data.dateOfChanges ?? null,
      data.companyObjectives ?? null,
      data.newRegisteredOfficeAddress ?? null,
      data.companyActivities ?? null,
      data.naceCodeUpdateRequested ?? null,
      data.increaseIssuedSharesRequested ?? null,
      data.issuedSharesTarget ?? null,
      jsonParam(data.rawPayloadJson),
    ]
  );
  return mapRow(res.rows[0]);
}

async function findByOrderId(client, orderId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE order_id = $1 LIMIT 1`, [orderId]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

async function updateByOrderId(client, orderId, data) {
  const res = await client.query(
    `UPDATE ${TABLE} SET
       lead_id = COALESCE($2, lead_id),
       order_form_request_id = COALESCE($3, order_form_request_id),
       existing_company_name = $4,
       proposed_new_name = $5,
       date_of_changes = $6,
       company_objectives = $7,
       new_registered_office_address = $8,
       company_activities = $9,
       nace_code_update_requested = $10,
       increase_issued_shares_requested = $11,
       issued_shares_target = $12,
       raw_payload_json = $13::jsonb,
       updated_at = NOW()
     WHERE order_id = $1
     RETURNING *`,
    [
      orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.existingCompanyName ?? null,
      data.proposedNewName ?? null,
      data.dateOfChanges ?? null,
      data.companyObjectives ?? null,
      data.newRegisteredOfficeAddress ?? null,
      data.companyActivities ?? null,
      data.naceCodeUpdateRequested ?? null,
      data.increaseIssuedSharesRequested ?? null,
      data.issuedSharesTarget ?? null,
      jsonParam(data.rawPayloadJson),
    ]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

module.exports = {
  create,
  findByOrderId,
  updateByOrderId,
  mapRow,
};
