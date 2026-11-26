const { isValidId, parsePositiveInt } = require('../../shared/utils/id.util.js');
const {
  derivePortfolioTypeFromAosServiceKey,
  isAdditionalOneOffAosServiceKey,
} = require('../order-form-requests/additional-one-off-aos.util');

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

/**
 * Align with leads / recurring-services: this_month | this_year | custom | custom_date
 */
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
        'start_date and end_date are required when period=custom or custom_date (YYYY-MM-DD or DD/MM/YYYY)'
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
    const err = new Error('period must be this_month, this_year, custom, or custom_date');
    err.statusCode = 400;
    throw err;
  }
  return { startDate, endDate };
}

function parseCommaList(value) {
  if (value == null || String(value).trim() === '') return [];
  const arr = Array.isArray(value)
    ? value
    : String(value)
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
  return [...new Set(arr)];
}

/**
 * DB `portfolio_type` is derived from `_aos` service keys by stripping the suffix
 * (e.g. first_annual_return_filing_aos → first_annual_return_filing).
 * Accept either form in portfolio_type query filters.
 */
function normalizePortfolioTypeFilterValues(value) {
  const out = new Set();
  for (const item of parseCommaList(value)) {
    const v = String(item).trim().toLowerCase();
    if (!v) continue;
    if (isAdditionalOneOffAosServiceKey(v)) {
      const derived = derivePortfolioTypeFromAosServiceKey(v);
      if (derived) out.add(derived);
    } else {
      out.add(v);
    }
  }
  return [...out];
}

function normalizeSortBy(raw) {
  const allowed = new Set([
    'created_at',
    'updated_at',
    'ard',
    'ard_deadline',
    'company_name',
    'portfolio_type',
    'status',
    'current_stage',
  ]);
  const s = String(raw || 'created_at')
    .trim()
    .toLowerCase();
  return allowed.has(s) ? s : 'created_at';
}

/**
 * @param {Record<string, unknown>} q
 */
