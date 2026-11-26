const { pool } = require('../../config/database');
const { normalizeId, requireId, parseOptionalId } = require('../../shared/utils/id.util.js');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const orderServiceStageEventRepo = require('../../database/repositories/order-service-stage-event.repository');
const servicePortfolioRepo = require('../../database/repositories/service-portfolio.repository');
const additionalOneOffSnapshotRepo = require('../../database/repositories/additional-one-off-service-snapshot.repository');
const clientRepo = require('../../database/repositories/client.repository');
const { deriveClientTypeFromPaAml } = require('../clients/client-aml-identity.helper');
const {
  isAdditionalOneOffAosServiceKey,
  deriveVoluntaryStrikeOffCosecOrAbbClientLabel,
} = require('../order-form-requests/additional-one-off-aos.util');
const {
  RENEWAL_INVOICE_PENDING_STAGE_KEY,
  applyRenewalInvoicePendingStageVisibility,
  readShowRenewalInvoiceStageFromPortfolioMetadata,
} = require('../order-form-requests/voluntary-strike-off-stage-visibility');
const { recomputeOrderStatusFromServices } = require('./order-service-completion.service');
const taskAutomationService = require('../tasks/task-automation.service');

const VSO_SERVICE_KEY = 'voluntary_strike_off_aos';
const ORDER_REVIEW_STAGE_KEY = 'order_review_voluntary_strike_off_aos';
/** VSO process mapping: Letter of No Objection valid for 90 days from issue date. */
const VSO_LONO_VALIDITY_DAYS = 90;
/** VSO process mapping: newspaper notice valid for 30 days from publication date. */
const VSO_NEWSPAPER_VALIDITY_DAYS = 30;

const VSO_STAGE_AFTER_REVIEW = {
  annualReturnOutstanding: 'on_hold_annual_return_outstanding_voluntary_strike_off_aos',
  taxFilingOutstanding: 'on_hold_awaiting_ab_tax_filings_voluntary_strike_off_aos',
  outstandingCosecFees: 'on_hold_outstanding_cosec_fees_voluntary_strike_off_aos',
  cleared: 'docs_sent_for_signature_voluntary_strike_off_aos',
};

/** Active client services that indicate Annual Compliance (AB package). */
const AB_ANNUAL_COMPLIANCE_SERVICE_KEYS = new Set([
  'annual_registered_office_only',
  'cosec_with_named_secretary',
  'cosec_ro_service',
  'cosec_ro_named_secretary',
  'annual_cosec',
  'uk_annual_cosec',
  'uk_annual_ro_and_cosec',
  'branch_annual_compliance_ro_registered_agent',
  'branch_annual_compliance_registered_agent',
  'registered_office_annual',
  'registered_office_and_agent',
  'registered_office_and_secretary',
  'registered_office_secretary',
]);

const INVOICE_STATUS_REVIEW_LABEL =
  "Confirm that the client's renewal or service invoice requirements have been reviewed and any outstanding financial obligations have been identified.";

function parseShowRenewalInvoiceStageInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw =
    b.show_renewal_invoice_stage ??
    b.showRenewalInvoiceStage ??
    b.renewal_invoice_pending ??
    b.renewalInvoicePending ??
    b.invoice_status_reviewed ??
    b.invoiceStatusReviewed;
  return parseBooleanField(raw, 'show_renewal_invoice_stage');
}

function buildInvoiceStatusReviewSection(portfolioMetadata, stageRows) {
  const showRenewalInvoiceStage = readShowRenewalInvoiceStageFromPortfolioMetadata(portfolioMetadata);
  const renewalStage = Array.isArray(stageRows)
    ? stageRows.find(
        (s) =>
          String(s?.stageKey || '')
            .trim()
            .toLowerCase() === RENEWAL_INVOICE_PENDING_STAGE_KEY
      )
    : null;
  return {
    label: 'Invoice Status Reviewed',
    description: INVOICE_STATUS_REVIEW_LABEL,
    show_renewal_invoice_stage: showRenewalInvoiceStage,
    renewal_invoice_stage_key: RENEWAL_INVOICE_PENDING_STAGE_KEY,
    renewal_invoice_stage_shown: renewalStage ? renewalStage.isShown !== false : null,
    renewal_invoice_stage_status: renewalStage?.status ?? null,
  };
}

function parseBooleanField(raw, fieldName) {
  if (raw === true || raw === false) return raw;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    const err = new Error(`${fieldName} is required (boolean true or false)`);
    err.statusCode = 400;
    throw err;
  }
  const s = String(raw).trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(s)) return true;
  if (['false', '0', 'no', 'n'].includes(s)) return false;
  const err = new Error(`${fieldName} must be a boolean`);
  err.statusCode = 400;
  throw err;
}

function startOfUtcDay(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseArdInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const raw = b.ard ?? b.annual_return_date ?? b.annualReturnDate;
  if (raw == null || String(raw).trim() === '') return null;
  return servicePortfolioRepo.normalizeArdDateInput(raw);
}

function parseDateFromBody(body, keys) {
  const b = body && typeof body === 'object' ? body : {};
  for (const key of keys) {
    const raw = b[key];
    if (raw == null || String(raw).trim() === '') continue;
    const normalized = servicePortfolioRepo.normalizeArdDateInput(raw);
    if (normalized) return normalized;
  }
  return null;
}

