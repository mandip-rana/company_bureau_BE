const { yesFromOrderFormValue } = require('../clients/client-aml-identity.helper');

/**
 * Extract order-form PA AML answers for AML onboarding/compliance only (not PA client classification).
 * @param {object|null} metaJson
 * @returns {object|null}
 */
function extractPaAmlSnapshotFromMeta(metaJson) {
  if (!metaJson || typeof metaJson !== 'object') return null;
  let pa = metaJson.pa_aml;
  const fromStatus = metaJson.pa_aml_status;
  if ((!pa || typeof pa !== 'object') && fromStatus && typeof fromStatus === 'object') {
    pa = {
      is_regulated_for_aml: fromStatus.is_pa_aml_regulated,
      will_provide_aml_documentation: fromStatus.will_provide_aml_documents,
    };
  }
  if (!pa || typeof pa !== 'object') return null;
  const regulated = yesFromOrderFormValue(pa.is_regulated_for_aml);
  const willProvide = yesFromOrderFormValue(pa.will_provide_aml_documentation);
  if (regulated == null && willProvide == null) return null;
  return {
    is_regulated_for_aml: regulated,
    will_provide_aml_documentation: willProvide,
  };
}

/**
 * Build metaJson fragment for AML orchestration from order snapshot + revision meta.
 * @param {object|null} revisionMeta
 * @param {object|null} paAmlSnapshot
 */
function buildMetaJsonForOrderAml(revisionMeta, paAmlSnapshot) {
  const base =
    revisionMeta && typeof revisionMeta === 'object' && !Array.isArray(revisionMeta)
      ? { ...revisionMeta }
      : {};
  if (paAmlSnapshot && typeof paAmlSnapshot === 'object') {
    base.pa_aml = { ...paAmlSnapshot };
  }
  return base;
}

/**
 * Order-form PA AML: regulated advisor who will provide AML docs → reliance-style AML shortcut (not PA client marking).
 * @param {object|null} metaJson
 */
function isOrderFormPaAmlRelianceForCompliance(metaJson) {
  const snap = extractPaAmlSnapshotFromMeta(metaJson);
  return snap?.is_regulated_for_aml === true && snap?.will_provide_aml_documentation === true;
}

/**
 * @param {unknown} value — true/false, "required"/"not_required", "yes"/"no"
 * @returns {boolean|null}
 */
function parseAmlComplianceRequiredInput(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value === true || value === false) return value;
  const s = String(value).trim().toLowerCase();
  if (['required', 'yes', 'true', '1'].includes(s)) return true;
  if (['not_required', 'not required', 'no', 'false', '0'].includes(s)) return false;
  return null;
}

/**
 * Whether AML profile + onboarding should run for this order.
 * @param {{ amlComplianceRequired?: boolean|null }} orderRow
 */
function isAmlComplianceRequiredForOrder(orderRow) {
  return orderRow?.amlComplianceRequired === true;
}

/**
 * Staff skipped AML for this order.
 * @param {{ amlComplianceRequired?: boolean|null }} orderRow
 */
function isAmlComplianceWaivedForOrder(orderRow) {
  return orderRow?.amlComplianceRequired === false;
}

/**
 * Order AML is not applicable when no service template requires AML and/or staff chose not_required.
 */
function isOrderAmlNotRequired(orderRow, servicesRequireAml) {
  if (servicesRequireAml === false) return true;
  return isAmlComplianceWaivedForOrder(orderRow);
}

const ORDER_AML_LIST_STATUS = {
  NOT_REQUIRED: { amlStatus: 'Not Required', amlStatusKey: 'not_required' },
  NOT_STARTED: { amlStatus: 'Not Started', amlStatusKey: 'not_started' },
  IN_PROGRESS: { amlStatus: 'In Progress', amlStatusKey: 'in_progress' },
  COMPLETED: { amlStatus: 'Completed', amlStatusKey: 'completed' },
};

/**
 * Order is AML-eligible when at least one service template requires AML and staff did not waive.
 */
