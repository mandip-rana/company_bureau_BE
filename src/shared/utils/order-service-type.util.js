/**
 * CRM order line `service_type`: exposed and stored as `one_off` or `ongoing` only.
 * Legacy rows / order-form payloads may still use `recurring` (virtual office); map to `ongoing`.
 */

function normalizeOrderServiceType(raw) {
  const t = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!t) return null;
  if (t === 'recurring') return 'ongoing';
  return t;
}

function isOngoingOrderServiceType(raw) {
  return normalizeOrderServiceType(raw) === 'ongoing';
}

function isOneOffOrderServiceType(raw) {
  return normalizeOrderServiceType(raw) === 'one_off';
}

module.exports = {
  normalizeOrderServiceType,
  isOngoingOrderServiceType,
  isOneOffOrderServiceType,
};
