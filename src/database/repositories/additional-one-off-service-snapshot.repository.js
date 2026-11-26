const { normalizeId, isValidId } = require('../../shared/utils/id.util.js');
const {
  parseFinancialStatementsPathway,
  sanitizeOrderFormCompanyName,
  pickAosCompanyIncorporationDate,
  pickAosCompanyRegistrationNumber,
  pickVoluntaryStrikeOffSnapshotColumns,
  pickTaxRegistrationSnapshotColumns,
  pickIpnApplicationSnapshotColumns,
  pickSection137BondSnapshotColumns,
} = require('../../modules/order-form-requests/additional-one-off-aos.util');

const TABLE = 'public.additional_one_off_service_snapshots';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderServiceId: row.order_service_id,
    clientId: row.client_id,
    orderId: row.order_id,
    serviceKey: row.service_key,
    serviceTypeInput: row.service_type_input ?? null,
    metaJson: row.meta_json ?? {},
    companyName: row.company_name ?? null,
    contactEmail: row.contact_email ?? null,
    companySize: row.company_size ?? null,
    changesSinceIncorporation: row.changes_since_incorporation,
    changesDetails: row.changes_details ?? null,
    numDirectors: row.num_directors ?? null,
    directorsJson: row.directors_json ?? [],
    financialStatementsOption: row.financial_statements_option ?? null,
    financialStatementsPathway: row.financial_statements_pathway ?? null,
    companyIncorporationDate: row.company_incorporation_date ?? null,
    companyRegistrationNumber: row.company_registration_number ?? null,
    tradingStatus: row.trading_status ?? null,
    registeredBusinessNames: row.registered_business_names ?? null,
    hasRegisteredBusinessNames: row.has_registered_business_names,
    businessNamesOption: row.business_names_option ?? null,
    annualReturnStatus: row.annual_return_status ?? null,
    annualReturnStatusPrice:
      row.annual_return_status_price != null ? Number(row.annual_return_status_price) : null,
    annualReturnFilingAddonType: row.annual_return_filing_addon_type ?? null,
    annualReturnFilingAddonSelected: row.annual_return_filing_addon_selected,
    isPaClient: row.is_pa_client,
    isAbClient: row.is_ab_client,
    eligibilityAssetsAbove150: row.eligibility_assets_above_150,
    consentConfirmed: row.consent_confirmed,
    furtherInformation: row.further_information ?? null,
    taxNumber: row.tax_number ?? null,
    cessationOfTradingDate: row.cessation_of_trading_date ?? null,
    numBeneficialOwners: row.num_beneficial_owners ?? null,
    beneficialOwnersJson: row.beneficial_owners_json ?? [],
    directorResidencyName: row.director_residency_name ?? null,
    isIrishResident: row.is_irish_resident,
    hasIrishBasedDirectorOrEmployee: row.has_irish_based_director_or_employee,
    vatRegistrationSelected: row.vat_registration_selected,
    vatRegistrationOption: row.vat_registration_option ?? null,
    vatRegistrationPrice:
      row.vat_registration_price != null ? Number(row.vat_registration_price) : null,
    specialInstructions: row.special_instructions ?? null,
    bondDirectorName: row.bond_director_name ?? null,
    ipnCount: row.ipn_count ?? null,
    individualsJson: row.individuals_json ?? [],
    subtotalIncVat: row.subtotal_inc_vat != null ? Number(row.subtotal_inc_vat) : null,
    vifCroSubmissionDate:
      row.vif_cro_submission_date != null
        ? row.vif_cro_submission_date instanceof Date
          ? row.vif_cro_submission_date.toISOString().slice(0, 10)
          : String(row.vif_cro_submission_date).slice(0, 10)
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function updateIpnApplicationVifCroSubmissionDate(client, orderServiceId, isoDate) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid) || !isoDate) return null;
  const res = await client.query(
    `UPDATE ${TABLE}
        SET vif_cro_submission_date = $2::date,
            meta_json = jsonb_set(
              COALESCE(meta_json, '{}'::jsonb),
              '{vif_cro_submission_date}',
              to_jsonb($2::text),
              true
            ),
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    [sid, isoDate]
  );
  return toRow(res.rows[0]);
}

async function updateIpnApplicationIndividuals(client, orderServiceId, individualsJson) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const individuals = Array.isArray(individualsJson) ? individualsJson : [];
  const res = await client.query(
    `UPDATE ${TABLE}
        SET individuals_json = $2::jsonb,
            meta_json = jsonb_set(
              COALESCE(meta_json, '{}'::jsonb),
              '{individuals}',
              $2::jsonb,
              true
            ),
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    [sid, JSON.stringify(individuals)]
  );
  return toRow(res.rows[0]);
}

