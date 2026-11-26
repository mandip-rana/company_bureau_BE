/** Inventory lifecycle for CRM readymade / shelf company stock. */
const READYMADE_COMPANY_STATUS = Object.freeze({
  AWAITING_INCORPORATION: 'AWAITING_INCORPORATION',
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  SOLD: 'SOLD',
});

const ALL_READYMADE_COMPANY_STATUSES = Object.freeze(Object.values(READYMADE_COMPANY_STATUS));

/**
 * Whether an inventory row counts toward a director's capacity when `director_id` is set.
 * RESERVED and AVAILABLE both consume a slot; SOLD and soft-deleted rows do not.
 */
function statusConsumesDirectorSlot(status) {
  return status != null && status !== READYMADE_COMPANY_STATUS.SOLD;
}

function normalizeReadymadeCompanyStatus(raw) {
  if (raw == null || raw === '') return null;
  const u = String(raw).trim().toUpperCase().replace(/\s+/g, '_');
  const aliases = {
    AWAITINGINCORPORATION: READYMADE_COMPANY_STATUS.AWAITING_INCORPORATION,
    'AWAITING-INCORPORATION': READYMADE_COMPANY_STATUS.AWAITING_INCORPORATION,
  };
  const key = aliases[u] || u;
  return ALL_READYMADE_COMPANY_STATUSES.includes(key) ? key : null;
}

module.exports = {
  READYMADE_COMPANY_STATUS,
  ALL_READYMADE_COMPANY_STATUSES,
  normalizeReadymadeCompanyStatus,
  statusConsumesDirectorSlot,
};
