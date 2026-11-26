const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'formation_express_data';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    formationService: row.formation_service ?? null,
    companyTypeLabel: row.company_type_label ?? null,
    isClg: row.is_clg,
    hasShares: row.has_shares,
    regOfficeChoice: row.reg_office_choice != null ? Number(row.reg_office_choice) : null,
    registeredOfficeProvider: row.registered_office_provider ?? null,
    registeredOfficeAddress: row.registered_office_address ?? null,
    tradingSameAsRegisteredOffice: row.trading_same_as_registered_office ?? null,
    centralAdminSameAsRegisteredOffice: row.central_admin_same_as_registered_office ?? null,
    shareCapitalSummary: row.share_capital_summary ?? null,
    deliverySummary: row.delivery_summary ?? null,
    specialInstructions: row.special_instructions ?? null,
    heardAboutUs: row.heard_about_us ?? null,
    firstChoiceCompanyName: row.first_choice_company_name ?? null,
    secondChoiceCompanyName: row.second_choice_company_name ?? null,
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
       formation_service, company_type_label, is_clg, has_shares, reg_office_choice,
       registered_office_provider, registered_office_address,
       trading_same_as_registered_office, central_admin_same_as_registered_office,
       share_capital_summary, delivery_summary, special_instructions, heard_about_us,
       first_choice_company_name, second_choice_company_name,
       raw_payload_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::jsonb)
     RETURNING *`,
    [
      data.orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.formationService ?? null,
      data.companyTypeLabel ?? null,
      data.isClg ?? null,
      data.hasShares ?? null,
      data.regOfficeChoice ?? null,
      data.registeredOfficeProvider ?? null,
      data.registeredOfficeAddress ?? null,
      data.tradingSameAsRegisteredOffice ?? null,
      data.centralAdminSameAsRegisteredOffice ?? null,
      data.shareCapitalSummary ?? null,
      data.deliverySummary ?? null,
      data.specialInstructions ?? null,
      data.heardAboutUs ?? null,
      data.firstChoiceCompanyName ?? null,
      data.secondChoiceCompanyName ?? null,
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
       formation_service = $4,
       company_type_label = $5,
       is_clg = $6,
       has_shares = $7,
       reg_office_choice = $8,
       registered_office_provider = $9,
       registered_office_address = $10,
       trading_same_as_registered_office = $11,
       central_admin_same_as_registered_office = $12,
       share_capital_summary = $13,
       delivery_summary = $14,
       special_instructions = $15,
       heard_about_us = $16,
       first_choice_company_name = $17,
       second_choice_company_name = $18,
       raw_payload_json = $19::jsonb,
       updated_at = NOW()
     WHERE order_id = $1
     RETURNING *`,
    [
      orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.formationService ?? null,
      data.companyTypeLabel ?? null,
      data.isClg ?? null,
      data.hasShares ?? null,
      data.regOfficeChoice ?? null,
      data.registeredOfficeProvider ?? null,
      data.registeredOfficeAddress ?? null,
      data.tradingSameAsRegisteredOffice ?? null,
      data.centralAdminSameAsRegisteredOffice ?? null,
      data.shareCapitalSummary ?? null,
      data.deliverySummary ?? null,
      data.specialInstructions ?? null,
      data.heardAboutUs ?? null,
      data.firstChoiceCompanyName ?? null,
      data.secondChoiceCompanyName ?? null,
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