function parseLonoIssueDateInput(body) {
  return parseDateFromBody(body, [
    'lono_date',
    'lonoDate',
    'date_of_issue',
    'dateOfIssue',
    'date_of_issue_of_lono',
    'dateOfIssueOfLono',
  ]);
}

function parseNewspaperDateInput(body) {
  return parseDateFromBody(body, [
    'newspaper_ad_date',
    'newspaperAdDate',
    'newspaper_date',
    'newspaperDate',
  ]);
}

function formatVsoPortfolioDateSaveResponse({ order, orderService, portfolio, dateField }) {
  const lonoDate = portfolio.lonoDate ?? null;
  const newspaperAdDate = portfolio.newspaperAdDate ?? null;
  const lonoValidUntil = lonoDate
    ? servicePortfolioRepo.addDaysToIsoDate(lonoDate, VSO_LONO_VALIDITY_DAYS)
    : null;
  const newspaperValidUntil = newspaperAdDate
    ? servicePortfolioRepo.addDaysToIsoDate(newspaperAdDate, VSO_NEWSPAPER_VALIDITY_DAYS)
    : null;

  return {
    order_id: normalizeId(order.id),
    order_code: order.orderCode ?? null,
    service_id: normalizeId(orderService.id),
    service_key: orderService.serviceKey ?? null,
    portfolio_id: portfolio.id,
    lono_date: lonoDate,
    lono_valid_until: lonoValidUntil,
    lono_validity_days: VSO_LONO_VALIDITY_DAYS,
    newspaper_ad_date: newspaperAdDate,
    newspaper_valid_until: newspaperValidUntil,
    newspaper_validity_days: VSO_NEWSPAPER_VALIDITY_DAYS,
    saved_field: dateField,
  };
}

function isAnnualComplianceServiceKey(serviceKey) {
  const key = String(serviceKey || '').trim().toLowerCase();
  if (!key) return false;
  if (AB_ANNUAL_COMPLIANCE_SERVICE_KEYS.has(key)) return true;
  return /annual|compliance|cosec|registered_office|secretary/.test(key);
}

function isTaxFilingServiceKey(serviceKey) {
  const key = String(serviceKey || '').trim().toLowerCase();
  if (!key || key.endsWith('_aos')) return false;
  return (
    key.includes('tax') &&
    (key.includes('filing') || key.includes('registration') || key.includes('annual'))
  );
}

function computeAnnualReturnSuggestion(ardRaw) {
  const ard = servicePortfolioRepo.normalizeArdDateInput(ardRaw);
  if (!ard) {
    return {
      hasArd: false,
      ard: null,
      status: 'missing',
      message: 'Enter Annual Return Date (ARD) to see system guidance',
      potentiallyOutstanding: null,
      daysUntilDue: null,
      daysOverdue: null,
    };
  }

  const ardDate = startOfUtcDay(new Date(`${ard}T00:00:00.000Z`));
  const today = startOfUtcDay(new Date());
  const diffDays = Math.round((ardDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));

  if (diffDays > 0) {
    return {
      hasArd: true,
      ard,
      status: 'due_soon',
      message: `AR due in ${diffDays} day${diffDays === 1 ? '' : 's'}`,
      potentiallyOutstanding: false,
      daysUntilDue: diffDays,
      daysOverdue: 0,
    };
  }
  if (diffDays === 0) {
    return {
      hasArd: true,
      ard,
      status: 'due_today',
      message: 'AR due today',
      potentiallyOutstanding: true,
      daysUntilDue: 0,
      daysOverdue: 0,
    };
  }

  const overdue = Math.abs(diffDays);
  return {
    hasArd: true,
    ard,
    status: 'potentially_outstanding',
    message: `Potentially outstanding — AR overdue by ${overdue} day${overdue === 1 ? '' : 's'}`,
    potentiallyOutstanding: true,
    daysUntilDue: 0,
    daysOverdue: overdue,
  };
}

async function assertVoluntaryStrikeOffOrderService(client, orderId, serviceId) {
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const order = await orderRepo.findById(client, oid);
  if (!order) {
    const err = new Error('Order not found');
    err.statusCode = 404;
    throw err;
  }
  const orderService = await orderServiceRepo.findById(client, sid);
  if (!orderService || normalizeId(orderService.orderId) !== oid) {
    const err = new Error('Order service not found for this order');
    err.statusCode = 404;
    throw err;
  }
  if (orderService.isActive === false) {
    const err = new Error('Order service is not active');
    err.statusCode = 404;
    throw err;
  }
  const st = String(orderService.serviceType || '').trim().toLowerCase();
  if (st !== 'one_off') {
    const err = new Error('This endpoint is only for one-off order services');
    err.statusCode = 400;
    throw err;
  }
  const serviceKey = String(orderService.serviceKey || '').trim().toLowerCase();
  if (!isAdditionalOneOffAosServiceKey(serviceKey) || serviceKey !== VSO_SERVICE_KEY) {
    const err = new Error('This endpoint is only for Voluntary Strike Off (voluntary_strike_off_aos)');
    err.statusCode = 400;
    throw err;
  }
  return { order, orderService };
}

