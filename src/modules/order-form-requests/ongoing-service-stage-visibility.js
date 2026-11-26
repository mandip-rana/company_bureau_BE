/**
 * Ongoing services: AML Sent / AML Received / Service Ordered checklist visibility
 * depends on whether the order also includes company formation.
 *
 * With formation: hide AML stages, show Service Ordered.
 * Standalone ongoing: show AML stages, hide Service Ordered.
 */

const { isOngoingOrderServiceType } = require('../../shared/utils/order-service-type.util');

function normalizeStageKey(k) {
  return String(k || '')
    .trim()
    .toLowerCase();
}

/**
 * @returns {'aml_sent'|'aml_received'|'service_ordered'|null}
 */
function classifyOngoingBootstrapStageKey(stageKey) {
  const k = normalizeStageKey(stageKey);
  if (!k) return null;
  if (k.includes('service_ordered')) return 'service_ordered';
  if (k.includes('aml_received')) return 'aml_received';
  if (k.includes('aml_sent')) return 'aml_sent';
  return null;
}

function resolveOngoingBootstrapStageShown(kind, bundledWithFormation, baseShown = true) {
  if (!kind) return baseShown !== false;
  if (bundledWithFormation) {
    if (kind === 'aml_sent' || kind === 'aml_received') return false;
    if (kind === 'service_ordered') return true;
  } else {
    if (kind === 'aml_sent' || kind === 'aml_received') return true;
    if (kind === 'service_ordered') return false;
  }
  return baseShown !== false;
}

/**
 * @param {Array<object>} steps service_stage_template_steps rows (camelCase)
 * @param {{ bundledWithFormation?: boolean }} opts
 * @returns {Array<object>}
 */
function applyOngoingServiceStageVisibilityToSteps(steps, { bundledWithFormation = false } = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return steps;

  return steps.map((step) => {
    const kind = classifyOngoingBootstrapStageKey(step.stageKey);
    const shown = resolveOngoingBootstrapStageShown(
      kind,
      bundledWithFormation,
      step.isShown !== false
    );
    return { ...step, isShown: shown };
  });
}

/**
 * Pick the stage row that should be active after materialization (checklist entry point).
 *
 * @param {Array<object>} stageInstances rows from bulkCreateFromTemplateSteps
 * @param {boolean} bundledWithFormation
 * @returns {object|null}
 */
function pickInitialActiveOngoingStage(stageInstances, bundledWithFormation) {
  if (!Array.isArray(stageInstances) || stageInstances.length === 0) return null;

  const sorted = [...stageInstances].sort(
    (a, b) => (a.sequenceNo ?? 0) - (b.sequenceNo ?? 0)
  );
  const visible = sorted.filter((s) => s.isShown !== false);
  if (!visible.length) return sorted[0] || null;

  if (bundledWithFormation) {
    return (
      visible.find(
        (s) => classifyOngoingBootstrapStageKey(s.stageKey) === 'service_ordered'
      ) || visible[0]
    );
  }

  return (
    visible.find((s) => {
      const k = classifyOngoingBootstrapStageKey(s.stageKey);
      return k === 'aml_sent' || k === 'aml_received';
    }) ||
    visible.find(
      (s) => classifyOngoingBootstrapStageKey(s.stageKey) !== 'service_ordered'
    ) ||
    visible[0]
  );
}

module.exports = {
  applyOngoingServiceStageVisibilityToSteps,
  pickInitialActiveOngoingStage,
  classifyOngoingBootstrapStageKey,
  isOngoingOrderServiceType,
};
