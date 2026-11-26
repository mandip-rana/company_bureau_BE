/**
 * UK formation — extract from order-form meta_json (portal shape may change).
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

function sharesSummary(sc) {
  if (!sc || typeof sc !== 'object') return null;
  if (sc.number_of_issued_shares != null && String(sc.number_of_issued_shares).trim() !== '') {
    return String(sc.number_of_issued_shares).trim();
  }
  return null;
}

/**
 * Persistable fields for `formation_uk_data` + raw JSON.
 * @param {object} metaJson
 */
function extractUkPersistPayload(metaJson) {
  const m = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const co = m.company_details && typeof m.company_details === 'object' ? m.company_details : {};
  const roRaw = co.registered_office_address ?? m.registered_office_address;
  const registeredOfficeAddress =
    typeof roRaw === 'string' ? str(roRaw) : formatAddressOneLine(roRaw);

  return {
    jurisdiction: str(m.jurisdiction) || str(co.jurisdiction),
    firstChoiceCompanyName:
      str(m.first_choice_name) ||
      str(m.first_choice_company_name) ||
      str(co.first_choice_name) ||
      str(co.first_choice_company_name) ||
      str(
        getPathValue(m, [
          'first_choice_name',
          'first_choice_company_name',
          'new_company.first_choice_name',
          'company_details.first_choice_company_name',
        ])
      ),
    secondChoiceCompanyName:
      str(m.second_choice_name) ||
      str(m.second_choice_company_name) ||
      str(co.second_choice_name) ||
      str(co.second_choice_company_name) ||
      str(
        getPathValue(m, [
          'second_choice_name',
          'second_choice_company_name',
          'new_company.second_choice_name',
          'company_details.second_choice_company_name',
        ])
      ),
    businessObjectives: str(co.business_objectives) || str(co.business_objectives_description),
    placeOfActivities: str(co.place_of_activities),
    placeOfAdministration: str(co.place_of_administration),
    registeredOfficeAddress,
    issuedSharesSummary: sharesSummary(m.share_capital) || sharesSummary(co.share_capital),
    rawPayloadJson: m,
  };
}

module.exports = {
  extractUkPersistPayload,
  getPathValue,
};
