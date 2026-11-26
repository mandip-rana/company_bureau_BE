const { normalizeId, isValidId, parseOptionalId } = require('../../shared/utils/id.util.js');
const {
  derivePortfolioTypeFromAosServiceKey,
  formatPortfolioDisplayStage,
  pickAosCompanyRegistrationNumber,
  pickVoluntaryStrikeOffPortfolioSeedColumns,
  pickTaxRegistrationPortfolioSeedColumns,
  pickSection137BondPortfolioSeedColumns,
} = require('../../modules/order-form-requests/additional-one-off-aos.util');

const TABLE = 'public.service_portfolios';

/** Active workflow stage on the order service line (falls back to cached column). */
const EFFECTIVE_CURRENT_STAGE_SQL = `COALESCE(active_oss.stage_key, cached_oss.stage_key, sp.current_stage)`;

/** Strip `_{portfolio_type}` suffix for API display (e.g. aml_sent_tax_registration → aml_sent). */
const DISPLAY_CURRENT_STAGE_SQL = `
  CASE
    WHEN sp.portfolio_type IS NOT NULL
      AND LENGTH(BTRIM(sp.portfolio_type::text)) > 0
      AND RIGHT(
        LOWER(COALESCE(${EFFECTIVE_CURRENT_STAGE_SQL}, '')),
        LENGTH(BTRIM(sp.portfolio_type::text)) + 1
      ) = '_' || LOWER(BTRIM(sp.portfolio_type::text))
    THEN LEFT(
      ${EFFECTIVE_CURRENT_STAGE_SQL},
      LENGTH(${EFFECTIVE_CURRENT_STAGE_SQL}) - LENGTH(BTRIM(sp.portfolio_type::text)) - 1
    )
    ELSE ${EFFECTIVE_CURRENT_STAGE_SQL}
  END
`;

const ACTIVE_ORDER_STAGE_JOINS = `
  LEFT JOIN LATERAL (
    SELECT oss.stage_key
      FROM public.order_service_stages oss
     WHERE oss.order_service_id = sp.order_service_id
       AND oss.status = 'active'
     ORDER BY oss.sequence_no ASC, oss.id ASC
     LIMIT 1
  ) active_oss ON true
  LEFT JOIN LATERAL (
    SELECT oss.stage_key
      FROM public.order_service_stages oss
     WHERE oss.id = os.current_stage_instance_id
     LIMIT 1
  ) cached_oss ON true
`;

function resolvePortfolioCurrentStage(row) {
  if (!row) return null;
  const effective =
    row.display_current_stage ??
    row.effective_current_stage ??
    row.active_order_stage_key ??
    row.current_stage ??
    null;
  const trimmed =
    effective != null && String(effective).trim() !== '' ? String(effective).trim() : null;
  if (!trimmed) return null;
  return (
    formatPortfolioDisplayStage(trimmed, {
      serviceKey: row.service_key,
      portfolioType: row.portfolio_type,
    }) || trimmed
  );
}

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderServiceId: row.order_service_id,
    clientId: row.client_id,
    orderId: row.order_id,
    serviceKey: row.service_key,
    portfolioType: row.portfolio_type,
    currentStage: resolvePortfolioCurrentStage(row),
    status: row.status ?? null,
    workflowBranch: row.workflow_branch ?? null,
    portfolioMetadata: row.portfolio_metadata ?? {},
    isPaid: row.is_paid === true,
    companyName: row.company_name ?? null,
    companyNumber: row.company_number ?? null,
    ard: row.ard ?? null,
    ardDeadline: row.ard_deadline ?? null,
    invoiceRef: row.invoice_ref ?? null,
    ppsIpnValue: row.pps_ipn_value ?? null,
    accountsValue: row.accounts_value ?? null,
    vifPpsValue: row.vif_pps_value ?? null,
    notes: row.notes ?? null,
    lateFlag: row.late_flag === true,
    lateFeePaidConfirmed: row.late_fee_paid_confirmed === true,
    assignedOwnerUserId: row.assigned_owner_user_id ?? null,
    applicationStatus: row.application_status ?? null,
    tradingStatus: row.trading_status ?? null,
    lonoAppliedForDate: row.lono_applied_for_date ?? null,
    newspaperAdDate: row.newspaper_ad_date ?? null,
    lonoDate: row.lono_date ?? null,
    dateLodged: row.date_lodged ?? null,
    h15SentDate: row.h15_sent_date ?? null,
    h15ReceivedDate: row.h15_received_date ?? null,
    cosecOrAbbClient: row.cosec_or_abb_client ?? null,
    hasRegisteredBusinessNames: row.has_registered_business_names,
    isPaClient: row.is_pa_client,
    isAbClient: row.is_ab_client,
    annualReturnOutstanding: row.annual_return_outstanding,
    taxFilingOutstanding: row.tax_filing_outstanding,
    outstandingCosecFees: row.outstanding_cosec_fees,
    bondStartDate:
      row.bond_start_date != null
        ? row.bond_start_date instanceof Date
          ? row.bond_start_date.toISOString().slice(0, 10)
          : String(row.bond_start_date).slice(0, 10)
        : null,
    bondExpiryDate:
      row.bond_expiry_date != null
        ? row.bond_expiry_date instanceof Date
          ? row.bond_expiry_date.toISOString().slice(0, 10)
          : String(row.bond_expiry_date).slice(0, 10)
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SECTION_137_BOND_EXPIRY_DAYS = 90;