async function listActiveClientServiceKeys(client, clientId, excludeOrderServiceId = null) {
  const cid = normalizeId(clientId);
  if (!cid) return [];
  const res = await client.query(
    `SELECT os.service_key, os.service_type, os.status, rs.status AS recurring_status
       FROM public.order_services os
       INNER JOIN public.orders o ON o.id = os.order_id
       LEFT JOIN public.recurring_services rs ON rs.order_service_id = os.id
      WHERE o.client_id = $1::uuid
        AND os.is_active IS NOT DISTINCT FROM true
        AND os.status NOT IN ('cancelled', 'completed')
        AND ($2::uuid IS NULL OR os.id <> $2::uuid)`,
    [cid, parseOptionalId(excludeOrderServiceId)]
  );
  return (res.rows || []).filter((row) => {
    const recurring = row.recurring_status != null ? String(row.recurring_status).toLowerCase() : null;
    if (recurring && recurring !== 'active' && recurring !== 'pending') return false;
    return true;
  });
}

async function derivePaClientFlag(client, clientId, snapshotMeta, excludeOrderServiceId) {
  if (snapshotMeta?.is_pa_client === true) {
    return { value: true, source: 'order_form_snapshot' };
  }
  const fromPaAml = deriveClientTypeFromPaAml(null, snapshotMeta);
  if (fromPaAml?.clientType === 'PA Client') {
    return { value: true, source: 'order_form_pa_aml' };
  }
  const clientRow = await clientRepo.findById(client, clientId);
  if (clientRow?.clientType === 'PA Client') {
    return { value: true, source: 'client_record' };
  }

  const snapRes = await client.query(
    `SELECT aos.meta_json
       FROM public.additional_one_off_service_snapshots aos
       INNER JOIN public.order_services os ON os.id = aos.order_service_id
       INNER JOIN public.orders o ON o.id = os.order_id
      WHERE o.client_id = $1::uuid
        AND ($2::uuid IS NULL OR os.id <> $2::uuid)
      LIMIT 30`,
    [normalizeId(clientId), parseOptionalId(excludeOrderServiceId)]
  );
  for (const row of snapRes.rows || []) {
    const meta = row.meta_json && typeof row.meta_json === 'object' ? row.meta_json : {};
    if (meta.is_pa_client === true) return { value: true, source: 'other_order_service' };
    const pa = deriveClientTypeFromPaAml(null, meta);
    if (pa?.clientType === 'PA Client') return { value: true, source: 'other_order_service' };
  }

  return { value: false, source: 'system' };
}

async function deriveAbClientFlag(client, clientId, excludeOrderServiceId) {
  const rows = await listActiveClientServiceKeys(client, clientId, excludeOrderServiceId);
  let hasAnnualCompliance = false;
  let hasTaxFiling = false;
  const matchedServices = [];

  for (const row of rows) {
    const key = row.service_key;
    if (isAnnualComplianceServiceKey(key)) {
      hasAnnualCompliance = true;
      matchedServices.push({ serviceKey: key, category: 'annual_compliance' });
    }
    if (isTaxFilingServiceKey(key)) {
      hasTaxFiling = true;
      matchedServices.push({ serviceKey: key, category: 'tax_filing' });
    }
  }

  return {
    value: hasAnnualCompliance && hasTaxFiling,
    source: 'active_client_services',
    matchedServices,
    hasAnnualCompliance,
    hasTaxFiling,
  };
}

function buildReviewObjectFromMetadata(portfolioMetadata) {
  const meta = portfolioMetadata && typeof portfolioMetadata === 'object' ? portfolioMetadata : {};
  const review = meta.order_review && typeof meta.order_review === 'object' ? meta.order_review : null;
  if (!review) return null;
  return {
    isAbClient: review.isAbClient ?? review.is_ab_client ?? null,
    isPaClient: review.isPaClient ?? review.is_pa_client ?? null,
    cosecOrAbbClient: review.cosecOrAbbClient ?? review.cosec_or_abb_client ?? null,
    annualReturnOutstanding:
      review.annualReturnOutstanding ?? review.annual_return_outstanding ?? null,
    taxFilingOutstanding: review.taxFilingOutstanding ?? review.tax_filing_outstanding ?? null,
    outstandingCosecFees: review.outstandingCosecFees ?? review.outstanding_cosec_fees ?? null,
    completedAt: review.completedAt ?? review.completed_at ?? null,
    completedByUserId: review.completedByUserId ?? review.completed_by_user_id ?? null,
  };
}

function buildAnnualReturnReviewSection(portfolio, portfolioMetadata) {
  const meta = portfolioMetadata && typeof portfolioMetadata === 'object' ? portfolioMetadata : {};
  const arReview =
    meta.annual_return_review && typeof meta.annual_return_review === 'object'
      ? meta.annual_return_review
      : {};
  const suggestion = computeAnnualReturnSuggestion(portfolio?.ard);
  const manualOutstanding =
    arReview.annualReturnOutstanding ?? arReview.annual_return_outstanding ?? null;

  return {
    ard: portfolio?.ard ?? null,
    ard_deadline: portfolio?.ardDeadline ?? null,
    late_flag: portfolio?.lateFlag === true,
    suggestion,
    annualReturnOutstanding: manualOutstanding,
    manualStatus:
      manualOutstanding === true
        ? 'outstanding'
        : manualOutstanding === false
          ? 'cleared'
          : null,
    updatedAt: arReview.updatedAt ?? arReview.updated_at ?? null,
    updatedByUserId: arReview.updatedByUserId ?? arReview.updated_by_user_id ?? null,
  };
}