function pickSnapshotFields(metaJson, row) {
  const safeMeta = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const company = safeMeta.company_details && typeof safeMeta.company_details === 'object'
    ? safeMeta.company_details
    : {};
  const directors = Array.isArray(safeMeta.directors) ? safeMeta.directors : [];
  const beneficialOwners = Array.isArray(safeMeta.beneficial_owners) ? safeMeta.beneficial_owners : [];
  const fsOption =
    String(
      company.financial_statements_option || safeMeta.financial_statements_option || ''
    ).trim() || null;
  const serviceKey = String(row?.serviceKey || safeMeta.service_type || '').trim().toLowerCase();
  const vsoCols =
    serviceKey === 'voluntary_strike_off_aos' ? pickVoluntaryStrikeOffSnapshotColumns(safeMeta) : {};
  const taxCols =
    serviceKey === 'tax_registration_aos' ? pickTaxRegistrationSnapshotColumns(safeMeta) : {};
  const ipnCols =
    serviceKey === 'ipn_application_aos' ? pickIpnApplicationSnapshotColumns(safeMeta) : {};
  const s137Cols =
    serviceKey === 'section_137_bond_aos' ? pickSection137BondSnapshotColumns(safeMeta) : {};
  return {
    companyName:
      sanitizeOrderFormCompanyName(company.company_name || safeMeta.company_name) || null,
    contactEmail:
      ipnCols.contactEmail ||
      String(company.email || safeMeta.email || '').trim() ||
      null,
    companySize: String(company.company_size || safeMeta.company_size || '').trim() || null,
    changesSinceIncorporation:
      (company.changes_since_incorporation ?? safeMeta.changes_since_incorporation) == null
        ? null
        : String(
            company.changes_since_incorporation ?? safeMeta.changes_since_incorporation
          )
            .trim()
            .toLowerCase() === 'yes',
    changesDetails:
      String(company.changes_details || safeMeta.changes_details || '').trim() || null,
    numDirectors: Number.isFinite(Number(safeMeta.num_directors))
      ? Number(safeMeta.num_directors)
      : directors.length || null,
    directorsJson: directors,
    financialStatementsOption: fsOption,
    financialStatementsPathway:
      row?.financialStatementsPathway || parseFinancialStatementsPathway(fsOption),
    companyIncorporationDate: pickAosCompanyIncorporationDate(safeMeta),
    companyRegistrationNumber: pickAosCompanyRegistrationNumber(safeMeta),
    tradingStatus: vsoCols.tradingStatus ?? null,
    registeredBusinessNames: vsoCols.registeredBusinessNames ?? null,
    hasRegisteredBusinessNames: vsoCols.hasRegisteredBusinessNames ?? null,
    businessNamesOption: vsoCols.businessNamesOption ?? null,
    annualReturnStatus: vsoCols.annualReturnStatus ?? null,
    annualReturnStatusPrice: vsoCols.annualReturnStatusPrice ?? null,
    annualReturnFilingAddonType: vsoCols.annualReturnFilingAddonType ?? null,
    annualReturnFilingAddonSelected: vsoCols.annualReturnFilingAddonSelected ?? null,
    isPaClient: vsoCols.isPaClient ?? null,
    isAbClient: vsoCols.isAbClient ?? null,
    eligibilityAssetsAbove150: vsoCols.eligibilityAssetsAbove150 ?? null,
    consentConfirmed: vsoCols.consentConfirmed ?? null,
    furtherInformation: vsoCols.furtherInformation ?? null,
    taxNumber: vsoCols.taxNumber ?? null,
    cessationOfTradingDate: vsoCols.cessationOfTradingDate ?? null,
    numBeneficialOwners:
      vsoCols.numBeneficialOwners ??
      (Number.isFinite(Number(safeMeta.num_beneficial_owners))
        ? Number(safeMeta.num_beneficial_owners)
        : beneficialOwners.length || null),
    beneficialOwnersJson:
      serviceKey === 'voluntary_strike_off_aos' ? vsoCols.beneficialOwnersJson ?? [] : beneficialOwners,
    directorResidencyName: taxCols.directorResidencyName ?? null,
    isIrishResident: taxCols.isIrishResident ?? null,
    hasIrishBasedDirectorOrEmployee: taxCols.hasIrishBasedDirectorOrEmployee ?? null,
    vatRegistrationSelected: taxCols.vatRegistrationSelected ?? null,
    vatRegistrationOption: taxCols.vatRegistrationOption ?? null,
    vatRegistrationPrice: taxCols.vatRegistrationPrice ?? null,
    specialInstructions:
      taxCols.specialInstructions ?? ipnCols.specialInstructions ?? s137Cols.specialInstructions ?? null,
    bondDirectorName: s137Cols.bondDirectorName ?? null,
    ipnCount: ipnCols.ipnCount ?? null,
    individualsJson: ipnCols.individualsJson ?? [],
    subtotalIncVat: ipnCols.subtotalIncVat ?? null,
  };
}