function buildClientContactFromListRow(row) {
  const name =
    [row.contact_name, row.primary_contact_name].find(
      (v) => v != null && String(v).trim() !== ''
    ) ?? null;
  const email = row.client_email != null && String(row.client_email).trim() ? row.client_email : null;
  const phone = row.client_phone != null && String(row.client_phone).trim() ? row.client_phone : null;
  if (!name && !email && !phone) return null;
  return { name, email, phone };
}

function recalculateDeadline(ard) {
  if (!ard) return null;
  const d = new Date(ard);
  if (!Number.isFinite(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + 56);
  return d.toISOString().slice(0, 10);
}

/** Normalize API input to `YYYY-MM-DD` for `service_portfolios.ard`. */
function normalizeArdDateInput(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    return Number.isFinite(d.getTime()) ? s : null;
  }
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Add calendar days to an ISO date (`YYYY-MM-DD`) and return `YYYY-MM-DD`. */
function addDaysToIsoDate(isoDate, days) {
  const base = normalizeArdDateInput(isoDate);
  if (!base || !Number.isFinite(Number(days))) return null;
  const d = new Date(`${base}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

function deriveFields(row) {
  const key = String(row.serviceKey || '').trim().toLowerCase();
  const meta = row.metaJson && typeof row.metaJson === 'object' ? row.metaJson : {};
  const company = meta.company_details && typeof meta.company_details === 'object' ? meta.company_details : {};
  const directors = Array.isArray(meta.directors) ? meta.directors : [];
  const pps = directors
    .map((d) => String(d?.ppsn || d?.pps_number || '').trim())
    .filter(Boolean)
    .join(', ');
  const accounts =
    String(company.financial_statements_option || meta.financial_statements_option || '').trim() ||
    null;
  const companyNumber =
    pickAosCompanyRegistrationNumber(meta) ||
    (row.companyNumber != null ? String(row.companyNumber).trim() : null) ||
    null;
  const vsoSeed = key === 'voluntary_strike_off_aos' ? pickVoluntaryStrikeOffPortfolioSeedColumns(meta) : {};
  const taxSeed = key === 'tax_registration_aos' ? pickTaxRegistrationPortfolioSeedColumns(meta) : {};
  const s137Seed =
    key === 'section_137_bond_aos' ? pickSection137BondPortfolioSeedColumns(meta) : {};
  const rowMeta =
    row.portfolioMetadata && typeof row.portfolioMetadata === 'object' ? row.portfolioMetadata : {};
  const intakeMeta = {
    ...(vsoSeed.portfolioMetadata && typeof vsoSeed.portfolioMetadata === 'object'
      ? vsoSeed.portfolioMetadata
      : {}),
    ...(taxSeed.portfolioMetadata && typeof taxSeed.portfolioMetadata === 'object'
      ? taxSeed.portfolioMetadata
      : {}),
    ...(s137Seed.portfolioMetadata && typeof s137Seed.portfolioMetadata === 'object'
      ? s137Seed.portfolioMetadata
      : {}),
  };
  return {
    portfolioType: derivePortfolioTypeFromAosServiceKey(key),
    companyName:
      String(company.company_name || meta.company_name || '').trim() || row.companyName || null,
    companyNumber: companyNumber || null,
    ppsIpnValue: pps || null,
    accountsValue: accounts,
    applicationStatus: vsoSeed.applicationStatus ?? null,
    tradingStatus: vsoSeed.tradingStatus ?? null,
    hasRegisteredBusinessNames: vsoSeed.hasRegisteredBusinessNames ?? null,
    isPaClient: vsoSeed.isPaClient ?? null,
    isAbClient: vsoSeed.isAbClient ?? null,
    cosecOrAbbClient: vsoSeed.cosecOrAbbClient ?? null,
    annualReturnOutstanding: vsoSeed.annualReturnOutstanding ?? null,
    notes: vsoSeed.notes ?? taxSeed.notes ?? s137Seed.notes ?? row.notes ?? null,
    portfolioMetadata: Object.keys(intakeMeta).length ? { ...intakeMeta, ...rowMeta } : rowMeta,
  };
}

function deriveLateFlag(row, computedDeadline) {
  const stage = String(row.currentStage || '').trim().toLowerCase();
  if (!computedDeadline) return false;
  if (stage === 'submitted' || stage === 'registered') return false;
  const d = new Date(computedDeadline);
  if (!Number.isFinite(d.getTime())) return false;
  const today = new Date();
  const todayIso = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return todayIso.getTime() > d.getTime();
}

async function upsertFromOrderService(client, row) {
  const orderServiceId = normalizeId(row.orderServiceId);
  const clientId = normalizeId(row.clientId);
  const orderId = normalizeId(row.orderId);
  if (!isValidId(orderServiceId) || !isValidId(clientId) || !isValidId(orderId)) return null;
  const derived = deriveFields(row);
  const ardDeadline = row.ardDeadline ?? recalculateDeadline(row.ard);
  const lateFlag = row.lateFlag != null ? row.lateFlag === true : deriveLateFlag(row, ardDeadline);
  const metadata =
    derived.portfolioMetadata && typeof derived.portfolioMetadata === 'object'
      ? derived.portfolioMetadata
      : row.portfolioMetadata && typeof row.portfolioMetadata === 'object'
        ? row.portfolioMetadata
        : {};
  const beforeRes = await client.query(
    `SELECT id, current_stage, status, late_flag, assigned_owner_user_id
       FROM ${TABLE}
      WHERE order_service_id = $1
      LIMIT 1`,
    [orderServiceId]
  );
  const before = beforeRes.rows[0] || null;
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_service_id, client_id, order_id, service_key, portfolio_type, current_stage, status,
       workflow_branch, portfolio_metadata, is_paid, company_name, company_number, invoice_ref, pps_ipn_value,
       accounts_value, vif_pps_value, notes, late_flag, late_fee_paid_confirmed, assigned_owner_user_id,
       ard, ard_deadline,
       application_status, trading_status, lono_applied_for_date, newspaper_ad_date, lono_date, date_lodged,
       h15_sent_date, h15_received_date, cosec_or_abb_client, has_registered_business_names,
       is_pa_client, is_ab_client, annual_return_outstanding, tax_filing_outstanding, outstanding_cosec_fees)
     VALUES
      ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7,
       $8, $9::jsonb, $10, $11, $12, $13, $14,
       $15, $16, $17, $18, $19, $20::uuid, $21::date, $22::date,
       $23, $24, $25::date, $26::date, $27::date, $28::date,
       $29::date, $30::date, $31, $32,
       $33, $34, $35, $36, $37)
     ON CONFLICT (order_service_id) DO UPDATE SET
       client_id = EXCLUDED.client_id,
       order_id = EXCLUDED.order_id,
       service_key = EXCLUDED.service_key,
       portfolio_type = EXCLUDED.portfolio_type,
       current_stage = COALESCE(EXCLUDED.current_stage, ${TABLE}.current_stage),
       status = COALESCE(EXCLUDED.status, ${TABLE}.status),
       workflow_branch = COALESCE(EXCLUDED.workflow_branch, ${TABLE}.workflow_branch),
       portfolio_metadata = COALESCE(${TABLE}.portfolio_metadata, '{}'::jsonb)
         || COALESCE(EXCLUDED.portfolio_metadata, '{}'::jsonb),
       is_paid = COALESCE(EXCLUDED.is_paid, ${TABLE}.is_paid),
       company_name = COALESCE(EXCLUDED.company_name, ${TABLE}.company_name),
       company_number = COALESCE(EXCLUDED.company_number, ${TABLE}.company_number),
       invoice_ref = COALESCE(EXCLUDED.invoice_ref, ${TABLE}.invoice_ref),
       pps_ipn_value = COALESCE(EXCLUDED.pps_ipn_value, ${TABLE}.pps_ipn_value),
       accounts_value = COALESCE(EXCLUDED.accounts_value, ${TABLE}.accounts_value),
       vif_pps_value = COALESCE(EXCLUDED.vif_pps_value, ${TABLE}.vif_pps_value),
       notes = COALESCE(EXCLUDED.notes, ${TABLE}.notes),
       late_flag = COALESCE(EXCLUDED.late_flag, ${TABLE}.late_flag),
       late_fee_paid_confirmed = COALESCE(EXCLUDED.late_fee_paid_confirmed, ${TABLE}.late_fee_paid_confirmed),
       assigned_owner_user_id = COALESCE(EXCLUDED.assigned_owner_user_id, ${TABLE}.assigned_owner_user_id),
       ard = COALESCE(EXCLUDED.ard, ${TABLE}.ard),
       ard_deadline = COALESCE(EXCLUDED.ard_deadline, ${TABLE}.ard_deadline),
       application_status = COALESCE(EXCLUDED.application_status, ${TABLE}.application_status),
       trading_status = COALESCE(EXCLUDED.trading_status, ${TABLE}.trading_status),
       lono_applied_for_date = COALESCE(EXCLUDED.lono_applied_for_date, ${TABLE}.lono_applied_for_date),
       newspaper_ad_date = COALESCE(EXCLUDED.newspaper_ad_date, ${TABLE}.newspaper_ad_date),
       lono_date = COALESCE(EXCLUDED.lono_date, ${TABLE}.lono_date),
       date_lodged = COALESCE(EXCLUDED.date_lodged, ${TABLE}.date_lodged),
       h15_sent_date = COALESCE(EXCLUDED.h15_sent_date, ${TABLE}.h15_sent_date),
       h15_received_date = COALESCE(EXCLUDED.h15_received_date, ${TABLE}.h15_received_date),
       cosec_or_abb_client = COALESCE(EXCLUDED.cosec_or_abb_client, ${TABLE}.cosec_or_abb_client),
       has_registered_business_names = COALESCE(EXCLUDED.has_registered_business_names, ${TABLE}.has_registered_business_names),
       is_pa_client = COALESCE(EXCLUDED.is_pa_client, ${TABLE}.is_pa_client),
       is_ab_client = COALESCE(EXCLUDED.is_ab_client, ${TABLE}.is_ab_client),
       annual_return_outstanding = COALESCE(EXCLUDED.annual_return_outstanding, ${TABLE}.annual_return_outstanding),
       tax_filing_outstanding = COALESCE(EXCLUDED.tax_filing_outstanding, ${TABLE}.tax_filing_outstanding),
       outstanding_cosec_fees = COALESCE(EXCLUDED.outstanding_cosec_fees, ${TABLE}.outstanding_cosec_fees),
       updated_at = clock_timestamp()
     RETURNING *`,
    [
      orderServiceId,
      clientId,
      orderId,
      String(row.serviceKey || '').trim().toLowerCase(),
      derived.portfolioType,
      row.currentStage ?? 'service_ordered',
      row.status ?? 'active',
      row.workflowBranch ?? null,
      JSON.stringify(metadata),
      row.isPaid ?? null,
      row.companyName ?? derived.companyName,
      row.companyNumber ?? derived.companyNumber ?? null,
      row.invoiceRef ?? null,
      row.ppsIpnValue ?? derived.ppsIpnValue,
      row.accountsValue ?? derived.accountsValue,
      row.vifPpsValue ?? null,
      row.notes ?? derived.notes ?? null,
      lateFlag,
      row.lateFeePaidConfirmed ?? false,
      parseOptionalId(row.assignedOwnerUserId),
      row.ard ?? null,
      ardDeadline,
      row.applicationStatus ?? derived.applicationStatus ?? null,
      row.tradingStatus ?? derived.tradingStatus ?? null,
      row.lonoAppliedForDate ?? null,
      row.newspaperAdDate ?? null,
      row.lonoDate ?? null,
      row.dateLodged ?? null,
      row.h15SentDate ?? null,
      row.h15ReceivedDate ?? null,
      row.cosecOrAbbClient ?? derived.cosecOrAbbClient ?? null,
      row.hasRegisteredBusinessNames ?? derived.hasRegisteredBusinessNames ?? null,
      row.isPaClient ?? derived.isPaClient ?? null,
      row.isAbClient ?? derived.isAbClient ?? null,
      row.annualReturnOutstanding ?? derived.annualReturnOutstanding ?? null,
      row.taxFilingOutstanding ?? null,
      row.outstandingCosecFees ?? null,
    ]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return out;

  if (!before) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'portfolio_created',
        'Portfolio created from order service line',
        JSON.stringify({ serviceKey: out.serviceKey, portfolioType: out.portfolioType }),
        parseOptionalId(row.activityByUserId),
      ]
    );
  } else {
    if (String(before.current_stage || '') !== String(out.currentStage || '')) {
      await client.query(
        `INSERT INTO public.portfolio_activities
          (portfolio_id, activity_type, note, metadata, created_by_user_id)
         VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
        [
          out.id,
          'stage_changed',
          `Stage changed to ${out.currentStage || 'unknown'}`,
          JSON.stringify({ from: before.current_stage, to: out.currentStage }),
          parseOptionalId(row.activityByUserId),
        ]
      );
    }
    if (Boolean(before.late_flag) !== Boolean(out.lateFlag)) {
      await client.query(
        `INSERT INTO public.portfolio_activities
          (portfolio_id, activity_type, note, metadata, created_by_user_id)
         VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
        [
          out.id,
          out.lateFlag ? 'late_flag_on' : 'late_flag_off',
          out.lateFlag ? 'Portfolio marked late' : 'Portfolio no longer late',
          JSON.stringify({ lateFlag: out.lateFlag, ardDeadline: out.ardDeadline }),
          parseOptionalId(row.activityByUserId),
        ]
      );
    }
  }

  if (row.ardSyncSource) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'ard_synced',
        'ARD synchronized',
        JSON.stringify({ source: row.ardSyncSource, ard: out.ard, ardDeadline: out.ardDeadline }),
        parseOptionalId(row.activityByUserId),
      ]
    );
  }

  if (row.markLateFeeSent === true) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'late_fee_sent',
        'Late fee link sent to client',
        JSON.stringify({ lateFlag: out.lateFlag }),
        parseOptionalId(row.activityByUserId),
      ]
    );
  }
  if (row.markLateFeePaid === true) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'late_fee_paid',
        'Late fee marked paid',
        JSON.stringify({ lateFeePaidConfirmed: out.lateFeePaidConfirmed }),
        parseOptionalId(row.activityByUserId),
      ]
    );
  }
  return out;
}

