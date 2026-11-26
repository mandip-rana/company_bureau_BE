/**
 * Express formation — extract from order-form meta_json (portal shape may change).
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

function summarizeShareCapital(sc) {
  if (!sc || typeof sc !== 'object') return null;
  const parts = [];
  if (sc.has_authorised_share_capital != null) {
    parts.push(`authorised: ${sc.has_authorised_share_capital}`);
  }
  if (sc.authorised_amount_eur != null && String(sc.authorised_amount_eur).trim() !== '') {
    parts.push(`authorised €: ${sc.authorised_amount_eur}`);
  }
  if (sc.value_per_share_eur != null && String(sc.value_per_share_eur).trim() !== '') {
    parts.push(`€/share: ${sc.value_per_share_eur}`);
  }
  return parts.length ? parts.join('; ') : null;
}

function summarizeDelivery(del) {
  if (!del || typeof del !== 'object') return null;
  const parts = [
    str(del.option),
    str(del.wants_physical_documents),
    str(del.country),
  ].filter(Boolean);
  return parts.length ? parts.join(' — ') : null;
}

/**
 * Persistable fields for `formation_express_data` + raw JSON.
 * @param {object} metaJson
 */
function extractExpressPersistPayload(metaJson) {
  const m = metaJson && typeof metaJson === 'object' ? metaJson : {};
  const nc = m.new_company && typeof m.new_company === 'object' ? m.new_company : {};
  const ro = m.registered_office && typeof m.registered_office === 'object' ? m.registered_office : {};
  const trading = m.trading_address && typeof m.trading_address === 'object' ? m.trading_address : {};
  const central = m.central_admin_address && typeof m.central_admin_address === 'object' ? m.central_admin_address : {};

  const companyTypeLabel =
    str(m.company_type) || str(nc.company_type) || str(getPathValue(m, ['companyType']));

  const firstChoiceCompanyName =
    str(nc.first_choice_name) ||
    str(getPathValue(m, ['first_choice_name', 'new_company.first_choice_name']));
  const secondChoiceCompanyName =
    str(nc.second_choice_name) ||
    str(getPathValue(m, ['second_choice_name', 'new_company.second_choice_name']));

  let regOfficeChoice = null;
  if (m.reg_office_choice !== undefined && m.reg_office_choice !== null) {
    const n = Number(m.reg_office_choice);
    regOfficeChoice = Number.isNaN(n) ? null : n;
  }

  return {
    formationService: str(m.formation_service),
    companyTypeLabel,
    isClg: typeof m.is_clg === 'boolean' ? m.is_clg : null,
    hasShares: typeof m.has_shares === 'boolean' ? m.has_shares : null,
    regOfficeChoice,
    registeredOfficeProvider: str(ro.provider),
    registeredOfficeAddress: formatAddressOneLine(ro.address),
    tradingSameAsRegisteredOffice: str(trading.same_as_registered_office),
    centralAdminSameAsRegisteredOffice: str(central.same_as_registered_office),
    shareCapitalSummary: summarizeShareCapital(m.share_capital),
    deliverySummary: summarizeDelivery(m.delivery),
    specialInstructions: str(m.special_instructions),
    heardAboutUs: str(m.heard_about_us) || str(m.client_source) || str(m.referral_source),
    firstChoiceCompanyName,
    secondChoiceCompanyName,
    rawPayloadJson: m,
  };
}

module.exports = {
  extractExpressPersistPayload,
  getPathValue,
};