function isOrderAmlEligibleForList(orderRow, servicesRequireAml) {
  if (servicesRequireAml !== true) return false;
  if (isAmlComplianceWaivedForOrder(orderRow)) return false;
  return true;
}

/**
 * First CRM order-form revision summary saved (revision_number >= 1; v0 is baseline only).
 */
function hasFirstOrderFormRevisionSummary(revisionSummary) {
  const n = revisionSummary?.revisionNumber;
  return n != null && Number(n) >= 1;
}

/**
 * AML profile reached terminal completed state (matches aml_profiles.status / order AML summary).
 */
function isAmlProfileCompleted(profile) {
  return String(profile?.status || '').toLowerCase() === 'completed';
}

/**
 * AML work has started after the first revision (profile row or post-ensure sync gate).
 */
function amlProfileIndicatesInProgress(profile, orderRow) {
  if (isAmlProfileCompleted(profile)) return false;
  if (profile?.id) return true;
  if (
    orderRow?.amlComplianceRequired === true &&
    orderRow?.amlSyncedAfterFirstOrderFormRevision === true
  ) {
    return true;
  }
  return false;
}

/**
 * Simplified AML status for order list/search.
 */
function resolveOrderAmlListStatus(orderRow, context = {}) {
  const { servicesRequireAml, hasFirstRevisionSummary, amlProfile } = context;

  if (!isOrderAmlEligibleForList(orderRow, servicesRequireAml)) {
    return { ...ORDER_AML_LIST_STATUS.NOT_REQUIRED };
  }

  if (!hasFirstRevisionSummary) {
    return { ...ORDER_AML_LIST_STATUS.NOT_STARTED };
  }

  if (isAmlProfileCompleted(amlProfile)) {
    return { ...ORDER_AML_LIST_STATUS.COMPLETED };
  }

  if (amlProfileIndicatesInProgress(amlProfile, orderRow)) {
    return { ...ORDER_AML_LIST_STATUS.IN_PROGRESS };
  }

  return { ...ORDER_AML_LIST_STATUS.NOT_STARTED };
}

/**
 * When aml_compliance_required is unset (null), derive a boolean for list/search display from AML status.
 * Persisted true/false values are returned unchanged.
 */
function resolveAmlComplianceRequiredForListDisplay(orderRow, amlStatusKey) {
  if (orderRow?.amlComplianceRequired === true || orderRow?.amlComplianceRequired === false) {
    return orderRow.amlComplianceRequired;
  }
  if (amlStatusKey === 'not_required') return false;
  if (
    amlStatusKey === 'not_started' ||
    amlStatusKey === 'in_progress' ||
    amlStatusKey === 'completed'
  ) {
    return true;
  }
  return orderRow?.amlComplianceRequired ?? null;
}

function buildAmlNotRequiredUiSummary() {
  return {
    amlStatusLabel: 'Not Required',
    amlStatusCategory: 'not_required',
    amlStatusVariant: 'neutral',
    verificationMethod:
      (process.env.AML_UI_VERIFICATION_METHOD_LABEL || '').trim() || 'AML HQ Platform',
    amlReference: null,
    approvedAt: null,
    verifiedOn: null,
    riskLevel: null,
    riskScore: null,
    nextReviewAt: null,
    engagementType: null,
    dueDiligenceLevel: null,
    identityVerificationRequired: null,
    idvProgress: { total: 0, completed: 0, failed: 0, inProgress: 0 },
  };
}

module.exports = {
  extractPaAmlSnapshotFromMeta,
  buildMetaJsonForOrderAml,
  isOrderFormPaAmlRelianceForCompliance,
  parseAmlComplianceRequiredInput,
  isAmlComplianceRequiredForOrder,
  isAmlComplianceWaivedForOrder,
  isOrderAmlNotRequired,
  isOrderAmlEligibleForList,
  hasFirstOrderFormRevisionSummary,
  isAmlProfileCompleted,
  amlProfileIndicatesInProgress,
  resolveOrderAmlListStatus,
  resolveAmlComplianceRequiredForListDisplay,
  buildAmlNotRequiredUiSummary,
};
