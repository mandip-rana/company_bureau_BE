const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'formation_uk_data';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    jurisdiction: row.jurisdiction ?? null,
    firstChoiceCompanyName: row.first_choice_company_name ?? null,
    secondChoiceCompanyName: row.second_choice_company_name ?? null,
    businessObjectives: row.business_objectives ?? null,
    placeOfActivities: row.place_of_activities ?? null,
    placeOfAdministration: row.place_of_administration ?? null,
    registeredOfficeAddress: row.registered_office_address ?? null,
    issuedSharesSummary: row.issued_shares_summary ?? null,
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

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (
       order_id, lead_id, order_form_request_id,
       jurisdiction, first_choice_company_name, second_choice_company_name,
       business_objectives, place_of_activities, place_of_administration,
       registered_office_address, issued_shares_summary,
       raw_payload_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
     RETURNING *`,
    [
      data.orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.jurisdiction ?? null,
      data.firstChoiceCompanyName ?? null,
      data.secondChoiceCompanyName ?? null,
      data.businessObjectives ?? null,
      data.placeOfActivities ?? null,
      data.placeOfAdministration ?? null,
      data.registeredOfficeAddress ?? null,
      data.issuedSharesSummary ?? null,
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
       jurisdiction = $4,
       first_choice_company_name = $5,
       second_choice_company_name = $6,
       business_objectives = $7,
       place_of_activities = $8,
       place_of_administration = $9,
       registered_office_address = $10,
       issued_shares_summary = $11,
       raw_payload_json = $12::jsonb,
       updated_at = NOW()
     WHERE order_id = $1
     RETURNING *`,
    [
      orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.jurisdiction ?? null,
      data.firstChoiceCompanyName ?? null,
      data.secondChoiceCompanyName ?? null,
      data.businessObjectives ?? null,
      data.placeOfActivities ?? null,
      data.placeOfAdministration ?? null,
      data.registeredOfficeAddress ?? null,
      data.issuedSharesSummary ?? null,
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