function parseServicePortfoliosListQuery(q = {}) {
  const page = parsePositiveInt(q.page, 1);
  const limit = Math.min(parsePositiveInt(q.limit, 20), 100);

  const periodRaw = q.period != null && String(q.period).trim() ? String(q.period).trim() : null;
  const startDateParam = q.start_date ?? q.startDate ?? null;
  const endDateParam = q.end_date ?? q.endDate ?? null;

  let createdFrom = null;
  let createdTo = null;
  if (periodRaw) {
    const { startDate, endDate } = resolvePeriodDateRange(periodRaw, startDateParam, endDateParam);
    if (startDate && endDate) {
      createdFrom = startDate.toISOString();
      createdTo = endDate.toISOString();
    }
  }

  const search =
    (q.q != null && String(q.q).trim() !== '' ? String(q.q).trim() : null) ||
    (q.search != null && String(q.search).trim() !== '' ? String(q.search).trim() : null) ||
    null;

  const clientIdRaw = q.client_id ?? q.clientId ?? null;
  const orderIdRaw = q.order_id ?? q.orderId ?? null;
  const assignedOwnerRaw = q.assigned_owner_user_id ?? q.assignedOwnerUserId ?? null;

  const clientId =
    clientIdRaw != null && String(clientIdRaw).trim() && isValidId(clientIdRaw)
      ? String(clientIdRaw).trim()
      : null;
  const orderId =
    orderIdRaw != null && String(orderIdRaw).trim() && isValidId(orderIdRaw)
      ? String(orderIdRaw).trim()
      : null;
  const assignedOwnerUserId =
    assignedOwnerRaw != null && String(assignedOwnerRaw).trim() && isValidId(assignedOwnerRaw)
      ? String(assignedOwnerRaw).trim()
      : null;

  return {
    page,
    limit,
    sortBy: normalizeSortBy(q.sort_by ?? q.sortBy),
    sortOrder: String(q.sort_order ?? q.sortOrder ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC',
    createdFrom,
    createdTo,
    search,
    portfolioTypes: normalizePortfolioTypeFilterValues(q.portfolio_type ?? q.portfolioType),
    statuses: parseCommaList(q.status),
    currentStages: parseCommaList(q.current_stage ?? q.currentStage),
    workflowBranches: parseCommaList(q.workflow_branch ?? q.workflowBranch),
    serviceKeys: parseCommaList(q.service_key ?? q.serviceKey),
    isPaid: parseBool(q.is_paid ?? q.isPaid),
    lateFlag: parseBool(q.late_flag ?? q.lateFlag),
    clientId,
    orderId,
    assignedOwnerUserId,
    companyNumber:
      q.company_number != null && String(q.company_number).trim()
        ? String(q.company_number).trim()
        : null,
    ardFrom: parseDateOnlyFlexible(q.ard_from ?? q.ardFrom),
    ardTo: parseDateOnlyFlexible(q.ard_to ?? q.ardTo),
    ardDeadlineFrom: parseDateOnlyFlexible(q.ard_deadline_from ?? q.ardDeadlineFrom),
    ardDeadlineTo: parseDateOnlyFlexible(q.ard_deadline_to ?? q.ardDeadlineTo),
  };
}

/**
 * @param {Record<string, unknown>} q
 */
function parsePortfolioActivitiesListQuery(q = {}) {
  const page = parsePositiveInt(q.page, 1);
  const limit = Math.min(parsePositiveInt(q.limit, 20), 100);

  const periodRaw = q.period != null && String(q.period).trim() ? String(q.period).trim() : null;
  const startDateParam = q.start_date ?? q.startDate ?? null;
  const endDateParam = q.end_date ?? q.endDate ?? null;

  let createdFrom = null;
  let createdTo = null;
  if (periodRaw) {
    const { startDate, endDate } = resolvePeriodDateRange(periodRaw, startDateParam, endDateParam);
    if (startDate && endDate) {
      createdFrom = startDate.toISOString();
      createdTo = endDate.toISOString();
    }
  }

  const search =
    (q.q != null && String(q.q).trim() !== '' ? String(q.q).trim() : null) ||
    (q.search != null && String(q.search).trim() !== '' ? String(q.search).trim() : null) ||
    null;

  const activityTypes = parseCommaList(q.activity_type ?? q.activityType);

  return {
    page,
    limit,
    sortOrder: String(q.sort_order ?? q.sortOrder ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC',
    createdFrom,
    createdTo,
    search,
    activityTypes,
  };
}

/**
 * KPI query: period on `service_portfolios.created_at` (required).
 * Supports optional list filters: portfolio_type, service_key, client_id, assigned_owner_user_id.
 */
function parseServicePortfoliosKpiQuery(q = {}) {
  const periodRaw = q.period != null && String(q.period).trim() ? String(q.period).trim() : null;
  if (!periodRaw) {
    const err = new Error('period is required (this_month, this_year, custom, or custom_date)');
    err.statusCode = 400;
    throw err;
  }

  const startDateParam = q.start_date ?? q.startDate ?? null;
  const endDateParam = q.end_date ?? q.endDate ?? null;
  const { startDate, endDate } = resolvePeriodDateRange(periodRaw, startDateParam, endDateParam);

  const clientIdRaw = q.client_id ?? q.clientId ?? null;
  const assignedOwnerRaw = q.assigned_owner_user_id ?? q.assignedOwnerUserId ?? null;

  return {
    period: periodRaw.toLowerCase(),
    createdFrom: startDate.toISOString(),
    createdTo: endDate.toISOString(),
    startDate: startDate.toISOString().slice(0, 10),
    endDate: endDate.toISOString().slice(0, 10),
    portfolioTypes: normalizePortfolioTypeFilterValues(q.portfolio_type ?? q.portfolioType),
    serviceKeys: parseCommaList(q.service_key ?? q.serviceKey),
    clientId:
      clientIdRaw != null && String(clientIdRaw).trim() && isValidId(clientIdRaw)
        ? String(clientIdRaw).trim()
        : null,
    assignedOwnerUserId:
      assignedOwnerRaw != null && String(assignedOwnerRaw).trim() && isValidId(assignedOwnerRaw)
        ? String(assignedOwnerRaw).trim()
        : null,
  };
}

module.exports = {
  parseServicePortfoliosListQuery,
  parsePortfolioActivitiesListQuery,
  parseServicePortfoliosKpiQuery,
  resolvePeriodDateRange,
};
