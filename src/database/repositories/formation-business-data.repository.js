const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'formation_business_data';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    businessTradingNameType: row.business_trading_name_type ?? null,
    limitedCompanyBusinessName: row.limited_company_business_name ?? null,
    soleTrader: row.sole_trader ?? null,
    partnership: row.partnership ?? null,
    clientName: row.client_name ?? null,
    clientCompanyName: row.client_company_name ?? null,
    clientEmail: row.client_email ?? null,
    clientPhone: row.client_phone ?? null,
    businessNameRequired: row.business_name_required ?? null,
    natureOfBusiness: row.nature_of_business ?? null,
    principalPlaceOfBusiness: row.principal_place_of_business ?? null,
    existingLimitedCompanyNameNo: row.existing_limited_company_name_no ?? null,
    noOfBeneficialOwners:
      row.no_of_beneficial_owners != null ? Number(row.no_of_beneficial_owners) : null,
    beneficialOwnersJson: row.beneficial_owners_json ?? null,
    noOfIndividuals: row.no_of_individuals != null ? Number(row.no_of_individuals) : null,
    individualsJson: row.individuals_json ?? null,
    additionalServicesJson: row.additional_services_json ?? null,
    amlCftJson: row.aml_cft_json ?? null,
    paAmlStatusJson: row.pa_aml_status_json ?? null,
    specialInstructions: row.special_instructions ?? null,
    paymentMethod: row.payment_method ?? null,
    rawPayloadJson: row.raw_payload_json ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function jp(v) {
  if (v != null && typeof v === 'object') return JSON.stringify(v);
  return v ?? null;
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (
       order_id, lead_id, order_form_request_id,
       business_trading_name_type, limited_company_business_name, sole_trader, partnership,
       client_name, client_company_name, client_email, client_phone,
       business_name_required, nature_of_business,
       principal_place_of_business, existing_limited_company_name_no,
       no_of_beneficial_owners, beneficial_owners_json,
       no_of_individuals, individuals_json,
       additional_services_json, aml_cft_json, pa_aml_status_json,
       special_instructions, payment_method, raw_payload_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19::jsonb, $20::jsonb, $21::jsonb, $22::jsonb, $23, $24, $25::jsonb)
     RETURNING *`,
    [
      data.orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.businessTradingNameType ?? null,
      data.limitedCompanyBusinessName ?? null,
      data.soleTrader ?? null,
      data.partnership ?? null,
      data.clientName ?? null,
      data.clientCompanyName ?? null,
      data.clientEmail ?? null,
      data.clientPhone ?? null,
      data.businessNameRequired ?? null,
      data.natureOfBusiness ?? null,
      data.principalPlaceOfBusiness ?? null,
      data.existingLimitedCompanyNameNo ?? null,
      data.noOfBeneficialOwners ?? null,
      jp(data.beneficialOwnersJson),
      data.noOfIndividuals ?? null,
      jp(data.individualsJson),
      jp(data.additionalServicesJson),
      jp(data.amlCftJson),
      jp(data.paAmlStatusJson),
      data.specialInstructions ?? null,
      data.paymentMethod ?? null,
      jp(data.rawPayloadJson),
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
    `UPDATE ${TABLE}
     SET
       lead_id = COALESCE($2, lead_id),
       order_form_request_id = COALESCE($3, order_form_request_id),
       business_trading_name_type = $4,
       limited_company_business_name = $5,
       sole_trader = $6,
       partnership = $7,
       client_name = $8,
       client_company_name = $9,
       client_email = $10,
       client_phone = $11,
       business_name_required = $12,
       nature_of_business = $13,
       principal_place_of_business = $14,
       existing_limited_company_name_no = $15,
       no_of_beneficial_owners = $16,
       beneficial_owners_json = $17::jsonb,
       no_of_individuals = $18,
       individuals_json = $19::jsonb,
       additional_services_json = $20::jsonb,
       aml_cft_json = $21::jsonb,
       pa_aml_status_json = $22::jsonb,
       special_instructions = $23,
       payment_method = $24,
       raw_payload_json = $25::jsonb,
       updated_at = NOW()
     WHERE order_id = $1
     RETURNING *`,
    [
      orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.businessTradingNameType ?? null,
      data.limitedCompanyBusinessName ?? null,
      data.soleTrader ?? null,
      data.partnership ?? null,
      data.clientName ?? null,
      data.clientCompanyName ?? null,
      data.clientEmail ?? null,
      data.clientPhone ?? null,
      data.businessNameRequired ?? null,
      data.natureOfBusiness ?? null,
      data.principalPlaceOfBusiness ?? null,
      data.existingLimitedCompanyNameNo ?? null,
      data.noOfBeneficialOwners ?? null,
      jp(data.beneficialOwnersJson),
      data.noOfIndividuals ?? null,
      jp(data.individualsJson),
      jp(data.additionalServicesJson),
      jp(data.amlCftJson),
      jp(data.paAmlStatusJson),
      data.specialInstructions ?? null,
      data.paymentMethod ?? null,
      jp(data.rawPayloadJson),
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
