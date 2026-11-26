const { isValidId, normalizeId } = require('../../shared/utils/id.util.js');
const {
  normalizeBillingCycleForStorage,
  billingCycleValidationMessage,
} = require('./recurring-billing-cycle.util');

function parseBool(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return undefined;
}

function parseDateOnly(val) {
  if (val === undefined) return undefined;
  if (val === null || val === '') return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ddmmyy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyy) {
    const day = String(ddmmyy[1]).padStart(2, '0');
    const month = String(ddmmyy[2]).padStart(2, '0');
    const year = ddmmyy[3];
    return `${year}-${month}-${day}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseMoney(value, fieldName, errors) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    errors.push(`${fieldName} must be a number`);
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

function normalizeAmlRiskScore(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || String(raw).trim() === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'low') return 'low';
  if (s === 'moderate' || s === 'medium') return 'moderate';
  if (s === 'high') return 'high';
  return null;
}

function normalizeRecurringStatus(raw, isActive) {
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const s = String(raw).trim().toLowerCase();
    if (s === 'active') return 'active';
    if (s === 'cancelled' || s === 'canceled' || s === 'inactive') return 'cancelled';
    if (s === 'pending_setup' || s === 'pending') return 'pending_setup';
    return null;
  }
  if (isActive === true) return 'active';
  if (isActive === false) return 'cancelled';
  return undefined;
}

/**
 * PATCH body for recurring service edit modal (partial update).
 */
function validateUpdateRecurringService(body) {
  const errors = [];
  const src = body && typeof body === 'object' ? body : {};
  const out = {
    recurring: {},
    orderService: {},
    client: {},
  };

  const serviceName =
    src.service_name ?? src.serviceName ?? src.display_service_name ?? src.displayServiceName ?? src.rs_display_name ?? src.rsDisplayName;
  if (serviceName !== undefined) {
    out.recurring.rsDisplayName = parseOptionalString(serviceName, 500);
  }

  const productCode =
    src.product_code ?? src.productCode ?? src.service_product_code ?? src.serviceProductCode;
  if (productCode !== undefined) {
    out.recurring.productCode = parseOptionalString(productCode, 120);
  }

  const entityName = src.entity_name ?? src.entityName;
  if (entityName !== undefined) {
    out.recurring.entityName = parseOptionalString(entityName, 500);
  }

  const billingClientName =
    src.billing_client_name ?? src.billingClientName ?? src.billing_client_company ?? src.billingClientCompany;
  if (billingClientName !== undefined) {
    out.recurring.billingClientName = parseOptionalString(billingClientName, 500);
  }

  const xeroAccountRef =
    src.xero_account_ref ?? src.xeroAccountRef ?? src.customer_xero_account_ref ?? src.customerXeroAccountRef;
  if (xeroAccountRef !== undefined) {
    out.recurring.xeroAccountRef = parseOptionalString(xeroAccountRef, 120);
  }

  const accountManagerUserId = src.account_manager_user_id ?? src.accountManagerUserId ?? src.accountManager?.userId;
  if (accountManagerUserId !== undefined) {
    if (accountManagerUserId === null || accountManagerUserId === '') {
      out.recurring.accountManagerUserId = null;
    } else {
      const uid = normalizeId(accountManagerUserId);
      if (!uid || !isValidId(uid)) {
        errors.push('account_manager_user_id must be a valid user UUID');
      } else {
        out.recurring.accountManagerUserId = uid;
      }
    }
  }

  const isActive = parseBool(src.is_active ?? src.isActive ?? src.isActiveRecurring);
  const status = normalizeRecurringStatus(src.status, isActive);
  if (src.status !== undefined && status === null) {
    errors.push('status must be active, cancelled, or pending_setup');
  } else if (status !== undefined) {
    out.recurring.status = status;
  }

  const billingCycle = normalizeBillingCycleForStorage(src.billing_cycle ?? src.billingCycle);
  if (src.billing_cycle !== undefined || src.billingCycle !== undefined) {
    if (billingCycle === null && src.billing_cycle != null && String(src.billing_cycle).trim() !== '') {
      errors.push(billingCycleValidationMessage());
    } else if (billingCycle !== undefined) {
      out.recurring.billingCycle = billingCycle;
    }
  }

  const unitPrice = parseMoney(src.unit_price ?? src.unitPrice, 'unit_price', errors);
  if (unitPrice !== undefined) out.recurring.unitPrice = unitPrice;

  const accountBalance = parseMoney(src.account_balance ?? src.accountBalance, 'account_balance', errors);
  if (accountBalance !== undefined) out.recurring.accountBalance = accountBalance;

  const dateFields = [
    ['service_commenced_at', 'serviceCommencedAt', 'service_commenced_date', 'serviceCommencedDate'],
    ['last_billed_at', 'lastBilledAt', 'last_billing_date', 'lastBillingDate'],
    ['next_billing_at', 'nextBillingAt', 'next_billing_date', 'nextBillingDate'],
    ['aml_review_due_date', 'amlReviewDueDate', 'aml_review_date', 'amlReviewDate'],
    ['next_annual_return_date', 'nextAnnualReturnDate'],
  ];
  for (const keys of dateFields) {
    let raw;
    for (const k of keys) {
      if (src[k] !== undefined) {
        raw = src[k];
        break;
      }
    }
    if (raw === undefined) continue;
    const parsed = parseDateOnly(raw);
    if (raw != null && String(raw).trim() !== '' && parsed === null) {
      errors.push(`${keys[0]} must be a valid date (YYYY-MM-DD or DD/MM/YYYY)`);
      continue;
    }
    const targetKey = keys[1];
    out.recurring[targetKey] = parsed;
  }

  const amlRisk =
    src.aml_risk_score ??
    src.amlRiskScore ??
    src.aml_rating ??
    src.amlRating ??
    src.risk_level ??
    src.riskLevel;
  if (amlRisk !== undefined) {
    const norm = normalizeAmlRiskScore(amlRisk);
    if (amlRisk != null && String(amlRisk).trim() !== '' && norm === null) {
      errors.push('aml_rating must be Low, Moderate, or High');
    } else {
      out.recurring.amlRiskScore = norm;
    }
  }

  const companySeal = parseBool(
    src.company_seal_in_office ?? src.companySealInOffice ?? src.company_seal_in_office_checkbox
  );
  if (companySeal !== undefined) {
    out.recurring.companySealInOffice = companySeal;
  }

  const relianceLetter = parseBool(src.reliance_letter ?? src.relianceLetter);
  if (relianceLetter !== undefined) {
    out.client.isRelianceLetter = relianceLetter;
  }

  const incorporationDate =
    src.incorporation_date ?? src.incorporationDate ?? src.date_of_incorporation ?? src.dateOfIncorporation;
  if (incorporationDate !== undefined) {
    const parsed = parseDateOnly(incorporationDate);
    if (incorporationDate != null && String(incorporationDate).trim() !== '' && parsed === null) {
      errors.push('incorporation_date must be a valid date (YYYY-MM-DD or DD/MM/YYYY)');
    } else {
      out.orderService.dateOfIncorporation = parsed;
    }
  }

  const companyNo =
    src.company_registration_number ??
    src.companyRegistrationNumber ??
    src.incorporation_number ??
    src.incorporationNumber ??
    src.company_no ??
    src.companyNo;
  if (companyNo !== undefined) {
    out.orderService.companyNo = parseOptionalString(companyNo, 64);
  }

  const hasRecurring = Object.keys(out.recurring).length > 0;
  const hasOrderService = Object.keys(out.orderService).length > 0;
  const hasClient = Object.keys(out.client).length > 0;

  if (!hasRecurring && !hasOrderService && !hasClient) {
    errors.push('No valid fields to update');
  }

  return { data: out, errors, hasRecurring, hasOrderService, hasClient };
}

module.exports = {
  validateUpdateRecurringService,
};
