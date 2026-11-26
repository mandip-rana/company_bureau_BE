const { roundMoney, normalizeVatPercent, vatAmount } = require('../catalog-services/service-pricing.util');

function parseMonthKey(value) {
  if (!value) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  const s = String(value).trim();
  if (!/^\d{4}-\d{2}$/.test(s)) {
    const err = new Error('month must be YYYY-MM');
    err.statusCode = 400;
    throw err;
  }
  return s;
}

function monthKeyFromDate(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return parseMonthKey();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function normalizeSlabs(slabs) {
  if (!Array.isArray(slabs) || !slabs.length) {
    return [
      { minUnits: 0, maxUnits: 59, ratePercent: 2.5 },
      { minUnits: 60, maxUnits: 79, ratePercent: 3 },
      { minUnits: 80, maxUnits: 94, ratePercent: 4 },
      { minUnits: 95, maxUnits: null, ratePercent: 5 },
    ];
  }
  return slabs
    .map((s) => ({
      minUnits: Number(s.minUnits ?? s.min_units ?? 0),
      maxUnits:
        s.maxUnits === null || s.max_units === null
          ? null
          : s.maxUnits != null
            ? Number(s.maxUnits)
            : s.max_units != null
              ? Number(s.max_units)
              : null,
      ratePercent: Number(s.ratePercent ?? s.rate_percent ?? s.rate ?? 0),
    }))
    .sort((a, b) => a.minUnits - b.minUnits);
}

function resolveSlabForUnits(totalUnits, slabs) {
  const units = Number(totalUnits) || 0;
  const normalized = normalizeSlabs(slabs);
  for (const slab of normalized) {
    const min = Number(slab.minUnits) || 0;
    const max = slab.maxUnits == null ? Infinity : Number(slab.maxUnits);
    if (units >= min && units <= max) return slab;
  }
  return normalized[normalized.length - 1] || null;
}

function resolveSlabRatePercent(totalUnits, slabs) {
  const slab = resolveSlabForUnits(totalUnits, slabs);
  return slab ? roundMoney(slab.ratePercent) : 0;
}

function computeCommissionAmounts({ saleAmountRaw, catalog }) {
  const raw = Number(saleAmountRaw);
  const saleBase = Number.isFinite(raw) ? raw : 0;
  const vatPct = normalizeVatPercent(catalog?.vatPercent);
  const outlay = roundMoney(catalog?.outlay ?? 0);

  let saleAmount = roundMoney(saleBase);
  let vat = 0;

  if (catalog?.isVatIncluded === true) {
    const exVat = saleBase / (1 + vatPct / 100);
    vat = roundMoney(saleBase - exVat);
  } else {
    vat = vatAmount(saleBase, vatPct);
  }

  const netAmount = roundMoney(saleAmount - vat - outlay);
  return {
    saleAmount,
    vatAmount: vat,
    outlay,
    netAmount: netAmount < 0 ? 0 : netAmount,
  };
}

function aggregateLineItems(lineItems) {
  let totalUnits = 0;
  let grossSales = 0;
  let vatTotal = 0;
  let outlayTotal = 0;
  let netSales = 0;

  for (const row of lineItems || []) {
    if (row.countsAsUnit) totalUnits += 1;
    grossSales += Number(row.saleAmount) || 0;
    vatTotal += Number(row.vatAmount) || 0;
    outlayTotal += Number(row.outlay) || 0;
    netSales += Number(row.netAmount) || 0;
  }

  return {
    totalUnits,
    grossSales: roundMoney(grossSales),
    vatTotal: roundMoney(vatTotal),
    outlayTotal: roundMoney(outlayTotal),
    netSales: roundMoney(netSales),
  };
}

function computeMonthlyCommission(totals, slabs) {
  const rate = resolveSlabRatePercent(totals.totalUnits, slabs);
  const earned = roundMoney((totals.netSales * rate) / 100);
  const currentSlab = resolveSlabForUnits(totals.totalUnits, slabs);
  return {
    commissionRatePercent: rate,
    commissionEarned: earned,
    currentSlab,
  };
}

module.exports = {
  parseMonthKey,
  monthKeyFromDate,
  normalizeSlabs,
  resolveSlabForUnits,
  computeCommissionAmounts,
  aggregateLineItems,
  computeMonthlyCommission,
};