async function upsertFromOrderService(client, row) {
  const orderServiceId = normalizeId(row.orderServiceId);
  const clientId = normalizeId(row.clientId);
  const orderId = normalizeId(row.orderId);
  if (!isValidId(orderServiceId) || !isValidId(clientId) || !isValidId(orderId)) {
    return null;
  }
  const metaJson = row.metaJson && typeof row.metaJson === 'object' ? row.metaJson : {};
  const fields = pickSnapshotFields(metaJson, row);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_service_id, client_id, order_id, service_key, service_type_input, meta_json,
       company_name, contact_email, company_size, changes_since_incorporation, changes_details,
       num_directors, directors_json, financial_statements_option, financial_statements_pathway,
       company_incorporation_date, company_registration_number,
       trading_status, registered_business_names, has_registered_business_names, business_names_option,
       annual_return_status, annual_return_status_price, annual_return_filing_addon_type,
       annual_return_filing_addon_selected, is_pa_client, is_ab_client, eligibility_assets_above_150,
       consent_confirmed, further_information, tax_number, cessation_of_trading_date,
       num_beneficial_owners, beneficial_owners_json,
       director_residency_name, is_irish_resident, has_irish_based_director_or_employee,
       vat_registration_selected, vat_registration_option, vat_registration_price, special_instructions,
       bond_director_name, ipn_count, individuals_json, subtotal_inc_vat)
     VALUES
      ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::jsonb,
       $7, $8, $9, $10, $11,
       $12, $13::jsonb, $14, $15, $16::date, $17,
       $18, $19, $20, $21,
       $22, $23, $24,
       $25, $26, $27, $28,
       $29, $30, $31, $32::date,
       $33, $34::jsonb,
       $35, $36, $37,
       $38, $39, $40, $41,
       $42, $43, $44::jsonb, $45)
     ON CONFLICT (order_service_id) DO UPDATE SET
       client_id = EXCLUDED.client_id,
       order_id = EXCLUDED.order_id,
       service_key = EXCLUDED.service_key,
       service_type_input = EXCLUDED.service_type_input,
       meta_json = EXCLUDED.meta_json,
       company_name = COALESCE(EXCLUDED.company_name, ${TABLE}.company_name),
       contact_email = COALESCE(EXCLUDED.contact_email, ${TABLE}.contact_email),
       company_size = COALESCE(EXCLUDED.company_size, ${TABLE}.company_size),
       changes_since_incorporation = COALESCE(EXCLUDED.changes_since_incorporation, ${TABLE}.changes_since_incorporation),
       changes_details = COALESCE(EXCLUDED.changes_details, ${TABLE}.changes_details),
       num_directors = COALESCE(EXCLUDED.num_directors, ${TABLE}.num_directors),
       directors_json = EXCLUDED.directors_json,
       financial_statements_option = COALESCE(EXCLUDED.financial_statements_option, ${TABLE}.financial_statements_option),
       financial_statements_pathway = COALESCE(EXCLUDED.financial_statements_pathway, ${TABLE}.financial_statements_pathway),
       company_incorporation_date = COALESCE(EXCLUDED.company_incorporation_date, ${TABLE}.company_incorporation_date),
       company_registration_number = COALESCE(EXCLUDED.company_registration_number, ${TABLE}.company_registration_number),
       trading_status = COALESCE(EXCLUDED.trading_status, ${TABLE}.trading_status),
       registered_business_names = COALESCE(EXCLUDED.registered_business_names, ${TABLE}.registered_business_names),
       has_registered_business_names = COALESCE(EXCLUDED.has_registered_business_names, ${TABLE}.has_registered_business_names),
       business_names_option = COALESCE(EXCLUDED.business_names_option, ${TABLE}.business_names_option),
       annual_return_status = COALESCE(EXCLUDED.annual_return_status, ${TABLE}.annual_return_status),
       annual_return_status_price = COALESCE(EXCLUDED.annual_return_status_price, ${TABLE}.annual_return_status_price),
       annual_return_filing_addon_type = COALESCE(EXCLUDED.annual_return_filing_addon_type, ${TABLE}.annual_return_filing_addon_type),
       annual_return_filing_addon_selected = COALESCE(EXCLUDED.annual_return_filing_addon_selected, ${TABLE}.annual_return_filing_addon_selected),
       is_pa_client = COALESCE(EXCLUDED.is_pa_client, ${TABLE}.is_pa_client),
       is_ab_client = COALESCE(EXCLUDED.is_ab_client, ${TABLE}.is_ab_client),
       eligibility_assets_above_150 = COALESCE(EXCLUDED.eligibility_assets_above_150, ${TABLE}.eligibility_assets_above_150),
       consent_confirmed = COALESCE(EXCLUDED.consent_confirmed, ${TABLE}.consent_confirmed),
       further_information = COALESCE(EXCLUDED.further_information, ${TABLE}.further_information),
       tax_number = COALESCE(EXCLUDED.tax_number, ${TABLE}.tax_number),
       cessation_of_trading_date = COALESCE(EXCLUDED.cessation_of_trading_date, ${TABLE}.cessation_of_trading_date),
       num_beneficial_owners = COALESCE(EXCLUDED.num_beneficial_owners, ${TABLE}.num_beneficial_owners),
       beneficial_owners_json = EXCLUDED.beneficial_owners_json,
       director_residency_name = COALESCE(EXCLUDED.director_residency_name, ${TABLE}.director_residency_name),
       is_irish_resident = COALESCE(EXCLUDED.is_irish_resident, ${TABLE}.is_irish_resident),
       has_irish_based_director_or_employee = COALESCE(EXCLUDED.has_irish_based_director_or_employee, ${TABLE}.has_irish_based_director_or_employee),
       vat_registration_selected = COALESCE(EXCLUDED.vat_registration_selected, ${TABLE}.vat_registration_selected),
       vat_registration_option = COALESCE(EXCLUDED.vat_registration_option, ${TABLE}.vat_registration_option),
       vat_registration_price = COALESCE(EXCLUDED.vat_registration_price, ${TABLE}.vat_registration_price),
       special_instructions = COALESCE(EXCLUDED.special_instructions, ${TABLE}.special_instructions),
       bond_director_name = COALESCE(EXCLUDED.bond_director_name, ${TABLE}.bond_director_name),
       ipn_count = COALESCE(EXCLUDED.ipn_count, ${TABLE}.ipn_count),
       individuals_json = EXCLUDED.individuals_json,
       subtotal_inc_vat = COALESCE(EXCLUDED.subtotal_inc_vat, ${TABLE}.subtotal_inc_vat),
       updated_at = clock_timestamp()
     RETURNING *`,
    [
      orderServiceId,
      clientId,
      orderId,
      String(row.serviceKey || '').trim().toLowerCase() || 'unknown',
      String(row.serviceTypeInput || '').trim() || null,
      JSON.stringify(metaJson),
      fields.companyName,
      fields.contactEmail,
      fields.companySize,
      fields.changesSinceIncorporation,
      fields.changesDetails,
      fields.numDirectors,
      JSON.stringify(fields.directorsJson || []),
      fields.financialStatementsOption,
      fields.financialStatementsPathway,
      fields.companyIncorporationDate,
      fields.companyRegistrationNumber,
      fields.tradingStatus,
      fields.registeredBusinessNames,
      fields.hasRegisteredBusinessNames,
      fields.businessNamesOption,
      fields.annualReturnStatus,
      fields.annualReturnStatusPrice,
      fields.annualReturnFilingAddonType,
      fields.annualReturnFilingAddonSelected,
      fields.isPaClient,
      fields.isAbClient,
      fields.eligibilityAssetsAbove150,
      fields.consentConfirmed,
      fields.furtherInformation,
      fields.taxNumber,
      fields.cessationOfTradingDate,
      fields.numBeneficialOwners,
      JSON.stringify(fields.beneficialOwnersJson || []),
      fields.directorResidencyName,
      fields.isIrishResident,
      fields.hasIrishBasedDirectorOrEmployee,
      fields.vatRegistrationSelected,
      fields.vatRegistrationOption,
      fields.vatRegistrationPrice,
      fields.specialInstructions,
      fields.bondDirectorName,
      fields.ipnCount,
      JSON.stringify(fields.individualsJson || []),
      fields.subtotalIncVat,
    ]
  );
  return toRow(res.rows[0]);
}

async function findByOrderServiceId(client, orderServiceId) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  return toRow(res.rows[0]);
}

module.exports = {
  toRow,
  upsertFromOrderService,
  findByOrderServiceId,
  updateIpnApplicationVifCroSubmissionDate,
  updateIpnApplicationIndividuals,
};

