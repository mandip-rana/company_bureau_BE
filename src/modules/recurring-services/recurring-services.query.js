const { isValidId, parsePositiveInt } = require('../../shared/utils/id.util.js');
/**
 * GET query for recurring services list (global + per-client).
 *
 * Core: page, limit, period (+ start_date/end_date for custom), q|search, is_service_active.
 * Advanced (UI): tab, due_type, sub_service_id, billing_cycle, aml_risk_score (low|moderate|high; medium alias), aml_compliant,
 * reliance_letter, incorporation/last_billing/next_billing/service_commenced date ranges (YYYY-MM-DD or DD/MM/YYYY).
 * Search: q or search — case-insensitive substring match across list-related columns (ILIKE).
 */

const { resolveServiceKeyFromSubServiceId, isKnownSubServiceId } = require('./recurring-sub-service-id-map');
const {
  normalizeBillingCycleForFilter,
  billingCycleValidationMessage,
} = require('./recurring-billing-cycle.util');

function parseBool(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return null;
}


function parseDateInput(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = parseInt(ddmmyy[1], 10);
    const month = parseInt(ddmmyy[2], 10) - 1;
    const year = parseInt(ddmmyy[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseDateOnlyFlexible(v) {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const d = parseDateInput(v);
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function resolvePeriodDateRange(period, startDateParam, endDateParam) {
  if (period == null || String(period).trim() === '') return { startDate: null, endDate: null };
  const p = String(period).toLowerCase().trim();
  const now = new Date();
  let startDate;
  let endDate;

  if (p === 'this_month') {
    startDate = startOfDay(new Date(now.getFullYear(), now.getMonth(), 1));
    endDate = endOfDay(now);
  } else if (p === 'this_year') {
    startDate = startOfDay(new Date(now.getFullYear(), 0, 1));
    endDate = endOfDay(now);
  } else if (p === 'custom' || p === 'custom_date') {
    startDate = parseDateInput(startDateParam);
    endDate = parseDateInput(endDateParam);
    if (!startDate || !endDate) {
      const err = new Error(
        'start_date and end_date are required when period=custom (e.g. YYYY-MM-DD or DD/MM/YYYY)'
      );
      err.statusCode = 400;
      throw err;
    }
    if (startDate > endDate) {
      const err = new Error('start_date must be before or equal to end_date');
      err.statusCode = 400;
      throw err;
    }
    startDate = startOfDay(startDate);
    endDate = endOfDay(endDate);
  } else {
    const err = new Error('period must be this_month, this_year, or custom');
    err.statusCode = 400;
    throw err;
  }
  return { startDate, endDate };
}

function normalizeDueType(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const s = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-+/g, '_');
  if (s === 'overdue' || s === 'over_due') return 'overdue';
  if (s === 'paid') return 'paid';
  if (s === 'pending') return 'pending';
  return null;
}

/** API + filter: low | moderate | high (DB may still store medium). */
function normalizeAmlRiskScore(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'low') return 'low';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'high') return 'high';
  return null;
}

function parseRecurringStatusTab(q) {
  const rawSource = q.tab ?? q.status_tab ?? q.statusTab ?? q.recurring_status ?? '';
  const raw = String(rawSource).trim().toLowerCase();
  if (!raw || raw === 'all' || raw === 'all_recurring_services') return 'all';
  if (raw === 'active' || raw === 'active_services' || raw === 'recurring_active') return 'active';
  if (raw === 'inactive' || raw === 'inactive_services' || raw === 'recurring_inactive') return 'inactive';
  return null;
}

/**
 * @param {Record<string, unknown>} q - req.query
 * @returns {object} filters for recurring-service.repository.listEnriched
 */
function parseRecurringServicesListQuery(q = {}) {
  const page = parsePositiveInt(q.page, 1);
  const limitRaw = parsePositiveInt(q.limit, 0);
  const limit = limitRaw > 0 ? Math.min(limitRaw, 200) : 0;

  const periodRaw = q.period != null && String(q.period).trim() ? String(q.period).trim() : null;
  const startDateParam = q.start_date ?? q.startDate ?? null;
  const endDateParam = q.end_date ?? q.endDate ?? null;

  let createdFrom = null;
  let createdTo = null;
  if (periodRaw) {
    const { startDate, endDate } = resolvePeriodDateRange(periodRaw, startDateParam, endDateParam);
    if (startDate && endDate) {
      createdFrom = startDate.toISOString().slice(0, 10);
      createdTo = endDate.toISOString().slice(0, 10);
    }
  }

  const isServiceActive = parseBool(q.is_service_active ?? q.isServiceActive);

  const recurringStatusTab = parseRecurringStatusTab(q);
  if (recurringStatusTab === null) {
    const err = new Error(
      'tab must be all, active, inactive, active_services, inactive_services, recurring_active, or recurring_inactive'
    );
    err.statusCode = 400;
    throw err;
  }

  const dueType = normalizeDueType(q.due_type ?? q.dueType);
  if (
    (q.due_type != null && String(q.due_type).trim() !== '') ||
    (q.dueType != null && String(q.dueType).trim() !== '')
  ) {
    if (!dueType) {
      const err = new Error('due_type must be paid, pending, or overdue');
      err.statusCode = 400;
      throw err;
    }
  }

  const rawSubId = q.sub_service_id ?? q.subServiceId ?? null;
  const subServiceIdTrimmed =
    rawSubId != null && String(rawSubId).trim() !== '' ? String(rawSubId).trim() : null;
  if (subServiceIdTrimmed) {
    if (!isKnownSubServiceId(subServiceIdTrimmed) && !isValidId(subServiceIdTrimmed)) {
      const err = new Error('sub_service_id is not a known sub-service option id');
      err.statusCode = 400;
      throw err;
    }
  }
  const subServiceKey = subServiceIdTrimmed ? resolveServiceKeyFromSubServiceId(subServiceIdTrimmed) : null;

  const billingCycle = normalizeBillingCycleForFilter(q.billing_cycle ?? q.billingCycle);
  if (
    (q.billing_cycle != null && String(q.billing_cycle).trim() !== '') ||
    (q.billingCycle != null && String(q.billingCycle).trim() !== '')
  ) {
    if (!billingCycle) {
      const err = new Error(billingCycleValidationMessage());
      err.statusCode = 400;
      throw err;
    }
  }

  const amlRiskScore = normalizeAmlRiskScore(q.aml_risk_score ?? q.amlRiskScore);
  if (
    (q.aml_risk_score != null && String(q.aml_risk_score).trim() !== '') ||
    (q.amlRiskScore != null && String(q.amlRiskScore).trim() !== '')
  ) {
    if (!amlRiskScore) {
      const err = new Error('aml_risk_score must be low, moderate, or high');
      err.statusCode = 400;
      throw err;
    }
  }

  const amlCompliant = parseBool(q.aml_compliant ?? q.amlCompliant);
  const relianceLetter = parseBool(q.reliance_letter ?? q.relianceLetter);

  const search =
    (q.q != null && String(q.q).trim() !== '' ? String(q.q).trim() : null) ||
    (q.search != null && String(q.search).trim() !== '' ? String(q.search).trim() : null) ||
    null;

  return {
    page,
    limit,
    createdFrom,
    createdTo,
    search,
    isServiceActive,
    recurringStatusTab,
    dueType,
    subServiceKey,
    billingCycle,
    amlRiskScore,
    amlCompliant,
    relianceLetter,
    incorporationFrom: parseDateOnlyFlexible(q.incorporation_from ?? q.incorporationFrom),
    incorporationTo: parseDateOnlyFlexible(q.incorporation_to ?? q.incorporationTo),
    lastBilledFrom: parseDateOnlyFlexible(q.last_billed_from ?? q.lastBilledFrom),
    lastBilledTo: parseDateOnlyFlexible(q.last_billed_to ?? q.lastBilledTo),
    nextBillingFrom: parseDateOnlyFlexible(q.next_billing_from ?? q.nextBillingFrom),
    nextBillingTo: parseDateOnlyFlexible(q.next_billing_to ?? q.nextBillingTo),
    serviceCommencedFrom: parseDateOnlyFlexible(q.service_commenced_from ?? q.serviceCommencedFrom),
    serviceCommencedTo: parseDateOnlyFlexible(q.service_commenced_to ?? q.serviceCommencedTo),
  };
}

module.exports = {
  parseRecurringServicesListQuery,
};
