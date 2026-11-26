/**
 * Company Formation portal (client_details + new_company) — conditional field expansion
 * and registered-office / additional-service helpers for CRM + order lines.
 */

const VAT_RATE = 0.23;

function pickStr(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function yesLikeOrderForm(v) {
  if (v == null || v === '') return false;
  const s = String(v).trim().toLowerCase();
  return ['yes', 'y', 'true', '1'].includes(s);
}

function copyAddressObject(addr) {
  if (!addr || typeof addr !== 'object') return {};
  return {
    street: pickStr(addr.street),
    line2: pickStr(addr.line2),
    city: pickStr(addr.city),
    state: pickStr(addr.state),
    zip: pickStr(addr.zip) || pickStr(addr.eircode),
    country: pickStr(addr.country),
  };
}

function addressHasContent(addr) {
  if (!addr || typeof addr !== 'object') return false;
  return Object.values(addr).some((v) => pickStr(v) !== '');
}

/**
 * Portal `reg_office_choice` (company formation):
 *   0 — client already has a registered office (`registered_office.address`); no CB product line.
 *   1 — purchase Company Bureau annual registered office.
 *   2 — registered office with named secretary.
 */
const REG_OFFICE_CHOICE_OPTIONS = Object.freeze([
  {
    serviceKey: 'annual_registered_office_only',
    serviceType: 'ongoing',
    labelExVat: 'Company Bureau Registered Office (Dublin City Centre) €375+VAT',
    exVat: 375,
    paExVat: 325,
  },
  {
    serviceKey: 'ro_with_named_secretary',
    serviceType: 'ongoing',
    labelExVat: 'REGISTERED OFFICE WITH NAMED SECRETARY',
    exVat: null,
    paExVat: null,
  },
]);

function vatInclusiveAmount(exVat) {
  if (exVat == null || !Number.isFinite(Number(exVat))) return null;
  return Number((Number(exVat) * (1 + VAT_RATE)).toFixed(2));
}

function pipedLabelWithVat(labelBase, exVat) {
  const inc = vatInclusiveAmount(exVat);
  if (inc == null) return labelBase;
  return `${labelBase}|${inc}`;
}

/**
 * Parse "€195+VAT|23.99" or "€295.00|29.5" from portal option strings.
 */
function parsePipedSelectionLine(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  const pipe = s.indexOf('|');
  if (pipe >= 0) {
    const label = s.slice(0, pipe).trim();
    const n = Number(String(s.slice(pipe + 1)).replace(',', '.'));
    const amountIncVat = Number.isFinite(n) && n > 0 ? n : null;
    return { label, amountIncVat, piped: s };
  }
  const exMatch = s.match(/€\s*([\d.,]+)\s*\+\s*vat/i);
  if (exMatch) {
    const exVat = Number(String(exMatch[1]).replace(',', '.'));
    const inc = vatInclusiveAmount(exVat);
    return {
      label: s,
      amountIncVat: inc,
      piped: inc != null ? `${s}|${inc}` : s,
    };
  }
  return { label: s, amountIncVat: null, piped: s };
}

function resolveRegOfficeChoiceService(choiceIndex, { isPaClient = false } = {}) {
  const idx = Number(choiceIndex);
  if (Number.isNaN(idx) || idx <= 0) return null;
  const opt = REG_OFFICE_CHOICE_OPTIONS[idx - 1];
  if (!opt) return null;
  const exVat =
    isPaClient && opt.paExVat != null ? opt.paExVat : opt.exVat != null ? opt.exVat : null;
  const pipedLabel = pipedLabelWithVat(opt.labelExVat, exVat);
  return {
    serviceKey: opt.serviceKey,
    serviceType: opt.serviceType,
    pipedLabel,
    regOfficeChoice: idx,
  };
}

function registeredOfficeAddressFromMeta(meta) {
  const ro = meta?.registered_office;
  if (!ro || typeof ro !== 'object') return null;
  const choice = Number(meta?.reg_office_choice);
  const ownOffice = !Number.isNaN(choice) && choice === 0;

  const streetAddr =
    ro.address && typeof ro.address === 'object' ? copyAddressObject(ro.address) : null;
  if (ownOffice) {
    return streetAddr && addressHasContent(streetAddr) ? streetAddr : null;
  }
  if (streetAddr && addressHasContent(streetAddr)) return streetAddr;
  const mf = ro.mail_forwarding_to;
  if (mf && typeof mf === 'object') {
    const fwd = copyAddressObject(mf);
    if (addressHasContent(fwd)) return fwd;
  }
  return null;
}

/**
 * When trading / central admin are "same as registered office", copy registered_office.address.
 */
function applySameAsRegisteredOfficeAddresses(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const regAddr = registeredOfficeAddressFromMeta(meta);
  if (!regAddr) return meta;

  const trading = meta.trading_address && typeof meta.trading_address === 'object' ? { ...meta.trading_address } : {};
  const central =
    meta.central_admin_address && typeof meta.central_admin_address === 'object'
      ? { ...meta.central_admin_address }
      : {};

  if (yesLikeOrderForm(trading.same_as_registered_office)) {
    trading.address = { ...regAddr };
  }
  if (yesLikeOrderForm(central.same_as_registered_office)) {
    central.address = { ...regAddr };
  }

  return {
    ...meta,
    trading_address: trading,
    central_admin_address: central,
  };
}

/**
 * Expand shareholders that reference a director via same_as_director.
 * @param {function} mapShareholderRow
 * @param {function} mapDirectorRow
 */
function expandShareholdersFromDirectors(directors, shareholders, mapDirectorRow, mapShareholderRow) {
  const dirs = Array.isArray(directors) ? directors : [];
  const shs = Array.isArray(shareholders) ? shareholders : [];
  return shs.map((sh) => {
    if (!yesLikeOrderForm(sh?.same_as_director)) {
      return mapShareholderRow(sh);
    }
    const idx = sh.index != null && String(sh.index).trim() !== '' ? Number(sh.index) : null;
    const dir =
      (idx != null && !Number.isNaN(idx) ? dirs.find((d) => Number(d?.index) === idx) : null) ||
      dirs[idx != null && !Number.isNaN(idx) ? idx - 1 : 0] ||
      dirs[0];
    if (!dir) return mapShareholderRow(sh);
    const name = [pickStr(dir.forename), pickStr(dir.surname)].filter(Boolean).join(' ').trim();
    return mapShareholderRow({
      ...dir,
      ...sh,
      type: pickStr(sh.type) || 'Individual',
      full_name: pickStr(sh.full_name) || name || pickStr(dir.name),
      same_as_director: sh.same_as_director,
      shares_held: sh.shares_held,
      class_of_shares: sh.class_of_shares,
      is_beneficial_owner: sh.is_beneficial_owner,
      beneficial_owner_details: sh.beneficial_owner_details,
      address:
        sh.address && typeof sh.address === 'object' && addressHasContent(sh.address)
          ? sh.address
          : dir.residential_address || dir.address,
    });
  });
}

/**
 * Beneficial owners: same_as_shareholder, same_as_shareholder_1, etc.
 */
function expandCompanyBeneficialOwners(meta, mapBeneficialOwnerRow, mapShareholderRow) {
  const shareholders = Array.isArray(meta.shareholders) ? meta.shareholders : [];
  const rows = Array.isArray(meta.beneficial_owners) ? meta.beneficial_owners : [];
  return rows.map((bo) => {
    if (!bo || typeof bo !== 'object') return mapBeneficialOwnerRow(bo);

    let useShareholder = null;
    for (const key of Object.keys(bo)) {
      if (!/^same_as_shareholder/i.test(key)) continue;
      if (!yesLikeOrderForm(bo[key])) continue;
      const m = key.match(/same_as_shareholder[_\s]*(\d+)/i);
      const idx = m ? Number(m[1]) : bo.index != null ? Number(bo.index) : 1;
      useShareholder =
        shareholders.find((s) => Number(s?.index) === idx) ||
        shareholders[idx - 1] ||
        shareholders[0];
      break;
    }
    if (!useShareholder && yesLikeOrderForm(bo.same_as_shareholder)) {
      const idx = bo.index != null ? Number(bo.index) : 1;
      useShareholder =
        shareholders.find((s) => Number(s?.index) === idx) || shareholders[0] || null;
    }
    if (!useShareholder) return mapBeneficialOwnerRow(bo);
    const merged = mapShareholderRow(useShareholder);
    const isCorp = merged.is_corporate === true || merged.isCorporate === true;
    const corpName = pickStr(useShareholder.corporate_signing_person);
    const mergedName =
      pickStr(bo.full_name) ||
      (isCorp && corpName ? corpName : null) ||
      pickStr(merged.full_name) ||
      pickStr(merged.name) ||
      null;
    return mapBeneficialOwnerRow({
      ...merged,
      ...bo,
      full_name: mergedName,
      name: mergedName,
      index: bo.index,
      extent_of_control: pickStr(bo.extent_of_control) || pickStr(bo.nature_of_control) || bo.extent_of_control,
      extent_of_control_pct: pickStr(bo.extent_of_control_pct) || bo.extent_of_control_pct,
    });
  });
}

/**
 * Full V3 company-formation expansion before director/shareholder row mapping.
 */
function expandCompanyFormationV3Meta(meta, helpers) {
  if (!meta || typeof meta !== 'object') return meta;
  const { mapDirectorRow, mapShareholderRow, mapBeneficialOwnerRow } = helpers;

  let next = applySameAsRegisteredOfficeAddresses({ ...meta });

  const directorsRaw = Array.isArray(next.directors) ? next.directors : [];
  const directors = directorsRaw.map((d) => mapDirectorRow(d));
  const shareholders = expandShareholdersFromDirectors(
    directors,
    Array.isArray(next.shareholders) ? next.shareholders : [],
    mapDirectorRow,
    mapShareholderRow
  );
  const beneficialOwners = expandCompanyBeneficialOwners(
    { ...next, shareholders },
    mapBeneficialOwnerRow,
    mapShareholderRow
  );

  return {
    ...next,
    directors,
    shareholders,
    beneficial_owners: beneficialOwners,
  };
}

function formationServiceIsExpressTier(metaJson) {
  const fs = pickStr(metaJson?.formation_service).toLowerCase();
  return fs.includes('express');
}

function isAlanWileyAmlExemption(metaJson) {
  const emails = String(process.env.ORDER_FORM_EXPRESS_AML_EXEMPT_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!emails.length) return false;
  const formEmail = pickStr(
    metaJson?.client_details?.email || metaJson?.email || metaJson?.your_details?.email
  ).toLowerCase();
  if (!formEmail) return false;
  return emails.some((needle) => formEmail.includes(needle));
}

/**
 * Express formation type or express tier on standard company form — PA + reliance or exempt email only.
 */
function assertExpressFormationOrderAllowed(metaJson, amlIdentity) {
  const formationType = pickStr(metaJson?.formation_type).toLowerCase();
  const isExpressType = formationType === 'express';
  const expressTierOnCompany = formationType === 'company' && formationServiceIsExpressTier(metaJson);
  if (!isExpressType && !expressTierOnCompany) return;

  const paReliance =
    amlIdentity?.clientType === 'PA Client' && amlIdentity?.isRelianceLetter === true;
  if (paReliance || isAlanWileyAmlExemption(metaJson)) return;

  const err = new Error(
    'Express company formation is only available for PA clients with a Reliance Letter (or approved AML exemption).'
  );
  err.statusCode = 400;
  err.code = 'express_formation_not_allowed';
  throw err;
}

function collectAdditionalServicePipedLines(addl) {
  const lines = [];
  if (!addl || typeof addl !== 'object') return lines;
  for (const value of Object.values(addl)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const parsed = parsePipedSelectionLine(item);
      if (parsed) lines.push(parsed);
    }
  }
  return lines;
}

