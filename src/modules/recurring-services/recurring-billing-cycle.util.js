/**
 * Recurring service billing_cycle labels (DB VARCHAR(40)) and list-filter keys.
 */

const KNOWN_BILLING_CYCLE_LABELS = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  half_yearly: 'Half-Yearly',
  halfyearly: 'Half-Yearly',
  yearly: 'Yearly',
  annual: 'Yearly',
  every_2_year: 'Every 2 Year',
  every_2_years: 'Every 2 Year',
  biennial: 'Every 2 Year',
  every_two_years: 'Every 2 Year',
};

function normalizeBillingCycleKey(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  return String(raw).trim().toLowerCase().replace(/\s+/g, '_').replace(/-+/g, '_');
}

/**
 * Canonical label stored on recurring_services.billing_cycle (edit modal / PATCH).
 * Known aliases map to display labels; other non-empty values up to 40 chars are stored trimmed.
 */
function normalizeBillingCycleForStorage(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || String(raw).trim() === '') return null;
  const key = normalizeBillingCycleKey(raw);
  if (KNOWN_BILLING_CYCLE_LABELS[key]) return KNOWN_BILLING_CYCLE_LABELS[key];
  const trimmed = String(raw).trim();
  return trimmed.length > 0 && trimmed.length <= 40 ? trimmed : null;
}

/**
 * Normalized key for list filters (matches repository SQL normalization).
 */
function normalizeBillingCycleForFilter(raw) {
  const label = normalizeBillingCycleForStorage(raw);
  if (!label) return null;
  const key = normalizeBillingCycleKey(label);
  if (key === 'half_yearly' || key === 'halfyearly') return 'half_yearly';
  if (key === 'yearly' || key === 'annual') return 'yearly';
  return key;
}

function billingCycleValidationMessage() {
  return 'billing_cycle must be a valid billing cycle (e.g. Monthly, Quarterly, Half-Yearly, Yearly, Every 2 Year)';
}

module.exports = {
  normalizeBillingCycleForStorage,
  normalizeBillingCycleForFilter,
  billingCycleValidationMessage,
};
