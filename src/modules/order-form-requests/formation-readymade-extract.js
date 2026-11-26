/**
 * Readymade DAC / shelf company — extract from order-form meta_json.
 * Field paths mirror the paper form ("READYMADE COMPANY ORDER FORM (DAC)") until the portal schema is fixed.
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

/**
 * Single-line address for TEXT columns when the portal sends a structured object.
 */
function formatAddressOneLine(addr) {
  if (!addr || typeof addr !== 'object') return null;
  const parts = [
    addr.street,
    addr.line2,
    addr.city,
    addr.state,
    addr.eircode || addr.zip,
    addr.country,
  ]
    .map((x) => (x == null ? '' : String(x).trim()))
    .filter(Boolean);
  const joined = parts.join(', ').trim();
  return joined || null;
}

/**
 * Normalised row for `formation_readymade_data` + full raw JSON.
 * @param {object} metaJson
 */
function extractReadymadePersistPayload(metaJson) {
  const m = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const rc = m.readymade_company && typeof m.readymade_company === 'object' ? m.readymade_company : {};
  const cod = m.company_details && typeof m.company_details === 'object' ? m.company_details : {};

  const existingCompanyName =
    str(getPathValue(m, ['existing_company_name', 'readymade.existing_company_name'])) ||
    str(cod.existing_company_name) ||
    str(rc.existing_company_name);

  const proposedNewName =
    str(getPathValue(m, ['proposed_new_name', 'proposed_name', 'readymade.proposed_new_name'])) ||
    str(cod.proposed_new_name) ||
    str(rc.proposed_new_name);

  const dateOfChanges =
    str(getPathValue(m, ['date_of_changes', 'changes_effective_date', 'readymade.date_of_changes'])) ||
    str(cod.date_of_changes) ||
    str(rc.date_of_changes);

  const companyObjectives =
    str(
      getPathValue(m, [
        'company_objectives',
        'brief_description_company_objectives',
        'company_activities_description',
        'readymade.company_objectives',
      ])
    ) ||
    str(cod.company_activities_description) ||
    str(rc.company_objectives);

  const newRoRaw =
    getPathValue(m, ['new_registered_office_address']) ?? cod.new_registered_office_address ?? rc.new_registered_office_address;
  const newRegisteredOfficeAddress =
    typeof newRoRaw === 'string'
      ? str(newRoRaw)
      : formatAddressOneLine(newRoRaw) ||
        str(
          getPathValue(m, [
            'new_registered_office_address',
            'registered_office_address_new',
            'readymade.new_registered_office_address',
          ])
        ) ||
        str(rc.new_registered_office_address);

  const companyActivities =
    str(getPathValue(m, ['company_activities', 'readymade.company_activities'])) ||
    str(cod.company_activities) ||
    str(rc.company_activities);

  const naceCodeUpdateRequested =
    str(
      getPathValue(m, [
        'nace_code_update',
        'nace_update_yes_no',
        'update_nace_code',
        'readymade.nace_code_update',
      ])
    ) ||
    str(cod.update_nace_code) ||
    str(rc.nace_code_update);

  const increaseIssuedSharesRequested =
    str(
      getPathValue(m, [
        'increase_issued_shares',
        'increase_shares_yes_no',
        'readymade.increase_issued_shares',
      ])
    ) ||
    str(cod.increase_issued_shares) ||
    str(rc.increase_issued_shares);

  const issuedSharesTarget =
    str(
      getPathValue(m, [
        'issued_shares_target',
        'number_of_shares_increase',
        'shares_increase_to',
        'increase_shares_to',
        'readymade.issued_shares_target',
      ])
    ) ||
    str(cod.increase_shares_to) ||
    str(cod.shares_increase_to) ||
    str(rc.issued_shares_target);

  return {
    existingCompanyName,
    proposedNewName,
    dateOfChanges,
    companyObjectives,
    newRegisteredOfficeAddress,
    companyActivities,
    naceCodeUpdateRequested,
    increaseIssuedSharesRequested,
    issuedSharesTarget,
    rawPayloadJson: m,
  };
}

module.exports = {
  extractReadymadePersistPayload,
  getPathValue,
};
