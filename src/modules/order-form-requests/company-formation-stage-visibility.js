/**
 * CRM TESTING SYSTEMS (company incorporation): visibility rules for `order_service_stages.is_shown`
 * based on order-form meta_json (company formation only).
 *
 * References:
 * - VIF lodged / IPN sent: only when directors lack PPSN/RBO/IPN AND client ordered VIF/notary path (not "pps only").
 * - Seal ordered/received: hide for digital-document-only delivery (no seal ordering path).
 * - Physical pack sent: hide for digital packs (no postal docs).
 * - Seal sent to client: digital pack + seal ordered with incorporation (replacement for physical pack when posting).
 */

const {
  anyDirectorNeedsPpsIpnRboStep,
  resolveVifServiceVariant,
  collectOrderFormServiceLabelStrings,
} = require('../aml/aml-formation-onboarding-email.builder');

function normalizeStageKey(k) {
  return String(k || '')
    .trim()
    .toLowerCase();
}

function matchesStageKey(actual, canonical) {
  const a = normalizeStageKey(actual);
  const c = normalizeStageKey(canonical);
  return a === c || a === c.replace(/_company$/i, '') || `${a}_company` === c;
}

/** Digital-only delivery: no physical posting / digital documents path (PDF §7–§9). */
function isDigitalDocumentsDelivery(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return false;
  const d = metaJson.delivery || {};
  const wants = String(d.wants_physical_documents || '').toLowerCase();
  const opt = String(d.option || '').toLowerCase();
  if (wants.includes('digital') && (wants.includes('only') || wants.includes('required')))
    return true;
  if (wants.includes('no') && wants.includes('digital')) return true;
  if (wants.includes('no') && wants.includes('physical') && wants.includes('digital')) return true;
  if (opt.includes('digital') && !opt.includes('physical')) return true;
  return false;
}

/** True when order mentions a company seal product (digital clients may still add seal — PDF §9). */
function orderedSealWithIncorporation(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return false;
  const blob = [
    ...collectOrderFormServiceLabelStrings(metaJson),
    String(metaJson.formation_service || ''),
    String(metaJson.service_bundle || ''),
  ]
    .join(' ')
    .toLowerCase();
  if (/\bcompany\s+seal\b|\bstatutory\s+seal\b|\bcommon\s+seal\b/i.test(blob)) return true;
  if (/\bseal\b/i.test(blob) && !/\bsecretary\b|\bcosec\b|\bcompany\s+secretary\b/i.test(blob))
    return true;
  return false;
}

/**
 * Show VIF lodged + IPN sent stages only when IPN/VIF track applies AND CB VIF/notary service was ordered (PDF §1).
 */
function shouldShowVifIpnStages(metaJson, extracted) {
  const ext = extracted && typeof extracted === 'object' ? extracted : {};
  if (!anyDirectorNeedsPpsIpnRboStep(ext)) return false;
  const variant = resolveVifServiceVariant(metaJson, true);
  return variant === 'filing_only' || variant === 'notarisation';
}

/**
 * Apply PDF visibility overrides on template steps for company formation.
 * Respects template default `isShown` (AND): never forces a row visible if the template hid it.
 *
 * @param {Array<object>} steps service_stage_template_steps rows mapped by repository (camelCase)
 * @param {object} metaJson normalized order form payload
 * @param {object|null} extracted from extractCompanyData (company formation)
 * @returns {Array<object>}
 */
function applyCompanyFormationStageVisibilityToSteps(steps, metaJson, extracted) {
  if (!Array.isArray(steps) || steps.length === 0) return steps;

  const showVifIpn = shouldShowVifIpnStages(metaJson, extracted);
  const digitalOnly = isDigitalDocumentsDelivery(metaJson);
  const sealAddon = orderedSealWithIncorporation(metaJson);

  return steps.map((step) => {
    const baseShown = step.isShown !== false;
    const key = step.stageKey;
    let shown = baseShown;

    if (matchesStageKey(key, 'VIF_lodged_waiting_for_IPN_company')) {
      shown = baseShown && showVifIpn;
    } else if (matchesStageKey(key, 'IPN_sent_to_client_company')) {
      shown = baseShown && showVifIpn;
    } else if (matchesStageKey(key, 'IPN_received_company')) {
      shown = baseShown && showVifIpn;
    } else if (matchesStageKey(key, 'seal_ordered_company')) {
      shown = baseShown && !digitalOnly;
    } else if (matchesStageKey(key, 'seal_received_company')) {
      shown = baseShown && !digitalOnly;
    } else if (matchesStageKey(key, 'physical_pack_sent_company')) {
      shown = baseShown && !digitalOnly;
    } else if (matchesStageKey(key, 'seal_sent_to_client')) {
      shown = baseShown && digitalOnly && sealAddon;
    }

    return { ...step, isShown: shown };
  });
}

module.exports = {
  applyCompanyFormationStageVisibilityToSteps,
  isDigitalDocumentsDelivery,
  orderedSealWithIncorporation,
  shouldShowVifIpnStages,
};