const DIRECTOR_IPN_ORDER_FIELD_KEYS = [
  'order_ipn',
  'ipn_order',
  'director_ipn',
  'ipn_application',
  'order_director_ipn',
  'order_ipn_for_director',
  'purchase_ipn',
  'ipn_purchase',
  'order_identified_person_number',
  'identified_person_number_order',
];

/**
 * "Yes – Director 1 IPN (€75+VAT)" vs "No – I will provide director's IPN".
 */
function isDirectorIpnOrderSelectionYes(raw) {
  if (raw == null || raw === '') return false;
  const s = String(raw).trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.startsWith('no') && (lower.includes('provide') || lower.includes('will provide'))) {
    return false;
  }
  if (lower.startsWith('no') && lower.includes('ipn')) return false;
  if (lower.startsWith('yes') && lower.includes('ipn')) return true;
  if (lower.includes('ipn') && (lower.includes('|') || /€\s*[\d.,]+\s*\+\s*vat/i.test(s))) {
    return !lower.startsWith('no');
  }
  return false;
}

function shouldScanKeyForDirectorIpnOrder(key) {
  const k = String(key || '');
  if (!/ipn/i.test(k)) return false;
  return !/has_pps|ppsn|ipn_rbo|vif_lodged|email/i.test(k);
}

