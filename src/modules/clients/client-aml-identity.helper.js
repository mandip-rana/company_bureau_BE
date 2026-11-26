function getPathValue(obj, paths) {
  if (!obj || typeof obj !== 'object') return undefined;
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

/**
 * Normalize email for deduplication (case-insensitive, trimmed).
 */
function normalizeEmailForClientDedupe(email) {
  if (email == null || email === '') return '';
  return String(email).trim().toLowerCase();
}

/**
 * Dedupe key for order-form-unlinked pipeline: trim + lower + Gmail/Googlemail ignores +tags in local part.
 * Must stay aligned with `lead.repository.findLeadIdByDedupeEmail` SQL.
 */
function normalizeEmailForOrderFormUnlinkedDedupe(email) {
  const base = normalizeEmailForClientDedupe(email);
  if (!base || !base.includes('@')) return base;
  const at = base.lastIndexOf('@');
  const local = base.slice(0, at);
  const domain = base.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const plus = local.indexOf('+');
    const baseLocal = plus >= 0 ? local.slice(0, plus) : local;
    return `${baseLocal}@${domain}`;
  }
  return base;
}

/**
 * Yes/No from dynamic order-form controls (labels may be "Yes", "No", booleans, etc.).
 */
function yesFromOrderFormValue(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return value ? true : false;
  const s = String(value).trim().toLowerCase();
  if (['yes', 'y', 'true', '1'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
}

/**
 * Order-form `pa_aml` (shown when applicable):
 * 1) Are you PA advisor regulated for AML purposes?
 *    - NO  → Standard Client (`is_reliance_letter` false).
 *    - YES → question 2 is shown; classification needs both answers below.
 * 2) I will provide AML documentation when requested?
 *    - YES → PA Client with Reliance Letter (`is_reliance_letter` true).
 *    - NO  → PA Client with NO Reliance Letter (`is_reliance_letter` false).
 *
 * Returns null if `pa_aml` is missing, neither key exists, Q1 is unanswered/unparseable,
 * or Q1 is YES but Q2 is unanswered/unparseable (fall through to lead/meta).
 */
function deriveClientTypeFromPaAml(leadFull, metaJson) {
  let pa = getPathValue(metaJson, ['pa_aml']);
  const fromStatus = getPathValue(metaJson, ['pa_aml_status']);
  if ((!pa || typeof pa !== 'object') && fromStatus && typeof fromStatus === 'object') {
    pa = {
      is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
      will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
    };
  }
  if (!pa || typeof pa !== 'object') return null;
  const hasRegKey = Object.prototype.hasOwnProperty.call(pa, 'is_regulated_for_aml');
  const hasWillKey = Object.prototype.hasOwnProperty.call(pa, 'will_provide_aml_documentation');
  if (!hasRegKey && !hasWillKey) return null;

  const regulated = yesFromOrderFormValue(pa.is_regulated_for_aml);
  const willProvide = yesFromOrderFormValue(pa.will_provide_aml_documentation);

  if (regulated === false) {
    return { clientType: 'Standard Client', isRelianceLetter: false };
  }

  if (regulated === true) {
    if (willProvide === true) {
      return { clientType: 'PA Client', isRelianceLetter: true };
    }
    if (willProvide === false) {
      return { clientType: 'PA Client', isRelianceLetter: false };
    }
    return null;
  }

  return null;
}

/**
 * Derive immutable AML-facing client classification from CRM lead + optional order-form meta.
 * PA Client is only set via CRM (send-reliance-letter / mark PA client) — not from order-form pa_aml.
 * Order-form `pa_aml` is used separately for AML onboarding/compliance (see order-aml-compliance.helper).
 */
function deriveClientAmlIdentityFromLeadAndMeta(leadFull, metaJson = null) {
  const leadType = String(leadFull?.leadType || '').trim();
  if (leadType === 'PA Client') {
    return {
      clientType: 'PA Client',
      isRelianceLetter: leadFull?.isRelianceLetter === true,
    };
  }
  let clientType = null;
  if (metaJson && typeof metaJson === 'object') {
    clientType = getPathValue(metaJson, ['client_type', 'client.type', 'clientType']);
  }
  if (clientType != null && String(clientType).trim() !== '') {
    clientType = String(clientType).trim();
    if (String(clientType).toLowerCase() === 'standard client') {
      clientType = 'One-off Client';
    }
  } else if (leadType) {
    clientType = leadType;
  } else {
    clientType = 'One-off Client';
  }
  return {
    clientType,
    isRelianceLetter: false,
  };
}

module.exports = {
  normalizeEmailForClientDedupe,
  normalizeEmailForOrderFormUnlinkedDedupe,
  deriveClientAmlIdentityFromLeadAndMeta,
  deriveClientTypeFromPaAml,
  yesFromOrderFormValue,
};
