const DEFAULT_VAT_PERCENT = 23;

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeVatPercent(value, fallback = DEFAULT_VAT_PERCENT) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) return fallback;
  return n;
}

function priceIncVat(priceExVat, vatPercent) {
  const ex = Number(priceExVat);
  const vat = normalizeVatPercent(vatPercent);
  if (!Number.isFinite(ex)) return 0;
  return roundMoney(ex * (1 + vat / 100));
}

function vatAmount(priceExVat, vatPercent) {
  const ex = Number(priceExVat);
  const vat = normalizeVatPercent(vatPercent);
  if (!Number.isFinite(ex)) return 0;
  return roundMoney(ex * (vat / 100));
}

function isPaClientType(clientType) {
  return String(clientType || '').trim() === 'PA Client';
}

/**
 * Pricing resolution:
 * 1. Client-specific override
 * 2. PA default price (PA Client)
 * 3. Standard default price
 */
function resolveServicePrice({ service, client, clientOverride }) {
  if (!service) {
    const err = new Error('service is required for price resolution');
    err.statusCode = 400;
    throw err;
  }

  const serviceVat = normalizeVatPercent(service.vatPercent);

  if (clientOverride) {
    const vatPercent = normalizeVatPercent(clientOverride.vatPercent, serviceVat);
    const priceExVat = Number(clientOverride.price);
    return {
      catalogServiceId: service.id,
      serviceId: service.serviceId ?? null,
      clientId: client?.id ?? clientOverride.clientId ?? null,
      priceExVat,
      vatPercent,
      vatAmount: vatAmount(priceExVat, vatPercent),
      priceIncVat: priceIncVat(priceExVat, vatPercent),
      source: 'client_override',
      clientType: client?.clientType ?? clientOverride.clientType ?? null,
    };
  }

  const pa = isPaClientType(client?.clientType);
  const priceExVat = pa ? Number(service.paPrice) : Number(service.standardPrice);
  const vatPercent = serviceVat;

  return {
    catalogServiceId: service.id,
    serviceId: service.serviceId ?? null,
    clientId: client?.id ?? null,
    priceExVat,
    vatPercent,
    vatAmount: vatAmount(priceExVat, vatPercent),
    priceIncVat: priceIncVat(priceExVat, vatPercent),
    source: pa ? 'pa_default' : 'standard_default',
    clientType: client?.clientType ?? null,
  };
}

/**
 * Catalog prices are stored ex-VAT. When is_vat_included is true on the service,
 * consumers receive the inc-VAT amount; otherwise the ex-VAT amount.
 */
function resolveDisplayServicePrice(service, resolvedPricing) {
  if (!resolvedPricing) {
    const err = new Error('resolvedPricing is required for display price');
    err.statusCode = 400;
    throw err;
  }
  const amount =
    service?.isVatIncluded === true ? resolvedPricing.priceIncVat : resolvedPricing.priceExVat;
  return roundMoney(amount);
}

function enrichServicePricingFields(service) {
  if (!service) return service;
  const vat = normalizeVatPercent(service.vatPercent);
  return {
    ...service,
    outlay: service.outlay != null ? roundMoney(service.outlay) : 0,
    isCommissionEligible: service.isCommissionEligible !== false,
    standardPriceIncVat: priceIncVat(service.standardPrice, vat),
    paPriceIncVat: priceIncVat(service.paPrice, vat),
    vatPercent: vat,
  };
}

module.exports = {
  DEFAULT_VAT_PERCENT,
  roundMoney,
  normalizeVatPercent,
  priceIncVat,
  vatAmount,
  isPaClientType,
  resolveServicePrice,
  resolveDisplayServicePrice,
  enrichServicePricingFields,
};