function addFormationIpnApplicationLine(lines, seen, raw) {
  if (raw == null) return;
  if (Array.isArray(raw)) return raw.forEach((item) => addFormationIpnApplicationLine(lines, seen, item));
  if (!isDirectorIpnOrderSelectionYes(raw)) return;
  const parsed = parsePipedSelectionLine(raw);
  const line = parsed?.piped || String(raw).trim();
  if (!line || seen.has(line)) return;
  seen.add(line);
  lines.push(line);
}

/**
 * Company formation: per-director IPN purchase + legacy `additional_services` paths.
 */
function collectFormationIpnApplicationLines(meta) {
  const lines = [];
  const seen = new Set();
  const m = meta && typeof meta === 'object' ? meta : {};
  const addl = m.additional_services && typeof m.additional_services === 'object' ? m.additional_services : {};

  for (const k of ['ipn_application', 'ipn_application_aos', 'vif_filing']) {
    addFormationIpnApplicationLine(lines, seen, m[k]);
    addFormationIpnApplicationLine(lines, seen, addl[k]);
  }

  for (let i = 1; i <= 5; i += 1) {
    for (const suffix of ['ipn', 'order_ipn', 'ipn_order']) {
      addFormationIpnApplicationLine(lines, seen, m[`director_${i}_${suffix}`]);
      addFormationIpnApplicationLine(lines, seen, m[`order_director_${i}_ipn`]);
    }
  }

  for (const key of Object.keys(m)) {
    if (!shouldScanKeyForDirectorIpnOrder(key)) continue;
    addFormationIpnApplicationLine(lines, seen, m[key]);
  }

  const directors = Array.isArray(m.directors) ? m.directors : [];
  for (const d of directors) {
    if (!d || typeof d !== 'object') continue;
    for (const k of DIRECTOR_IPN_ORDER_FIELD_KEYS) {
      addFormationIpnApplicationLine(lines, seen, d[k]);
    }
    for (const key of Object.keys(d)) {
      if (!shouldScanKeyForDirectorIpnOrder(key)) continue;
      addFormationIpnApplicationLine(lines, seen, d[key]);
    }
  }

  return lines;
}

