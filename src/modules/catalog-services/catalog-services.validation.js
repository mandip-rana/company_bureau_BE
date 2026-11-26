const { isValidId, normalizeId } = require('../../shared/utils/id.util.js');
const { DEFAULT_VAT_PERCENT, normalizeVatPercent } = require('./service-pricing.util');

function parseMoney(value, fieldName, errors, { required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) errors.push(`${fieldName} is required`);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    errors.push(`${fieldName} must be a non-negative number`);
    return undefined;
  }
  return Math.round(n * 100) / 100;
}

function parseOptionalString(value, maxLen) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function normalizeServiceBody(body, { partial = false } = {}) {
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};
  const out = {};

  const serviceName = src.service_name ?? src.serviceName ?? src.name;
  if (serviceName !== undefined || !partial) {
    if (!serviceName || typeof serviceName !== 'string' || !String(serviceName).trim()) {
      if (!partial) errors.push('service_name is required');
    } else {
      out.serviceName = String(serviceName).trim().slice(0, 500);
    }
  }

  const serviceId =
    src.service_id ?? src.serviceId ?? src.external_service_id ?? src.externalServiceId;
  if (serviceId !== undefined) {
    out.serviceId = parseOptionalString(serviceId, 50);
  }

  if (src.service_code !== undefined || src.serviceCode !== undefined) {
    out.serviceCode = parseOptionalString(src.service_code ?? src.serviceCode, 120);
  }

  if (src.workflow_service_key !== undefined || src.workflowServiceKey !== undefined) {
    out.workflowServiceKey = parseOptionalString(
      src.workflow_service_key ?? src.workflowServiceKey,
      120
    );
  }

  if (src.xero_product_name !== undefined || src.xeroProductName !== undefined) {
    out.xeroProductName = parseOptionalString(src.xero_product_name ?? src.xeroProductName, 500);
  }
  if (src.xero_account_name !== undefined || src.xeroAccountName !== undefined) {
    out.xeroAccountName = parseOptionalString(src.xero_account_name ?? src.xeroAccountName, 500);
  }

  const standardPrice = src.standard_price ?? src.standardPrice;
  if (standardPrice !== undefined || !partial) {
    const parsed = parseMoney(standardPrice, 'standard_price', errors, { required: !partial });
    if (parsed !== undefined) out.standardPrice = parsed;
  }

  const paPrice = src.pa_price ?? src.paPrice;
  if (paPrice !== undefined || !partial) {
    const parsed = parseMoney(paPrice, 'pa_price', errors, { required: !partial });
    if (parsed !== undefined) out.paPrice = parsed;
  }

  const vatPercent = src.vat_percent ?? src.vatPercent ?? src.vat;
  if (vatPercent !== undefined || !partial) {
    const v = normalizeVatPercent(vatPercent ?? DEFAULT_VAT_PERCENT);
    if (vatPercent != null && vatPercent !== '' && (Number(vatPercent) < 0 || Number(vatPercent) > 100)) {
      errors.push('vat_percent must be between 0 and 100');
    } else {
      out.vatPercent = v;
    }
  }

  if (src.is_active !== undefined || src.isActive !== undefined) {
    const raw = src.is_active ?? src.isActive;
    out.isActive = raw === true || String(raw).toLowerCase() === 'true';
  }

  if (src.is_vat_included !== undefined || src.isVatIncluded !== undefined) {
    const raw = src.is_vat_included ?? src.isVatIncluded;
    out.isVatIncluded = raw === true || String(raw).toLowerCase() === 'true';
  }

  const outlay = src.outlay;
  if (outlay !== undefined) {
    const parsed = parseMoney(outlay, 'outlay', errors);
    if (parsed !== undefined) out.outlay = parsed;
  }

  const commissionEligibleRaw =
    src.is_commission_eligible ??
    src.isCommissionEligible ??
    src.is_commision_eligible ??
    src.isCommisionEligible;
  if (commissionEligibleRaw !== undefined) {
    out.isCommissionEligible =
      commissionEligibleRaw === true || String(commissionEligibleRaw).toLowerCase() === 'true';
  }

  return { data: out, errors };
}

function validateCreateService(body) {
  return normalizeServiceBody(body, { partial: false });
}

function validateUpdateService(body) {
  return normalizeServiceBody(body, { partial: true });
}

function validateClientPriceBody(body, { partial = false } = {}) {
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};
  const out = {};

  const clientId = src.client_id ?? src.clientId;
  if (clientId !== undefined || !partial) {
    const cid = normalizeId(clientId);
    if (!cid || !isValidId(cid)) {
      if (!partial) errors.push('client_id is required and must be a valid UUID');
    } else {
      out.clientId = cid;
    }
  }

  const price = src.price;
  if (price !== undefined || !partial) {
    const parsed = parseMoney(price, 'price', errors, { required: !partial });
    if (parsed !== undefined) out.price = parsed;
  }

  if (src.vat_percent !== undefined || src.vatPercent !== undefined || src.vat !== undefined) {
    const raw = src.vat_percent ?? src.vatPercent ?? src.vat;
    if (raw === null || raw === '') {
      out.vatPercent = null;
    } else {
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        errors.push('vat_percent must be between 0 and 100');
      } else {
        out.vatPercent = v;
      }
    }
  }

  if (src.notes !== undefined) {
    out.notes = src.notes == null ? null : String(src.notes).slice(0, 2000);
  }

  return { data: out, errors };
}

function validateResolvePriceQuery(query = {}) {
  const errors = [];
  const catalogServiceId = normalizeId(
    query.catalog_service_id ?? query.catalogServiceId ?? query.id
  );
  const externalServiceId = query.service_id ?? query.serviceId;
  const clientId = normalizeId(query.client_id ?? query.clientId);

  if ((!catalogServiceId || !isValidId(catalogServiceId)) && !externalServiceId) {
    errors.push('id (catalog service UUID) or service_id is required');
  }
  if (!clientId || !isValidId(clientId)) {
    errors.push('client_id is required and must be a valid UUID');
  }

  return { catalogServiceId, externalServiceId, clientId, errors };
}

module.exports = {
  validateCreateService,
  validateUpdateService,
  validateClientPriceBody,
  validateResolvePriceQuery,
};
