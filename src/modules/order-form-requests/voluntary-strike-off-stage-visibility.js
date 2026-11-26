const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');

const VSO_SERVICE_KEY = 'voluntary_strike_off_aos';
const REVENUE_QUERY_STAGE_KEY = 'revenue_query_voluntary_strike_off_aos';
const REAPPLIED_LONO_STAGE_KEY = 'reapplied_lono_voluntary_strike_off_aos';
const RENEWAL_INVOICE_PENDING_STAGE_KEY = 'renewal_invoice_pending_voluntary_strike_off_aos';

function normalizeStageKey(k) {
  return String(k || '')
    .trim()
    .toLowerCase();
}

function isVsoServiceKey(serviceKey) {
  return normalizeStageKey(serviceKey) === VSO_SERVICE_KEY;
}

function isVsoRevenueQueryStageKey(stageKey) {
  return normalizeStageKey(stageKey) === REVENUE_QUERY_STAGE_KEY;
}

function isVsoReappliedLonoStageKey(stageKey) {
  return normalizeStageKey(stageKey) === REAPPLIED_LONO_STAGE_KEY;
}

function isVsoRenewalInvoicePendingStageKey(stageKey) {
  return normalizeStageKey(stageKey) === RENEWAL_INVOICE_PENDING_STAGE_KEY;
}

/**
 * Reveal Re-Applied LONO when Revenue Query has been entered (active or completed in DB).
 */
function shouldShowReappliedLonoForStages(stageRows) {
  if (!Array.isArray(stageRows) || !stageRows.length) return false;
  const revenueRow = stageRows.find((s) => isVsoRevenueQueryStageKey(s.stageKey));
  if (!revenueRow) return false;
  const status = String(revenueRow.status || '').toLowerCase();
  return status === 'active' || status === 'completed';
}

/** Hide optional branches until business rules or review APIs reveal them. */
function applyVoluntaryStrikeOffStageVisibilityToSteps(steps) {
  if (!Array.isArray(steps) || !steps.length) return steps;
  return steps.map((step) => {
    if (
      isVsoReappliedLonoStageKey(step.stageKey) ||
      isVsoRenewalInvoicePendingStageKey(step.stageKey)
    ) {
      return { ...step, isShown: false };
    }
    return step;
  });
}

/**
 * Show or hide Renewal Invoice (PA Invoice Pending) for a VSO order service.
 */
async function applyRenewalInvoicePendingStageVisibility(client, orderServiceId, showStage) {
  const keys = [RENEWAL_INVOICE_PENDING_STAGE_KEY];
  if (showStage === true) {
    await orderServiceStageRepo.setIsShownTrueForStageKeys(client, orderServiceId, keys);
  } else {
    await orderServiceStageRepo.setIsShownFalseForStageKeys(client, orderServiceId, keys);
  }
}

function readShowRenewalInvoiceStageFromPortfolioMetadata(portfolioMetadata) {
  const meta = portfolioMetadata && typeof portfolioMetadata === 'object' ? portfolioMetadata : {};
  const review =
    meta.invoice_status_review && typeof meta.invoice_status_review === 'object'
      ? meta.invoice_status_review
      : {};
  const raw =
    review.show_renewal_invoice_stage ?? review.showRenewalInvoiceStage ?? review.reviewed;
  if (raw === true || raw === false) return raw;
  return null;
}

/**
 * Re-apply saved invoice-status review flag on stage list reads (idempotent).
 */
async function syncVsoRenewalInvoicePendingStageVisibility(
  client,
  orderServiceId,
  serviceKey,
  stageRows,
  portfolioMetadata
) {
  if (!isVsoServiceKey(serviceKey)) return stageRows;

  const showStage = readShowRenewalInvoiceStageFromPortfolioMetadata(portfolioMetadata);
  if (showStage == null) return stageRows;

  const rows =
    Array.isArray(stageRows) && stageRows.length
      ? stageRows
      : await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);

  const renewalRow = rows.find((s) => isVsoRenewalInvoicePendingStageKey(s.stageKey));
  if (!renewalRow) return rows;

  const currentlyShown = renewalRow.isShown !== false;
  if (showStage === currentlyShown) return rows;

  await applyRenewalInvoicePendingStageVisibility(client, orderServiceId, showStage);
  return rows.map((r) =>
    isVsoRenewalInvoicePendingStageKey(r.stageKey) ? { ...r, isShown: showStage } : r
  );
}

function vsoStageKeysToShowOnActivation(activatedStageKey) {
  if (
    isVsoRevenueQueryStageKey(activatedStageKey) ||
    isVsoReappliedLonoStageKey(activatedStageKey)
  ) {
    return [REAPPLIED_LONO_STAGE_KEY];
  }
  return [];
}

/**
 * Persist `is_shown` for Re-Applied LONO when Revenue Query is active/completed (idempotent).
 */
async function syncVsoReappliedLonoStageVisibility(client, orderServiceId, serviceKey, stageRows) {
  if (!isVsoServiceKey(serviceKey)) return stageRows;

  const rows =
    Array.isArray(stageRows) && stageRows.length
      ? stageRows
      : await orderServiceStageRepo.listByOrderServiceId(client, orderServiceId);

  const reapplied = rows.find((s) => isVsoReappliedLonoStageKey(s.stageKey));
  if (!reapplied) return rows;

  const shouldShow = shouldShowReappliedLonoForStages(rows);
  const currentlyShown = reapplied.isShown !== false;

  if (shouldShow && !currentlyShown) {
    await orderServiceStageRepo.setIsShownTrueForStageKeys(client, orderServiceId, [
      REAPPLIED_LONO_STAGE_KEY,
    ]);
    return rows.map((r) =>
      isVsoReappliedLonoStageKey(r.stageKey) ? { ...r, isShown: true } : r
    );
  }

  return rows;
}

module.exports = {
  VSO_SERVICE_KEY,
  REVENUE_QUERY_STAGE_KEY,
  REAPPLIED_LONO_STAGE_KEY,
  RENEWAL_INVOICE_PENDING_STAGE_KEY,
  isVsoServiceKey,
  isVsoRevenueQueryStageKey,
  isVsoReappliedLonoStageKey,
  isVsoRenewalInvoicePendingStageKey,
  shouldShowReappliedLonoForStages,
  applyVoluntaryStrikeOffStageVisibilityToSteps,
  applyRenewalInvoicePendingStageVisibility,
  readShowRenewalInvoiceStageFromPortfolioMetadata,
  vsoStageKeysToShowOnActivation,
  syncVsoReappliedLonoStageVisibility,
  syncVsoRenewalInvoicePendingStageVisibility,
};