function formatReviewApiResponse({
  order,
  orderService,
  portfolio,
  paClient,
  abClient,
  savedReview,
  annualReturn,
  activeStage,
  invoiceStatusReview,
}) {
  const isAb = abClient.value === true;
  const lonoDate = portfolio?.lonoDate ?? null;
  const newspaperAdDate = portfolio?.newspaperAdDate ?? null;
  return {
    order_id: normalizeId(order.id),
    order_code: order.orderCode ?? null,
    service_id: normalizeId(orderService.id),
    service_key: orderService.serviceKey ?? VSO_SERVICE_KEY,
    portfolio_id: portfolio?.id ?? null,
    portfolio_dates: {
      lono_date: lonoDate,
      lono_valid_until: lonoDate
        ? servicePortfolioRepo.addDaysToIsoDate(lonoDate, VSO_LONO_VALIDITY_DAYS)
        : null,
      lono_validity_days: VSO_LONO_VALIDITY_DAYS,
      newspaper_ad_date: newspaperAdDate,
      newspaper_valid_until: newspaperAdDate
        ? servicePortfolioRepo.addDaysToIsoDate(newspaperAdDate, VSO_NEWSPAPER_VALIDITY_DAYS)
        : null,
      newspaper_validity_days: VSO_NEWSPAPER_VALIDITY_DAYS,
    },
    portfolio_intake: {
      trading_status: portfolio?.tradingStatus ?? null,
      has_registered_business_names: portfolio?.hasRegisteredBusinessNames ?? null,
      is_pa_client: portfolio?.isPaClient ?? null,
      is_ab_client: portfolio?.isAbClient ?? null,
      cosec_or_abb_client: portfolio?.cosecOrAbbClient ?? null,
      annual_return_outstanding: portfolio?.annualReturnOutstanding ?? null,
      company_name: portfolio?.companyName ?? null,
      company_number: portfolio?.companyNumber ?? null,
      pps_ipn_value: portfolio?.ppsIpnValue ?? null,
      accounts_value: portfolio?.accountsValue ?? null,
      notes: portfolio?.notes ?? null,
      ...(portfolio?.portfolioMetadata?.vso_intake &&
      typeof portfolio.portfolioMetadata.vso_intake === 'object'
        ? portfolio.portfolioMetadata.vso_intake
        : {}),
    },
    current_stage_key: activeStage?.stageKey ?? portfolio?.currentStage ?? null,
    current_stage_name: activeStage?.stageName ?? null,
    review_checklist: {
      isPaClient: { value: paClient.value, source: paClient.source },
      isAbClient: {
        value: abClient.value,
        source: abClient.source,
        hasAnnualCompliance: abClient.hasAnnualCompliance === true,
        hasTaxFiling: abClient.hasTaxFiling === true,
        matchedServices: abClient.matchedServices || [],
      },
      annualReturn,
      taxFiling: {
        visible: isAb,
        taxFilingOutstanding: savedReview?.taxFilingOutstanding ?? null,
      },
      outstandingCosecFees: savedReview?.outstandingCosecFees ?? null,
      invoiceStatusReview: invoiceStatusReview ?? null,
    },
    invoice_status_review: invoiceStatusReview ?? null,
    saved_review: savedReview,
    review_payload_template: {
      isAbClient: abClient.value === true,
      isPaClient: paClient.value === true,
      annualReturnOutstanding: annualReturn.annualReturnOutstanding ?? false,
      taxFilingOutstanding: isAb ? (savedReview?.taxFilingOutstanding ?? false) : false,
      outstandingCosecFees: savedReview?.outstandingCosecFees ?? false,
    },
    can_complete_review: activeStage?.stageKey !== 'job_completed_voluntary_strike_off_aos',
  };
}

