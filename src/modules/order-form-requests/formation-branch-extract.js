/**
 * Branch formation — extract structured fields from order-form meta_json.
 * Paths are best-effort until the Branch portal JSON schema is finalised (see Word reference).
 */

function getPathValue(obj, paths) {
  for (const path of paths) {
    const parts = path.split('.');
    let cur = obj;
    let ok = true;
    for (const p of parts) {
      if (cur == null || !Object.prototype.hasOwnProperty.call(cur, p)) {
        ok = false;
        break;
      }
      cur = cur[p];
    }
    if (ok && cur !== undefined) return cur;
  }
  return undefined;
}

function str(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s || null;
}

function isPlaceholderLegalName(v) {
  const s = str(v);
  if (!s) return true;
  const t = s.toLowerCase();
  return t === 'none' || t === 'n/a' || t === 'tbd';
}

/**
 * Persistable row fields + raw JSON for formation_branch_data.
 * @param {object} metaJson
 */
function extractBranchPersistPayload(metaJson) {
  const m = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const parentLegal =
    str(
      getPathValue(m, [
        'parent_company_legal_name',
        'mother_company_legal_name',
        'full_legal_title_mother_company',
        'company_details.full_legal_title_mother_company',
      ])
    ) ||
    str(getPathValue(m, ['company_details', 'full_legal_title'])) ||
    str(getPathValue(m, ['company_details', 'legal_title'])) ||
    str(getPathValue(m, ['mother_company', 'legal_name']));

  const businessIreland =
    str(
      getPathValue(m, [
        'business_name_ireland',
        'branch_trading_name_ireland',
        'company_details.business_name_ireland',
        'company_details.business_name_in_ireland',
      ])
    ) || str(getPathValue(m, ['company_name']));

  const cdi = getPathValue(m, ['company_details', 'country_date_incorporation']);
  const jurisdictionFromCdi =
    typeof cdi === 'string' ? str(cdi.split(',')[0]) : typeof cdi === 'object' && cdi != null
      ? str(cdi.country || cdi.jurisdiction)
      : null;
  const jurisdiction =
    str(
      getPathValue(m, [
        'parent_jurisdiction',
        'country_of_incorporation',
        'mother_company_jurisdiction',
        'company_details.country',
      ])
    ) || jurisdictionFromCdi;

  const regNo =
    str(
      getPathValue(m, [
        'parent_registration_number',
        'mother_company_registration_number',
        'registered_number_mother_company',
      ])
    ) || str(getPathValue(m, ['company_details', 'registered_number']));

  return {
    parentCompanyLegalName: parentLegal,
    businessNameIreland: businessIreland,
    parentJurisdiction: jurisdiction,
    parentRegistrationNumber: regNo,
    rawPayloadJson: m,
  };
}

/**
 * Shape compatible with buildOrderDataFromMeta / AML queue (company extract overlap).
 * @param {object} metaJson
 * @param {{ clientType?: string|null, isRelianceLetter?: boolean }|null} amlIdentity
 */
function extractBranchForOrderHeader(metaJson, amlIdentity) {
  const persist = extractBranchPersistPayload(metaJson);
  const displayCo =
    str(getPathValue(metaJson, ['customer_details', 'company_name'])) ||
    str(getPathValue(metaJson, ['company_details', 'business_name_in_ireland'])) ||
    str(getPathValue(metaJson, ['company_name']));
  const pl = persist.parentCompanyLegalName;
  const companyName = !isPlaceholderLegalName(pl) ? pl : displayCo || pl || null;
  return {
    companyType: 'Branch',
    companyName,
    ppsnProvided: null,
    hasEeaDirector: null,
    hasCorporateShareholder: null,
    bondRequired: null,
    formationSubtype: null,
    hasRelianceLetter: amlIdentity?.isRelianceLetter === true,
    clientType: amlIdentity?.clientType ?? null,
    directors: [],
    shareholders: [],
    amlFlags: {},
    derivedFlags: {},
  };
}

module.exports = {
  extractBranchPersistPayload,
  extractBranchForOrderHeader,
  getPathValue,
};