function escapeIlikePattern(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function toListRow(row) {
  const base = toRow(row);
  if (!base) return null;
  const assignedOwnerName =
    [row.owner_first_name, row.owner_last_name].filter(Boolean).join(' ').trim() || null;
  const clientContact = buildClientContactFromListRow(row);
  return {
    ...base,
    clientCode: row.client_code ?? null,
    clientCompanyName: row.client_company_name ?? null,
    clientEmail: row.client_email ?? null,
    clientContactName: clientContact?.name ?? null,
    clientPhone: clientContact?.phone ?? null,
    clientContact,
    croNumber: base.companyNumber ?? null,
    orderCode: row.order_code ?? null,
    serviceName: row.service_name ?? null,
    assignedOwnerName,
  };
}

const FROM_JOIN = `
  FROM ${TABLE} sp
  LEFT JOIN clients c ON c.id = sp.client_id
  LEFT JOIN orders o ON o.id = sp.order_id
  LEFT JOIN order_services os ON os.id = sp.order_service_id
  LEFT JOIN users u ON u.id = sp.assigned_owner_user_id
  ${ACTIVE_ORDER_STAGE_JOINS}
`;

function buildListWhere(filters = {}) {
  const cond = ['1=1'];
  const params = [];
  let i = 0;
  const next = (v) => {
    i += 1;
    params.push(v);
    return `$${i}`;
  };

  if (filters.createdFrom) {
    cond.push(`sp.created_at >= ${next(filters.createdFrom)}::timestamptz`);
  }
  if (filters.createdTo) {
    cond.push(`sp.created_at <= ${next(filters.createdTo)}::timestamptz`);
  }

  if (filters.portfolioTypes?.length) {
    cond.push(
      `LOWER(TRIM(sp.portfolio_type::text)) = ANY(${next(
        filters.portfolioTypes.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.statuses?.length) {
    cond.push(
      `LOWER(TRIM(sp.status::text)) = ANY(${next(
        filters.statuses.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.currentStages?.length) {
    cond.push(
      `LOWER(TRIM(${DISPLAY_CURRENT_STAGE_SQL}::text)) = ANY(${next(
        filters.currentStages.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.workflowBranches?.length) {
    cond.push(
      `LOWER(TRIM(sp.workflow_branch::text)) = ANY(${next(
        filters.workflowBranches.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.serviceKeys?.length) {
    cond.push(
      `LOWER(TRIM(sp.service_key::text)) = ANY(${next(
        filters.serviceKeys.map((t) => String(t).trim().toLowerCase())
      )}::text[])`
    );
  }
  if (filters.isPaid === true) {
    cond.push('sp.is_paid = true');
  } else if (filters.isPaid === false) {
    cond.push('(sp.is_paid = false OR sp.is_paid IS NULL)');
  }
  if (filters.lateFlag === true) {
    cond.push('sp.late_flag = true');
  } else if (filters.lateFlag === false) {
    cond.push('(sp.late_flag = false OR sp.late_flag IS NULL)');
  }
  if (filters.clientId) {
    cond.push(`sp.client_id = ${next(filters.clientId)}::uuid`);
  }
  if (filters.orderId) {
    cond.push(`sp.order_id = ${next(filters.orderId)}::uuid`);
  }
  if (filters.assignedOwnerUserId) {
    cond.push(`sp.assigned_owner_user_id = ${next(filters.assignedOwnerUserId)}::uuid`);
  }
  if (filters.companyNumber) {
    cond.push(`LOWER(TRIM(sp.company_number::text)) = ${next(
      String(filters.companyNumber).trim().toLowerCase()
    )}`);
  }
  if (filters.ardFrom) {
    cond.push(`sp.ard >= ${next(filters.ardFrom)}::date`);
  }
  if (filters.ardTo) {
    cond.push(`sp.ard <= ${next(filters.ardTo)}::date`);
  }
  if (filters.ardDeadlineFrom) {
    cond.push(`sp.ard_deadline >= ${next(filters.ardDeadlineFrom)}::date`);
  }
  if (filters.ardDeadlineTo) {
    cond.push(`sp.ard_deadline <= ${next(filters.ardDeadlineTo)}::date`);
  }

  if (filters.aosPortfoliosOnly === true) {
    cond.push(`sp.service_key LIKE '%\\_aos' ESCAPE '\\'`);
    cond.push(`LOWER(TRIM(sp.service_key)) NOT IN ('rbo_filing_aos', 'ipn_application_aos')`);
  }

  if (filters.search) {
    const tokens = String(filters.search).trim().split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      const esc = escapeIlikePattern(tok);
      const pLike = next(`%${esc}%`);
      cond.push(
        `(
          sp.company_name ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.company_number::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.portfolio_type::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.status::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(${DISPLAY_CURRENT_STAGE_SQL}::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.workflow_branch::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.service_key::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.invoice_ref::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.pps_ipn_value::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.accounts_value::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.vif_pps_value::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(sp.notes::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(c.company_name::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(c.client_code::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(c.email::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(o.order_code::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(os.service_name::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) ILIKE ${pLike} ESCAPE '\\'
          OR CAST(sp.id AS TEXT) = ${next(tok)}
        )`
      );
    }
  }

  return { whereSql: `WHERE ${cond.join(' AND ')}`, params };
}

const SORT_COLUMN_MAP = {
  created_at: 'sp.created_at',
  updated_at: 'sp.updated_at',
  ard: 'sp.ard',
  ard_deadline: 'sp.ard_deadline',
  company_name: 'sp.company_name',
  portfolio_type: 'sp.portfolio_type',
  status: 'sp.status',
  current_stage: DISPLAY_CURRENT_STAGE_SQL,
};

async function listPaginated(client, filters = {}, pagination = {}) {
  const page = Math.max(1, parseInt(pagination.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(pagination.limit, 10) || 20));
  const offset = (page - 1) * limit;
  const sortCol = SORT_COLUMN_MAP[pagination.sortBy] || SORT_COLUMN_MAP.created_at;
  const sortOrder = pagination.sortOrder === 'ASC' ? 'ASC' : 'DESC';

  const { whereSql, params } = buildListWhere(filters);
  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total ${FROM_JOIN} ${whereSql}`,
    params
  );
  const total = countRes.rows[0]?.total ?? 0;

  const dataParams = [...params, limit, offset];
  const limIdx = dataParams.length - 1;
  const offIdx = dataParams.length;
  const res = await client.query(
    `SELECT sp.*,
            ${EFFECTIVE_CURRENT_STAGE_SQL} AS effective_current_stage,
            ${DISPLAY_CURRENT_STAGE_SQL} AS display_current_stage,
            c.client_code,
            c.company_name AS client_company_name,
            c.email AS client_email,
            c.contact_name,
            c.primary_contact_name,
            c.phone AS client_phone,
            o.order_code,
            os.service_name,
            u.first_name AS owner_first_name,
            u.last_name AS owner_last_name
     ${FROM_JOIN}
     ${whereSql}
     ORDER BY ${sortCol} ${sortOrder} NULLS LAST, sp.id DESC
     LIMIT $${limIdx} OFFSET $${offIdx}`,
    dataParams
  );

  return {
    rows: res.rows.map(toListRow).filter(Boolean),
    total,
    page,
    limit,
  };
}

/**
 * KPI counts for additional one-off (`*_aos`) portfolios in a created_at window.
 */
async function getAosKpiCounts(client, filters = {}) {
  const kpiFilters = { ...filters, aosPortfoliosOnly: true };
  const { whereSql, params } = buildListWhere(kpiFilters);
  const kpiFrom = `
     FROM ${TABLE} sp
     LEFT JOIN order_services os ON os.id = sp.order_service_id
     ${ACTIVE_ORDER_STAGE_JOINS}
  `;
  const res = await client.query(
    `SELECT
       COUNT(*)::int AS total_portfolios,
       COUNT(*) FILTER (
         WHERE LOWER(TRIM(COALESCE(sp.status, ''))) = 'active'
           AND LOWER(TRIM(COALESCE(${DISPLAY_CURRENT_STAGE_SQL}, ''))) NOT IN ('submitted', 'registered')
       )::int AS active_portfolios,
       COUNT(*) FILTER (WHERE sp.is_paid = true)::int AS paid_portfolios,
       COUNT(*) FILTER (WHERE sp.late_flag = true)::int AS late_portfolios
     ${kpiFrom}
     ${whereSql}`,
    params
  );
  const row = res.rows[0] || {};
  return {
    totalPortfolios: row.total_portfolios ?? 0,
    activePortfolios: row.active_portfolios ?? 0,
    paidPortfolios: row.paid_portfolios ?? 0,
    latePortfolios: row.late_portfolios ?? 0,
  };
}

async function findByOrderServiceId(client, orderServiceId) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  return toRow(res.rows[0]);
}

/**
 * Sets ARD on the portfolio for an order service line. `ard_deadline` and `late_flag` are computed by DB trigger (ARD + 56 days).
 */
async function updateArdByOrderServiceId(client, orderServiceId, ardRaw, opts = {}) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const ard = normalizeArdDateInput(ardRaw);
  if (!ard) return null;

  const res = await client.query(
    `UPDATE ${TABLE}
     SET ard = $2::date,
         updated_at = clock_timestamp()
     WHERE order_service_id = $1::uuid
     RETURNING *`,
    [sid, ard]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  if (opts.ardSyncSource) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'ard_synced',
        'ARD recorded',
        JSON.stringify({
          source: opts.ardSyncSource,
          ard: out.ard,
          ardDeadline: out.ardDeadline,
        }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

/** Section 137 Bond: set start date; expiry is start + 90 days. */
async function updateSection137BondDatesByOrderServiceId(
  client,
  orderServiceId,
  bondStartRaw,
  opts = {}
) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const bondStart = normalizeArdDateInput(bondStartRaw);
  if (!bondStart) return null;
  const bondExpiry = addDaysToIsoDate(bondStart, SECTION_137_BOND_EXPIRY_DAYS);
  if (!bondExpiry) return null;

  const res = await client.query(
    `UPDATE ${TABLE}
     SET bond_start_date = $2::date,
         bond_expiry_date = $3::date,
         updated_at = clock_timestamp()
     WHERE order_service_id = $1::uuid
     RETURNING *`,
    [sid, bondStart, bondExpiry]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  if (opts.activityType) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        String(opts.activityType),
        opts.activityNote != null ? String(opts.activityNote) : null,
        JSON.stringify({
          bondStartDate: out.bondStartDate,
          bondExpiryDate: out.bondExpiryDate,
          expiryDays: SECTION_137_BOND_EXPIRY_DAYS,
          ...(opts.activityMetadata || {}),
        }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

/**
 * Sets `is_paid` on the portfolio for an order service line (additional one-off AOS).
 */
/**
 * Persist VSO order-review checklist flags on dedicated portfolio columns (spreadsheet filters).
 */
async function updateVsoPortfolioDateColumnByOrderServiceId(
  client,
  orderServiceId,
  { column, dateRaw, metadataPatch = null, opts = {} } = {}
) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const allowedColumns = new Set(['lono_date', 'newspaper_ad_date']);
  const col = String(column || '').trim();
  if (!allowedColumns.has(col)) return null;

  const date = normalizeArdDateInput(dateRaw);
  if (!date) return null;

  const beforeRes = await client.query(
    `SELECT id, ${col} FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  const before = beforeRes.rows[0];
  if (!before) return null;

  const params = [sid, date];
  let metadataSql = '';
  if (metadataPatch && typeof metadataPatch === 'object' && Object.keys(metadataPatch).length) {
    params.push(JSON.stringify(metadataPatch));
    metadataSql = `, portfolio_metadata = COALESCE(portfolio_metadata, '{}'::jsonb) || $3::jsonb`;
  }

  const res = await client.query(
    `UPDATE ${TABLE}
        SET ${col} = $2::date${metadataSql},
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    params
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  if (opts.activityType) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        String(opts.activityType),
        opts.activityNote != null ? String(opts.activityNote) : null,
        JSON.stringify({
          column: col,
          from: before[col] ?? null,
          to: date,
          ...(opts.activityMetadata || {}),
        }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

async function updateVoluntaryStrikeOffReviewColumnsByOrderServiceId(client, orderServiceId, patch = {}) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const p = patch && typeof patch === 'object' ? patch : {};
  const fields = [];
  const params = [sid];
  let i = 1;

  const addBool = (col, val) => {
    if (typeof val !== 'boolean') return;
    i += 1;
    fields.push(`${col} = $${i}`);
    params.push(val);
  };
  const addText = (col, val) => {
    if (val == null || String(val).trim() === '') return;
    i += 1;
    fields.push(`${col} = $${i}`);
    params.push(String(val).trim());
  };

  addBool('is_pa_client', p.isPaClient);
  addBool('is_ab_client', p.isAbClient);
  addBool('annual_return_outstanding', p.annualReturnOutstanding);
  addBool('tax_filing_outstanding', p.taxFilingOutstanding);
  addBool('outstanding_cosec_fees', p.outstandingCosecFees);
  addText('application_status', p.applicationStatus);
  if (Object.prototype.hasOwnProperty.call(p, 'cosecOrAbbClient')) {
    if (p.cosecOrAbbClient == null || String(p.cosecOrAbbClient).trim() === '') {
      fields.push('cosec_or_abb_client = NULL');
    } else {
      addText('cosec_or_abb_client', p.cosecOrAbbClient);
    }
  }

  if (!fields.length) return findByOrderServiceId(client, sid);

  const res = await client.query(
    `UPDATE ${TABLE}
        SET ${fields.join(', ')},
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    params
  );
  return toRow(res.rows[0]);
}

async function updateIsPaidByOrderServiceId(client, orderServiceId, isPaid, opts = {}) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  if (typeof isPaid !== 'boolean') return null;

  const beforeRes = await client.query(
    `SELECT id, is_paid FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  const before = beforeRes.rows[0];
  if (!before) return null;

  const res = await client.query(
    `UPDATE ${TABLE}
     SET is_paid = $2,
         updated_at = clock_timestamp()
     WHERE order_service_id = $1::uuid
     RETURNING *`,
    [sid, isPaid]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  const wasPaid = before.is_paid === true;
  if (wasPaid !== isPaid) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        'payment_status_updated',
        isPaid ? 'Marked as paid' : 'Marked as unpaid',
        JSON.stringify({
          from: wasPaid,
          to: isPaid,
          source: opts.syncSource || 'order_service_is_paid_update',
        }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

/**
 * Keep `service_portfolios.current_stage` aligned with the active `order_service_stages` row.
 */
async function mergePortfolioMetadataByOrderServiceId(client, orderServiceId, metadataPatch, opts = {}) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const patch =
    metadataPatch && typeof metadataPatch === 'object' && !Array.isArray(metadataPatch)
      ? metadataPatch
      : null;
  if (!patch || !Object.keys(patch).length) return findByOrderServiceId(client, sid);

  const res = await client.query(
    `UPDATE ${TABLE}
        SET portfolio_metadata = COALESCE(portfolio_metadata, '{}'::jsonb) || $2::jsonb,
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    [sid, JSON.stringify(patch)]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  if (opts.activityType) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        String(opts.activityType),
        opts.activityNote != null ? String(opts.activityNote) : null,
        JSON.stringify(opts.activityMetadata || { patch }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

async function updatePortfolioStatusByOrderServiceId(client, orderServiceId, status, opts = {}) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const nextStatus = status != null && String(status).trim() !== '' ? String(status).trim() : null;
  if (!nextStatus) return null;

  const beforeRes = await client.query(
    `SELECT id, status FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  const before = beforeRes.rows[0];
  if (!before) return null;

  const res = await client.query(
    `UPDATE ${TABLE}
        SET status = $2,
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    [sid, nextStatus]
  );
  const out = toRow(res.rows[0]);
  if (!out?.id) return null;

  if (String(before.status || '') !== nextStatus && opts.activityType) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5::uuid)`,
      [
        out.id,
        String(opts.activityType),
        opts.activityNote != null ? String(opts.activityNote) : null,
        JSON.stringify({ from: before.status ?? null, to: nextStatus, ...(opts.activityMetadata || {}) }),
        parseOptionalId(opts.activityByUserId),
      ]
    );
  }

  return out;
}

async function syncCurrentStageByOrderServiceId(client, orderServiceId, stageKey = null) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;

  let nextStage = stageKey != null && String(stageKey).trim() !== '' ? String(stageKey).trim() : null;
  if (!nextStage) {
    const activeRes = await client.query(
      `SELECT stage_key
         FROM public.order_service_stages
        WHERE order_service_id = $1::uuid
          AND status = 'active'
        ORDER BY sequence_no ASC, id ASC
        LIMIT 1`,
      [sid]
    );
    nextStage = activeRes.rows[0]?.stage_key ?? null;
  }
  if (!nextStage) return null;

  const beforeRes = await client.query(
    `SELECT id, current_stage FROM ${TABLE} WHERE order_service_id = $1::uuid LIMIT 1`,
    [sid]
  );
  const before = beforeRes.rows[0];
  if (!before) return null;
  if (String(before.current_stage || '') === nextStage) {
    return toRow(before);
  }

  const res = await client.query(
    `UPDATE ${TABLE}
        SET current_stage = $2,
            updated_at = clock_timestamp()
      WHERE order_service_id = $1::uuid
      RETURNING *`,
    [sid, nextStage]
  );
  const out = toRow(res.rows[0]);
  if (out?.id) {
    await client.query(
      `INSERT INTO public.portfolio_activities
        (portfolio_id, activity_type, note, metadata, created_by_user_id)
       VALUES ($1::uuid, $2, $3, $4::jsonb, NULL)`,
      [
        out.id,
        'stage_changed',
        `Stage changed to ${nextStage}`,
        JSON.stringify({ from: before.current_stage, to: nextStage, source: 'order_service_stage_sync' }),
      ]
    );
  }
  return out;
}

async function findById(client, portfolioId) {
  const id = normalizeId(portfolioId);
  if (!isValidId(id)) return null;
  const res = await client.query(
    `SELECT sp.*,
            ${EFFECTIVE_CURRENT_STAGE_SQL} AS effective_current_stage,
            ${DISPLAY_CURRENT_STAGE_SQL} AS display_current_stage,
            c.client_code,
            c.company_name AS client_company_name,
            c.email AS client_email,
            c.contact_name,
            c.primary_contact_name,
            c.phone AS client_phone,
            o.order_code,
            os.service_name,
            u.first_name AS owner_first_name,
            u.last_name AS owner_last_name
     ${FROM_JOIN}
     WHERE sp.id = $1::uuid
     LIMIT 1`,
    [id]
  );
  return toListRow(res.rows[0]);
}

module.exports = {
  toRow,
  toListRow,
  recalculateDeadline,
  normalizeArdDateInput,
  addDaysToIsoDate,
  SECTION_137_BOND_EXPIRY_DAYS,
  updateSection137BondDatesByOrderServiceId,
  upsertFromOrderService,
  syncCurrentStageByOrderServiceId,
  listPaginated,
  getAosKpiCounts,
  findById,
  findByOrderServiceId,
  updateArdByOrderServiceId,
  updateIsPaidByOrderServiceId,
  updateVoluntaryStrikeOffReviewColumnsByOrderServiceId,
  updateVsoPortfolioDateColumnByOrderServiceId,
  mergePortfolioMetadataByOrderServiceId,
  updatePortfolioStatusByOrderServiceId,
};