async function saveVoluntaryStrikeOffLonoDate(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertVoluntaryStrikeOffOrderService(
      client,
      orderId,
      serviceId
    );

    const lonoDate = parseLonoIssueDateInput(body);
    if (!lonoDate) {
      const err = new Error(
        'lono_date is required (use YYYY-MM-DD — Date of Issue of Letter of No Objection)'
      );
      err.statusCode = 400;
      throw err;
    }

    const existing = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const lonoValidUntil = servicePortfolioRepo.addDaysToIsoDate(lonoDate, VSO_LONO_VALIDITY_DAYS);
    const portfolio = await servicePortfolioRepo.updateVsoPortfolioDateColumnByOrderServiceId(
      client,
      serviceId,
      {
        column: 'lono_date',
        dateRaw: lonoDate,
        metadataPatch: {
          lono_valid_until: lonoValidUntil,
          lono_validity_days: VSO_LONO_VALIDITY_DAYS,
        },
        opts: {
          activityType: 'vso_lono_date_saved',
          activityNote: 'Date of Issue of Letter of No Objection recorded',
          activityMetadata: {
            lonoDate,
            lonoValidUntil,
            validityDays: VSO_LONO_VALIDITY_DAYS,
          },
          activityByUserId: performedByUserId ?? null,
        },
      }
    );
    if (!portfolio) {
      const err = new Error('Failed to save LONO date for this order service');
      err.statusCode = 500;
      throw err;
    }

    await client.query('COMMIT');
    return formatVsoPortfolioDateSaveResponse({
      order,
      orderService,
      portfolio,
      dateField: 'lono_date',
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function saveVoluntaryStrikeOffNewspaperDate(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertVoluntaryStrikeOffOrderService(
      client,
      orderId,
      serviceId
    );

    const newspaperDate = parseNewspaperDateInput(body);
    if (!newspaperDate) {
      const err = new Error(
        'newspaper_ad_date is required (use YYYY-MM-DD — newspaper publication date)'
      );
      err.statusCode = 400;
      throw err;
    }

    const existing = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!existing) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const newspaperValidUntil = servicePortfolioRepo.addDaysToIsoDate(
      newspaperDate,
      VSO_NEWSPAPER_VALIDITY_DAYS
    );
    const portfolio = await servicePortfolioRepo.updateVsoPortfolioDateColumnByOrderServiceId(
      client,
      serviceId,
      {
        column: 'newspaper_ad_date',
        dateRaw: newspaperDate,
        metadataPatch: {
          newspaper_valid_until: newspaperValidUntil,
          newspaper_validity_days: VSO_NEWSPAPER_VALIDITY_DAYS,
        },
        opts: {
          activityType: 'vso_newspaper_date_saved',
          activityNote: 'Newspaper publication date recorded',
          activityMetadata: {
            newspaperAdDate: newspaperDate,
            newspaperValidUntil,
            validityDays: VSO_NEWSPAPER_VALIDITY_DAYS,
          },
          activityByUserId: performedByUserId ?? null,
        },
      }
    );
    if (!portfolio) {
      const err = new Error('Failed to save newspaper date for this order service');
      err.statusCode = 500;
      throw err;
    }

    await client.query('COMMIT');
    return formatVsoPortfolioDateSaveResponse({
      order,
      orderService,
      portfolio,
      dateField: 'newspaper_ad_date',
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getVoluntaryStrikeOffOrderReview(orderId, serviceId) {
  const client = await pool.connect();
  try {
    const { order, orderService } = await assertVoluntaryStrikeOffOrderService(
      client,
      orderId,
      serviceId
    );
    const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!portfolio) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const snapshot = await additionalOneOffSnapshotRepo.findByOrderServiceId(client, serviceId);
    const snapshotMeta =
      snapshot?.metaJson && typeof snapshot.metaJson === 'object' ? snapshot.metaJson : {};

    const clientId = order.clientId ?? portfolio.clientId;
    const [paClient, abClient, activeStage, stageRows] = await Promise.all([
      derivePaClientFlag(client, clientId, snapshotMeta, serviceId),
      deriveAbClientFlag(client, clientId, serviceId),
      orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId),
      orderServiceStageRepo.listByOrderServiceId(client, serviceId),
    ]);

    const portfolioMetadata = portfolio.portfolioMetadata || {};
    const savedReview = buildReviewObjectFromMetadata(portfolioMetadata);
    const annualReturn = buildAnnualReturnReviewSection(portfolio, portfolioMetadata);
    const invoiceStatusReview = buildInvoiceStatusReviewSection(portfolioMetadata, stageRows);

    return formatReviewApiResponse({
      order,
      orderService,
      portfolio,
      paClient,
      abClient,
      savedReview,
      annualReturn,
      activeStage,
      invoiceStatusReview,
    });
  } finally {
    client.release();
  }
}

/**
 * Activates order_review when pending/skipped.
 * No-op when order_review is already active or completed.
 */
async function activateVsoOrderReviewStageIfNeeded(client, serviceId, performedByUserId) {
  const orderReviewStage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
    client,
    serviceId,
    ORDER_REVIEW_STAGE_KEY
  );
  if (!orderReviewStage) {
    return { activated: false, stage: null, skipReason: 'stage_not_found' };
  }

  const status = String(orderReviewStage.status || '').trim().toLowerCase();
  if (status === 'active' || status === 'completed') {
    return { activated: false, stage: orderReviewStage, skipReason: status };
  }
  if (status !== 'pending' && status !== 'skipped') {
    return { activated: false, stage: orderReviewStage, skipReason: status || 'unsupported' };
  }

  const previousActive = await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId);

  await orderServiceStageRepo.demoteOtherActiveStages(client, serviceId, orderReviewStage.id, {
    demoteActiveTo: 'completed',
    completedBy: performedByUserId ?? null,
  });

  let activated = orderReviewStage;
  if (status === 'pending') {
    activated = await orderServiceStageRepo.markActive(client, orderReviewStage.id);
  } else {
    await orderServiceStageRepo.markPending(client, orderReviewStage.id);
    activated = await orderServiceStageRepo.markActive(client, orderReviewStage.id);
  }

  if (activated?.sequenceNo != null) {
    await orderServiceStageRepo.completePendingStagesBeforeSequence(
      client,
      serviceId,
      activated.sequenceNo,
      performedByUserId ?? null
    );
  }

  await orderServiceRepo.updateCurrentStage(client, serviceId, activated.id);
  await orderServiceRepo.updateStatus(client, serviceId, 'active');

  await orderServiceStageEventRepo.create(client, {
    orderServiceId: serviceId,
    fromStageId: previousActive?.id ?? null,
    toStageId: activated.id,
    action: 'set_active',
    note: 'Order review stage activated',
    metadata: { source: 'vso_order_review_complete' },
    performedByUserId: performedByUserId ?? null,
  });

  const service = await orderServiceRepo.findById(client, serviceId);
  if (service?.orderId) {
    await recomputeOrderStatusFromServices(client, service.orderId, {
      performedByUserId: performedByUserId ?? null,
    });
  }

  await servicePortfolioRepo.syncCurrentStageByOrderServiceId(client, serviceId, ORDER_REVIEW_STAGE_KEY);

  return {
    activated: true,
    stage: activated,
    activatedStageId: activated?.id ?? null,
    skipReason: null,
  };
}

async function confirmVoluntaryStrikeOffInvoiceStatusReview(
  orderId,
  serviceId,
  body,
  performedByUserId
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertVoluntaryStrikeOffOrderService(
      client,
      orderId,
      serviceId
    );

    const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!portfolio) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const showRenewalInvoiceStage = parseShowRenewalInvoiceStageInput(body);
    const renewalStage = await orderServiceStageRepo.findByOrderServiceIdAndStageKey(
      client,
      serviceId,
      RENEWAL_INVOICE_PENDING_STAGE_KEY
    );
    if (!renewalStage) {
      const err = new Error(
        `Workflow stage not found: ${RENEWAL_INVOICE_PENDING_STAGE_KEY}. Add it to the VSO template first.`
      );
      err.statusCode = 404;
      throw err;
    }

    await applyRenewalInvoicePendingStageVisibility(client, serviceId, showRenewalInvoiceStage);

    const reviewedAt = new Date().toISOString();
    const updatedPortfolio = await servicePortfolioRepo.mergePortfolioMetadataByOrderServiceId(
      client,
      serviceId,
      {
        invoice_status_review: {
          reviewed: true,
          show_renewal_invoice_stage: showRenewalInvoiceStage,
          label: 'Invoice Status Reviewed',
          description: INVOICE_STATUS_REVIEW_LABEL,
          reviewed_at: reviewedAt,
          reviewed_by_user_id: parseOptionalId(performedByUserId),
        },
      },
      {
        activityType: 'vso_invoice_status_review_confirmed',
        activityNote: showRenewalInvoiceStage
          ? 'Invoice status reviewed — Renewal Invoice (PA Invoice Pending) stage shown'
          : 'Invoice status reviewed — Renewal Invoice (PA Invoice Pending) stage hidden',
        activityByUserId: performedByUserId ?? null,
        activityMetadata: {
          show_renewal_invoice_stage: showRenewalInvoiceStage,
          stage_key: RENEWAL_INVOICE_PENDING_STAGE_KEY,
        },
      }
    );

    await client.query('COMMIT');

    const stageRows = await orderServiceStageRepo.listByOrderServiceId(client, serviceId);
    const renewalAfter = stageRows.find(
      (s) =>
        String(s?.stageKey || '')
          .trim()
          .toLowerCase() === RENEWAL_INVOICE_PENDING_STAGE_KEY
    );

    return {
      order_id: normalizeId(order.id),
      order_code: order.orderCode ?? null,
      service_id: normalizeId(orderService.id),
      service_key: orderService.serviceKey ?? VSO_SERVICE_KEY,
      portfolio_id: updatedPortfolio?.id ?? portfolio.id,
      invoice_status_review: buildInvoiceStatusReviewSection(
        updatedPortfolio?.portfolioMetadata ?? portfolio.portfolioMetadata,
        stageRows
      ),
      show_renewal_invoice_stage: showRenewalInvoiceStage,
      renewal_invoice_stage: renewalAfter
        ? {
            stage_id: renewalAfter.id,
            stage_key: renewalAfter.stageKey,
            stage_name: renewalAfter.stageName,
            status: renewalAfter.status,
            is_shown: renewalAfter.isShown !== false,
          }
        : null,
      stages_shown: showRenewalInvoiceStage ? [RENEWAL_INVOICE_PENDING_STAGE_KEY] : [],
      stages_hidden: showRenewalInvoiceStage ? [] : [RENEWAL_INVOICE_PENDING_STAGE_KEY],
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function updateVoluntaryStrikeOffAnnualReturnReview(
  orderId,
  serviceId,
  body,
  performedByUserId
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await assertVoluntaryStrikeOffOrderService(client, orderId, serviceId);

    const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!portfolio) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const b = body && typeof body === 'object' ? body : {};
    const hasOutstandingField =
      Object.prototype.hasOwnProperty.call(b, 'annualReturnOutstanding') ||
      Object.prototype.hasOwnProperty.call(b, 'annual_return_outstanding');
    const hasArdField =
      Object.prototype.hasOwnProperty.call(b, 'ard') ||
      Object.prototype.hasOwnProperty.call(b, 'annual_return_date') ||
      Object.prototype.hasOwnProperty.call(b, 'annualReturnDate');

    if (!hasOutstandingField && !hasArdField) {
      const err = new Error('Provide ard and/or annualReturnOutstanding');
      err.statusCode = 400;
      throw err;
    }

    let updatedPortfolio = portfolio;
    if (hasArdField) {
      const ard = parseArdInput(b);
      if (!ard) {
        const err = new Error('ard must be a valid date (YYYY-MM-DD)');
        err.statusCode = 400;
        throw err;
      }
      updatedPortfolio = await servicePortfolioRepo.updateArdByOrderServiceId(client, serviceId, ard, {
        ardSyncSource: 'vso_annual_return_review',
        activityByUserId: performedByUserId ?? null,
      });
      if (!updatedPortfolio) {
        const err = new Error('Failed to save ARD');
        err.statusCode = 500;
        throw err;
      }
    }

    let annualReturnOutstanding = null;
    if (hasOutstandingField) {
      annualReturnOutstanding = parseBooleanField(
        b.annualReturnOutstanding ?? b.annual_return_outstanding,
        'annualReturnOutstanding'
      );
    }

    if (hasOutstandingField || hasArdField) {
      const annualReturnReviewPatch = {
        annual_return_review: {
          ...(annualReturnOutstanding !== null ? { annualReturnOutstanding } : {}),
          updatedAt: new Date().toISOString(),
          updatedByUserId: parseOptionalId(performedByUserId),
        },
      };

      updatedPortfolio = await servicePortfolioRepo.mergePortfolioMetadataByOrderServiceId(
        client,
        serviceId,
        annualReturnReviewPatch,
        {
          activityType: 'vso_annual_return_review_updated',
          activityNote:
            annualReturnOutstanding === true
              ? 'Annual return marked outstanding'
              : annualReturnOutstanding === false
                ? 'Annual return marked cleared'
                : 'Annual return review updated',
          activityByUserId: performedByUserId ?? null,
        }
      );

      if (typeof annualReturnOutstanding === 'boolean') {
        updatedPortfolio =
          (await servicePortfolioRepo.updateVoluntaryStrikeOffReviewColumnsByOrderServiceId(
            client,
            serviceId,
            { annualReturnOutstanding }
          )) || updatedPortfolio;
      }
    }

    await client.query('COMMIT');

    const suggestion = computeAnnualReturnSuggestion(updatedPortfolio.ard);
    return {
      order_id: normalizeId(orderId),
      service_id: normalizeId(serviceId),
      portfolio_id: updatedPortfolio.id,
      ard: updatedPortfolio.ard,
      ard_deadline: updatedPortfolio.ardDeadline,
      late_flag: updatedPortfolio.lateFlag === true,
      suggestion,
      annualReturnOutstanding:
        annualReturnOutstanding ??
        updatedPortfolio.portfolioMetadata?.annual_return_review?.annualReturnOutstanding ??
        null,
      manualStatus:
        annualReturnOutstanding === true
          ? 'outstanding'
          : annualReturnOutstanding === false
            ? 'cleared'
            : null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function resolveVsoNextStageKeyAfterReview(review) {
  if (review.annualReturnOutstanding === true) {
    return VSO_STAGE_AFTER_REVIEW.annualReturnOutstanding;
  }
  if (review.isAbClient === true && review.taxFilingOutstanding === true) {
    return VSO_STAGE_AFTER_REVIEW.taxFilingOutstanding;
  }
  if (review.outstandingCosecFees === true) {
    return VSO_STAGE_AFTER_REVIEW.outstandingCosecFees;
  }
  return VSO_STAGE_AFTER_REVIEW.cleared;
}

function parseReviewCompletePayload(body) {
  const b = body && typeof body === 'object' ? body : {};
  const review = {
    isAbClient: parseBooleanField(b.isAbClient ?? b.is_ab_client, 'isAbClient'),
    isPaClient: parseBooleanField(b.isPaClient ?? b.is_pa_client, 'isPaClient'),
    annualReturnOutstanding: parseBooleanField(
      b.annualReturnOutstanding ?? b.annual_return_outstanding,
      'annualReturnOutstanding'
    ),
    taxFilingOutstanding: parseBooleanField(
      b.taxFilingOutstanding ?? b.tax_filing_outstanding,
      'taxFilingOutstanding'
    ),
    outstandingCosecFees: parseBooleanField(
      b.outstandingCosecFees ?? b.outstanding_cosec_fees,
      'outstandingCosecFees'
    ),
  };
  if (!review.isAbClient) {
    review.taxFilingOutstanding = false;
  }
  return review;
}

function resolveVsoConditionalStageVisibility(review) {
  const show = [ORDER_REVIEW_STAGE_KEY];
  const hide = [];

  if (review.annualReturnOutstanding) {
    show.push(VSO_STAGE_AFTER_REVIEW.annualReturnOutstanding);
  } else {
    hide.push(VSO_STAGE_AFTER_REVIEW.annualReturnOutstanding);
  }

  if (review.isAbClient && review.taxFilingOutstanding) {
    show.push(VSO_STAGE_AFTER_REVIEW.taxFilingOutstanding);
  } else {
    hide.push(VSO_STAGE_AFTER_REVIEW.taxFilingOutstanding);
  }

  if (review.outstandingCosecFees) {
    show.push(VSO_STAGE_AFTER_REVIEW.outstandingCosecFees);
  } else {
    hide.push(VSO_STAGE_AFTER_REVIEW.outstandingCosecFees);
  }

  const showKeys = [...new Set(show.filter(Boolean))];
  const hideKeys = [...new Set(hide.filter((k) => k && !showKeys.includes(k)))];
  return { showKeys, hideKeys };
}

async function applyVsoReviewConditionalStageVisibility(client, serviceId, review) {
  const { showKeys, hideKeys } = resolveVsoConditionalStageVisibility(review);
  if (hideKeys.length) {
    await orderServiceStageRepo.setIsShownFalseForStageKeys(client, serviceId, hideKeys);
  }
  if (showKeys.length) {
    await orderServiceStageRepo.setIsShownTrueForStageKeys(client, serviceId, showKeys);
  }
  return { showKeys, hideKeys };
}

async function completeVoluntaryStrikeOffOrderReview(orderId, serviceId, body, performedByUserId) {
  const client = await pool.connect();
  let automationPayload = null;
  try {
    await client.query('BEGIN');
    const { order, orderService } = await assertVoluntaryStrikeOffOrderService(
      client,
      orderId,
      serviceId
    );

    const portfolio = await servicePortfolioRepo.findByOrderServiceId(client, serviceId);
    if (!portfolio) {
      const err = new Error('Service portfolio not found for this order service');
      err.statusCode = 404;
      throw err;
    }

    const review = parseReviewCompletePayload(body);
    const suggestedNextStageKey = resolveVsoNextStageKeyAfterReview(review);
    const cosecOrAbbClient = deriveVoluntaryStrikeOffCosecOrAbbClientLabel(
      review.isPaClient,
      review.isAbClient
    );

    const reviewRecord = {
      ...review,
      cosecOrAbbClient,
      cosec_or_abb_client: cosecOrAbbClient,
      completedAt: new Date().toISOString(),
      completedByUserId: parseOptionalId(performedByUserId),
      suggestedNextStageKey,
    };

    const existingVsoIntake =
      portfolio.portfolioMetadata?.vso_intake &&
      typeof portfolio.portfolioMetadata.vso_intake === 'object'
        ? portfolio.portfolioMetadata.vso_intake
        : {};

    await servicePortfolioRepo.mergePortfolioMetadataByOrderServiceId(
      client,
      serviceId,
      {
        order_review: reviewRecord,
        is_ab_client: review.isAbClient,
        is_pa_client: review.isPaClient,
        cosec_or_abb_client: cosecOrAbbClient,
        annual_return_outstanding: review.annualReturnOutstanding,
        tax_filing_outstanding: review.taxFilingOutstanding,
        outstanding_cosec_fees: review.outstandingCosecFees,
        vso_intake: {
          ...existingVsoIntake,
          is_pa_client: review.isPaClient,
          is_ab_client: review.isAbClient,
          cosec_or_abb_client: cosecOrAbbClient,
        },
      },
      {
        activityType: 'vso_order_review_completed',
        activityNote: 'Order review checklist submitted',
        activityByUserId: performedByUserId ?? null,
        activityMetadata: { review: reviewRecord, suggestedNextStageKey },
      }
    );

    await servicePortfolioRepo.updateVoluntaryStrikeOffReviewColumnsByOrderServiceId(client, serviceId, {
      isPaClient: review.isPaClient,
      isAbClient: review.isAbClient,
      cosecOrAbbClient,
      annualReturnOutstanding: review.annualReturnOutstanding,
      taxFilingOutstanding: review.taxFilingOutstanding,
      outstandingCosecFees: review.outstandingCosecFees,
    });

    const visibility = await applyVsoReviewConditionalStageVisibility(client, serviceId, review);

    const activation = await activateVsoOrderReviewStageIfNeeded(
      client,
      serviceId,
      performedByUserId
    );

    const activeStage =
      activation.stage ||
      (await orderServiceStageRepo.findActiveByOrderServiceId(client, serviceId));

    await client.query('COMMIT');

    if (activation.activated && activation.activatedStageId) {
      automationPayload = {
        orderServiceId: normalizeId(serviceId),
        orderServiceStageId: activation.activatedStageId,
        performedByUserId: performedByUserId ?? null,
      };
      taskAutomationService.scheduleStageChangeAutomation(automationPayload);
    }

    return {
      order_id: normalizeId(orderId),
      order_code: order.orderCode ?? null,
      service_id: normalizeId(serviceId),
      service_key: orderService.serviceKey ?? VSO_SERVICE_KEY,
      review: reviewRecord,
      portfolio: {
        is_pa_client: review.isPaClient,
        is_ab_client: review.isAbClient,
        cosec_or_abb_client: cosecOrAbbClient,
        annual_return_outstanding: review.annualReturnOutstanding,
        tax_filing_outstanding: review.taxFilingOutstanding,
        outstanding_cosec_fees: review.outstandingCosecFees,
      },
      suggested_next_stage_key: suggestedNextStageKey,
      order_review_stage_activated: activation.activated === true,
      order_review_stage_skip_reason: activation.skipReason ?? null,
      current_stage_key: activeStage?.stageKey ?? ORDER_REVIEW_STAGE_KEY,
      current_stage_name: activeStage?.stageName ?? null,
      stages_shown: visibility.showKeys,
      stages_hidden: visibility.hideKeys,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  VSO_SERVICE_KEY,
  ORDER_REVIEW_STAGE_KEY,
  VSO_LONO_VALIDITY_DAYS,
  VSO_NEWSPAPER_VALIDITY_DAYS,
  computeAnnualReturnSuggestion,
  getVoluntaryStrikeOffOrderReview,
  saveVoluntaryStrikeOffLonoDate,
  saveVoluntaryStrikeOffNewspaperDate,
  updateVoluntaryStrikeOffAnnualReturnReview,
  confirmVoluntaryStrikeOffInvoiceStatusReview,
  completeVoluntaryStrikeOffOrderReview,
};
