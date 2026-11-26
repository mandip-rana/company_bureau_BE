/**
 * Business name registration — extract from order-form meta_json.
 */

function str(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s || null;
}

function oneLineAddress(addr) {
  if (!addr || typeof addr !== 'object') return null;
  const parts = [
    addr.street_address,
    addr.address_line_2,
    addr.city,
    addr.state_province,
    addr.zip_postal_code,
    addr.country,
  ]
    .map((x) => (x == null ? '' : String(x).trim()))
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function toArrayOrNull(v) {
  return Array.isArray(v) ? v : null;
}

function toIntOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function extractBusinessPersistPayload(metaJson) {
  const m = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const client = m.client_details && typeof m.client_details === 'object' ? m.client_details : {};
  const business = m.business_details && typeof m.business_details === 'object' ? m.business_details : {};
  return {
    businessTradingNameType: str(m.business_trading_name_type),
    limitedCompanyBusinessName: str(m.limited_company_business_name),
    soleTrader: str(m.sole_trader),
    partnership: str(m.partnership),
    clientName: str(client.name),
    clientCompanyName: str(client.company_name),
    clientEmail: str(client.email),
    clientPhone: str(client.phone),
    businessNameRequired: str(business.name_required),
    natureOfBusiness: str(business.nature_of_business),
    principalPlaceOfBusiness: oneLineAddress(business.principal_place_of_business),
    existingLimitedCompanyNameNo: str(business.existing_limited_company_name_no),
    noOfBeneficialOwners: toIntOrNull(m.no_of_beneficial_owners),
    beneficialOwnersJson: toArrayOrNull(m.beneficial_owners),
    noOfIndividuals: toIntOrNull(m.no_of_individuals),
    individualsJson: toArrayOrNull(m.individuals),
    additionalServicesJson:
      m.additional_services && typeof m.additional_services === 'object'
        ? m.additional_services
        : null,
    amlCftJson: m.aml_cft && typeof m.aml_cft === 'object' ? m.aml_cft : null,
    paAmlStatusJson:
      m.pa_aml_status && typeof m.pa_aml_status === 'object' ? m.pa_aml_status : null,
    specialInstructions: str(m.special_instructions),
    paymentMethod: str(m.payment?.payment_method),
    rawPayloadJson: m,
  };
}

module.exports = {
  extractBusinessPersistPayload,
};