function directorRowOrderedIpn(d) {
  if (!d || typeof d !== 'object') return false;
  for (const k of DIRECTOR_IPN_ORDER_FIELD_KEYS) {
    if (isDirectorIpnOrderSelectionYes(d[k])) return true;
  }
  for (const key of Object.keys(d)) {
    if (!shouldScanKeyForDirectorIpnOrder(key)) continue;
    if (isDirectorIpnOrderSelectionYes(d[key])) return true;
  }
  return false;
}

function formationIpnIndividualFromDirector(d, fallbackIndex) {
  const ra =
    d.residential_address && typeof d.residential_address === 'object'
      ? d.residential_address
      : d.address && typeof d.address === 'object'
        ? d.address
        : {};
  const firstName = pickStr(d.forename) || pickStr(d.first_name);
  const lastName = pickStr(d.surname) || pickStr(d.last_name);
  const fullName =
    pickStr(d.full_name) ||
    pickStr(d.name) ||
    [firstName, lastName].filter(Boolean).join(' ').trim() ||
    null;
  const idx = d.index != null && String(d.index).trim() !== '' ? Number(d.index) : fallbackIndex + 1;
  return {
    index: Number.isFinite(idx) ? idx : fallbackIndex + 1,
    first_name: firstName || null,
    last_name: lastName || null,
    full_name: fullName,
    date_of_birth: pickStr(d.date_of_birth) || null,
    nationality: pickStr(d.nationality) || null,
    residential_address: copyAddressObject(ra),
  };
}

/**
 * Build `individuals[]` for bundled IPN Application from formation director rows.
 */
function formationIpnIndividualsFromDirectors(meta, ipnLines) {
  if (!Array.isArray(ipnLines) || ipnLines.length === 0) return [];
  const directors = Array.isArray(meta?.directors) ? meta.directors : [];
  const individuals = [];

  for (let i = 0; i < directors.length; i += 1) {
    if (!directorRowOrderedIpn(directors[i])) continue;
    individuals.push(formationIpnIndividualFromDirector(directors[i], i));
  }

  if (individuals.length === 0) {
    for (const line of ipnLines) {
      const m = String(line).match(/director\s*(\d+)/i);
      const idx = m && Number.isFinite(Number(m[1])) ? Number(m[1]) : 1;
      const d =
        directors.find((row) => Number(row?.index) === idx) || directors[idx - 1] || directors[0];
      if (d) individuals.push(formationIpnIndividualFromDirector(d, idx - 1));
    }
  }

  const byIndex = new Map();
  for (const row of individuals) byIndex.set(row.index, row);
  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}

module.exports = {
  VAT_RATE,
  REG_OFFICE_CHOICE_OPTIONS,
  expandCompanyFormationV3Meta,
  applySameAsRegisteredOfficeAddresses,
  registeredOfficeAddressFromMeta,
  resolveRegOfficeChoiceService,
  parsePipedSelectionLine,
  pipedLabelWithVat,
  vatInclusiveAmount,
  formationServiceIsExpressTier,
  assertExpressFormationOrderAllowed,
  collectAdditionalServicePipedLines,
  collectFormationIpnApplicationLines,
  formationIpnIndividualsFromDirectors,
  isDirectorIpnOrderSelectionYes,
  yesLikeOrderForm,
};
