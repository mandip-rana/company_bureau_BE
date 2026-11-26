const {
  normalizeId,
  normalizeIds,
  parseOptionalId,
  parseRouteId,
  requireId,
  idKey,
  isValidId,
  isPresentId,
  sameId,
  advisoryLockKeyFromId,
} = require('../../shared/utils/id.util.js');
const TABLE = 'public.recurring_services';

function mapAmlRiskScoreToApi(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim().toLowerCase();
  if (s === 'medium') return 'moderate';
  return s || null;
}

function mapAmlRatingLabel(v) {
  const norm = mapAmlRiskScoreToApi(v);
  if (!norm) return null;
  if (norm === 'low') return 'Low';
  if (norm === 'moderate') return 'Moderate';
  if (norm === 'high') return 'High';
  return null;
}

function computeAmlReviewDueDateFromApproval(approvedAt) {
  if (approvedAt == null || approvedAt === '') return null;
  const raw = process.env.AML_UI_NEXT_REVIEW_AFTER_APPROVAL_DAYS;
  const parsed = raw != null && raw !== '' ? parseInt(raw, 10) : 365;
  const days = Number.isFinite(parsed) && parsed > 0 ? parsed : 365;
  const d = approvedAt instanceof Date ? approvedAt : new Date(approvedAt);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function resolveAmlRatingFromRow(r) {
  return (
    mapAmlRatingLabel(r.aml_risk_score) ||
    mapAmlRatingLabel(r.aml_provision_risk_level) ||
    mapAmlRatingLabel(r.aml_provision_risk_band) ||
    null
  );
}

function resolveAmlReviewDueDateFromRow(r) {
  if (r.aml_review_due_date != null && String(r.aml_review_due_date).trim() !== '') {
    return fmtDateOnly(r.aml_review_due_date);
  }

  const meta =
    r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata) ? r.metadata : {};
  const metaDue = meta.aml_review_due_date ?? meta.amlReviewDueDate;
  if (metaDue != null && String(metaDue).trim() !== '') {
    return fmtDateOnly(metaDue);
  }

  const assessmentStatus = String(r.aml_assessment_status || '').toLowerCase();
  const profileStatus = String(r.aml_profile_status || '').toLowerCase();
  let approvedAt = null;
  if (assessmentStatus === 'completed' && r.aml_assessment_updated_at) {
    approvedAt = r.aml_assessment_updated_at;
  } else if (profileStatus === 'completed' && r.aml_profile_updated_at) {
    approvedAt = r.aml_profile_updated_at;
  }
  if (!approvedAt) return null;
  return computeAmlReviewDueDateFromApproval(approvedAt);
}

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientId: row.client_id,
    orderId: row.order_id,
    orderServiceId: row.order_service_id,
    status: row.status,
    rsDisplayName: row.rs_display_name ?? null,
    productCode: row.product_code ?? null,
    billingCycle: row.billing_cycle ?? null,
    serviceCommencedAt: row.service_commenced_at ?? null,
    lastBilledAt: row.last_billed_at ?? null,
    nextBillingAt: row.next_billing_at ?? null,
    unitPrice: row.unit_price != null ? Number(row.unit_price) : null,
    currency: row.currency ?? 'EUR',
    accountBalance: row.account_balance != null ? Number(row.account_balance) : null,
    accountManagerUserId: row.account_manager_user_id ?? null,
    amlRiskScore: mapAmlRiskScoreToApi(row.aml_risk_score),
    entityName: row.entity_name ?? null,
    billingClientName: row.billing_client_name ?? null,
    xeroAccountRef: row.xero_account_ref ?? null,
    nextAnnualReturnDate: row.next_annual_return_date ?? null,
    companySealInOffice: row.company_seal_in_office === true,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function fmtDateOnly(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function strTrim(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s || null;
}

/**
 * Map joined SQL row → API item (includes legacy listByClientId fields + CRM list columns).
 */
function mapEnrichedRow(r) {
  const base = toRow(r);
  const amlCompliant =
    r.aml_profile_status === 'completed' || r.aml_risk_assessment_completed === true;
  const agentName = strTrim(r.assigned_agent_display_name);
  const amName = strTrim(r.account_manager_display_name);
  const displayServiceName =
    strTrim(r.rs_display_name) || strTrim(r.order_service_name) || base.productCode || null;

  return {
    ...base,
    orderServiceKey: r.order_service_key ?? null,
    orderServiceName: r.order_service_name ?? null,
    orderServiceType: r.order_service_type ?? null,
    orderServiceStatus: r.order_service_status ?? null,
    orderCode: r.order_code ?? null,
    companyName: r.client_company_name ?? null,
    legalEntityType: r.client_company_type ?? null,
    orderCompanyType: r.order_company_type ?? null,
    displayServiceName,
    clientCode: r.client_code ?? null,
    incorporationDate: fmtDateOnly(r.svc_date_of_incorporation),
    companyRegistrationNumber:
      r.svc_company_no != null ? String(r.svc_company_no).trim() || null : null,
    amlProfileStatus: r.aml_profile_status ?? null,
    amlCompliant,
    relianceLetter: r.client_is_reliance_letter === true,
    entityName: strTrim(r.entity_name),
    billingClientName: strTrim(r.billing_client_name),
    xeroAccountRef: strTrim(r.xero_account_ref),
    nextAnnualReturnDate: fmtDateOnly(r.next_annual_return_date),
    companySealInOffice: r.company_seal_in_office === true,
    amlReviewDueDate: resolveAmlReviewDueDateFromRow(r),
    amlRating: resolveAmlRatingFromRow(r),
    serviceTeamName: strTrim(r.department_name) || strTrim(r.order_team_name) || null,
    assignedAgent: {
      userId: r.svc_assigned_to_user_id != null ? Number(r.svc_assigned_to_user_id) : null,
      displayName: agentName || strTrim(r.order_assigned_to_name) || null,
    },
    accountManager: {
      userId: base.accountManagerUserId,
      displayName: amName,
    },
    isActiveRecurring: base.status === 'active',
  };
}

function escapeIlikePattern(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

/**
 * @param {object} filters
 * @param {number|null} [filters.clientId]
 * @param {string|null} [filters.paClientId] — orders.pa_client_id (PA portal scope)
 * @param {string|null} [filters.search] — ILIKE across list-related columns
 * @param {string|null} [filters.createdFrom]
 * @param {string|null} [filters.createdTo]
 * @param {boolean|null} [filters.isServiceActive]
 * @param {'all'|'active'|'inactive'} [filters.recurringStatusTab]
 * @param {'paid'|'pending'|'overdue'|null} [filters.dueType] — orders.invoice_status
 * @param {string|null} [filters.subServiceKey] — order_services.service_key
 * @param {'monthly'|'quarterly'|'half_yearly'|'yearly'|null} [filters.billingCycle]
 * @param {'low'|'moderate'|'high'|null} [filters.amlRiskScore]
 * @param {boolean|null} [filters.amlCompliant]
 * @param {boolean|null} [filters.relianceLetter]
 * @param {string|null} [filters.incorporationFrom]
 * @param {string|null} [filters.incorporationTo]
 * @param {string|null} [filters.lastBilledFrom]
 * @param {string|null} [filters.lastBilledTo]
 * @param {string|null} [filters.nextBillingFrom]
 * @param {string|null} [filters.nextBillingTo]
 * @param {string|null} [filters.serviceCommencedFrom]
 * @param {string|null} [filters.serviceCommencedTo]
 */
function buildWhereClause(filters) {
  const cond = ['1=1'];
  const params = [];
  let i = 0;
  const next = (v) => {
    i += 1;
    params.push(v);
    return `$${i}`;
  };

  if (filters.id != null && String(filters.id).trim() !== '') {
    cond.push(`rs.id = ${next(normalizeId(filters.id))}`);
  }

  if (filters.orderServiceId != null && String(filters.orderServiceId).trim() !== '') {
    cond.push(`rs.order_service_id = ${next(normalizeId(filters.orderServiceId))}`);
  }

  if (filters.clientId != null && String(filters.clientId).trim() !== '') {
    cond.push(`rs.client_id = ${next(filters.clientId)}`);
  }

  if (filters.paClientId != null && String(filters.paClientId).trim() !== '') {
    cond.push(`o.pa_client_id = ${next(normalizeId(filters.paClientId))}`);
  }

  const recurringTab = filters.recurringStatusTab || 'all';
  if (recurringTab === 'active') {
    cond.push(`rs.status = 'active'`);
  } else if (recurringTab === 'inactive') {
    cond.push(`rs.status IN ('cancelled', 'pending_setup')`);
  }

  if (filters.search) {
    const raw = String(filters.search).trim();
    const esc = escapeIlikePattern(raw);
    const pLike = next(`%${esc}%`);
    cond.push(
      `(
          c.company_name ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(c.client_code::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(c.company_type::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR os.service_name ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(os.service_key::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(os.company_no::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR o.order_code ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(o.team_name::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(o.company_type::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(o.assigned_to_name::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(o.invoice_status::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.rs_display_name::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.product_code::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.billing_cycle::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.status::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.aml_risk_score::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.currency::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.account_balance::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.unit_price::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(os.date_of_incorporation::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.last_billed_at::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.next_billing_at::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.service_commenced_at::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR COALESCE(rs.created_at::text, '') ILIKE ${pLike} ESCAPE '\\'
          OR TRIM(CONCAT(COALESCE(u_am.first_name, ''), ' ', COALESCE(u_am.last_name, ''))) ILIKE ${pLike} ESCAPE '\\'
          OR TRIM(CONCAT(COALESCE(u_agent.first_name, ''), ' ', COALESCE(u_agent.last_name, ''))) ILIKE ${pLike} ESCAPE '\\'
          OR CAST(rs.id AS TEXT) = ${next(raw)}
        )`
    );
  }

  if (filters.createdFrom) {
    cond.push(`rs.created_at >= ${next(filters.createdFrom)}::date`);
  }
  if (filters.createdTo) {
    cond.push(`rs.created_at < (${next(filters.createdTo)}::date + INTERVAL '1 day')`);
  }

  if (filters.isServiceActive === true) {
    cond.push(`LOWER(TRIM(os.status::text)) = 'active'`);
  } else if (filters.isServiceActive === false) {
    cond.push(`LOWER(TRIM(os.status::text)) IS DISTINCT FROM 'active'`);
  }

  if (filters.dueType === 'paid') {
    cond.push(`LOWER(TRIM(o.invoice_status::text)) = 'paid'`);
  } else if (filters.dueType === 'pending') {
    cond.push(`LOWER(TRIM(o.invoice_status::text)) IN ('pending', 'invoiced', 'partial')`);
  } else if (filters.dueType === 'overdue') {
    cond.push(`LOWER(TRIM(o.invoice_status::text)) = 'overdue'`);
  }

  if (filters.subServiceKey) {
    cond.push(
      `LOWER(TRIM(os.service_key::text)) = ${next(String(filters.subServiceKey).toLowerCase())}`
    );
  }

  if (filters.billingCycle) {
    cond.push(
      `LOWER(REPLACE(REPLACE(TRIM(COALESCE(rs.billing_cycle::text, '')), ' ', '_'), '-', '_')) = ${next(filters.billingCycle)}`
    );
  }

  if (filters.amlRiskScore) {
    const score = String(filters.amlRiskScore).toLowerCase();
    if (score === 'moderate') {
      const a = next('moderate');
      const b = next('medium');
      cond.push(`LOWER(TRIM(COALESCE(rs.aml_risk_score::text, ''))) IN (${a}, ${b})`);
    } else {
      cond.push(`LOWER(TRIM(COALESCE(rs.aml_risk_score::text, ''))) = ${next(score)}`);
    }
  }

  if (filters.amlCompliant === true) {
    cond.push(`(ap.status = 'completed' OR ap.risk_assessment_completed IS TRUE)`);
  } else if (filters.amlCompliant === false) {
    cond.push(
      `(ap.id IS NULL OR NOT (ap.status = 'completed' OR COALESCE(ap.risk_assessment_completed, false) IS TRUE))`
    );
  }

  if (filters.relianceLetter === true) {
    cond.push(`c.is_reliance_letter IS TRUE`);
  } else if (filters.relianceLetter === false) {
    cond.push(`(c.is_reliance_letter IS NOT TRUE)`);
  }

  if (filters.incorporationFrom) {
    cond.push(`os.date_of_incorporation >= ${next(filters.incorporationFrom)}::date`);
  }
  if (filters.incorporationTo) {
    cond.push(`os.date_of_incorporation <= ${next(filters.incorporationTo)}::date`);
  }

  if (filters.lastBilledFrom) {
    cond.push(`rs.last_billed_at >= ${next(filters.lastBilledFrom)}::date`);
  }
  if (filters.lastBilledTo) {
    cond.push(`rs.last_billed_at <= ${next(filters.lastBilledTo)}::date`);
  }

  if (filters.nextBillingFrom) {
    cond.push(`rs.next_billing_at >= ${next(filters.nextBillingFrom)}::date`);
  }
  if (filters.nextBillingTo) {
    cond.push(`rs.next_billing_at <= ${next(filters.nextBillingTo)}::date`);
  }

  if (filters.serviceCommencedFrom) {
    cond.push(`rs.service_commenced_at >= ${next(filters.serviceCommencedFrom)}::date`);
  }
  if (filters.serviceCommencedTo) {
    cond.push(`rs.service_commenced_at <= ${next(filters.serviceCommencedTo)}::date`);
  }

  return { whereSql: cond.join(' AND '), params };
}

/** Match {@link order-service.repository#resolveOrderServiceDepartmentColumn} — schema may use team_id only. */
async function resolveOrderServiceDepartmentRefColumn(client) {
  const res = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'order_services'
       AND column_name IN ('department_id', 'team_id')`
  );
  const cols = new Set(res.rows.map((r) => r.column_name));
  if (cols.has('department_id')) return 'department_id';
  if (cols.has('team_id')) return 'team_id';
  return null;
}

async function listEnriched(client, filters = {}) {
  const { whereSql, params } = buildWhereClause(filters);

  const deptCol = await resolveOrderServiceDepartmentRefColumn(client);
  const deptJoin =
    deptCol === 'department_id' || deptCol === 'team_id'
      ? `LEFT JOIN departments dept ON dept.id = os.${deptCol}`
      : '';
  const departmentNameSelect =
    deptCol === 'department_id' || deptCol === 'team_id'
      ? 'dept.name AS department_name'
      : 'NULL::text AS department_name';

  const fromSql = `
    FROM ${TABLE} rs
    INNER JOIN clients c ON c.id = rs.client_id
    INNER JOIN order_services os ON os.id = rs.order_service_id
    INNER JOIN orders o ON o.id = rs.order_id
    LEFT JOIN users u_am ON u_am.id = rs.account_manager_user_id
    LEFT JOIN users u_agent ON u_agent.id = os.assigned_to_user_id
    ${deptJoin}
    LEFT JOIN aml_profiles ap ON ap.client_id = rs.client_id
    LEFT JOIN LATERAL (
      SELECT aa.status, aa.updated_at
      FROM aml_assessments aa
      WHERE ap.id IS NOT NULL AND aa.aml_profile_id = ap.id
      ORDER BY aa.updated_at DESC NULLS LAST, aa.id DESC
      LIMIT 1
    ) aml_ass ON true
    LEFT JOIN LATERAL (
      SELECT osp.risk_level, osp.risk_band
      FROM order_service_provisions osp
      WHERE osp.client_id = rs.client_id
      ORDER BY osp.created_at DESC NULLS LAST, osp.id DESC
      LIMIT 1
    ) aml_prov ON true
  `;

  const selectBody = `
    SELECT rs.*,
           os.service_key AS order_service_key,
           os.service_name AS order_service_name,
           os.service_type AS order_service_type,
           os.status AS order_service_status,
           o.order_code,
           o.team_name AS order_team_name,
           o.company_type AS order_company_type,
           o.assigned_to_name AS order_assigned_to_name,
           os.date_of_incorporation AS svc_date_of_incorporation,
           os.company_no AS svc_company_no,
           os.assigned_to_user_id AS svc_assigned_to_user_id,
           ${departmentNameSelect},
           c.company_name AS client_company_name,
           c.company_type AS client_company_type,
           c.is_reliance_letter AS client_is_reliance_letter,
           c.client_code,
           ap.status AS aml_profile_status,
           ap.risk_assessment_completed AS aml_risk_assessment_completed,
           ap.updated_at AS aml_profile_updated_at,
           aml_ass.status AS aml_assessment_status,
           aml_ass.updated_at AS aml_assessment_updated_at,
           aml_prov.risk_level AS aml_provision_risk_level,
           aml_prov.risk_band AS aml_provision_risk_band,
           TRIM(CONCAT(COALESCE(u_am.first_name, ''), ' ', COALESCE(u_am.last_name, ''))) AS account_manager_display_name,
           TRIM(CONCAT(COALESCE(u_agent.first_name, ''), ' ', COALESCE(u_agent.last_name, ''))) AS assigned_agent_display_name
    ${fromSql}
    WHERE ${whereSql}
    ORDER BY rs.created_at DESC NULLS LAST, rs.id DESC
  `;

  const countSql = `SELECT COUNT(*)::int AS c ${fromSql} WHERE ${whereSql}`;

  const limit = Number(filters.limit) || 0;
  const page = Math.max(1, Number(filters.page) || 1);

  let dataRes;
  if (limit > 0) {
    const off = (page - 1) * limit;
    const listParams = [...params, limit, off];
    const limIdx = params.length + 1;
    const offIdx = params.length + 2;
    dataRes = await client.query(`${selectBody} LIMIT $${limIdx} OFFSET $${offIdx}`, listParams);
  } else {
    dataRes = await client.query(selectBody, params);
  }

  const countRes = await client.query(countSql, params);
  const total = countRes.rows[0]?.c != null ? Number(countRes.rows[0].c) : 0;

  return {
    items: dataRes.rows.map(mapEnrichedRow),
    total,
    page: limit > 0 ? page : 1,
    limit: limit > 0 ? limit : total,
  };
}

/**
 * Upsert pending_setup recurring row for an order_service (ongoing / recurring lines).
 */
async function upsertPendingFromOrderService(client, row) {
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (client_id, order_id, order_service_id, status, product_code, rs_display_name, metadata)
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'pending_setup', $4, $5, COALESCE($6::jsonb, '{}'::jsonb))
     ON CONFLICT (order_service_id) DO UPDATE SET
       client_id = EXCLUDED.client_id,
       order_id = EXCLUDED.order_id,
       product_code = COALESCE(EXCLUDED.product_code, ${TABLE}.product_code),
       updated_at = clock_timestamp()
     RETURNING *`,
    [
      normalizeId(row.clientId),
      normalizeId(row.orderId),
      normalizeId(row.orderServiceId),
      row.productCode ?? null,
      row.rsDisplayName ?? null,
      row.metadata != null ? JSON.stringify(row.metadata) : null,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByClientId(client, clientId) {
  const { items } = await listEnriched(client, {
    clientId: normalizeId(clientId),
    limit: 0,
    page: 1,
  });
  return items;
}

async function findById(client, id) {
  const rid = normalizeId(id);
  if (!isValidId(rid)) return null;
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1::uuid`, [rid]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findEnrichedById(client, id) {
  const rid = normalizeId(id);
  if (!isValidId(rid)) return null;
  const { items } = await listEnriched(client, { id: rid, limit: 1, page: 1 });
  return items[0] ?? null;
}

async function findByOrderServiceId(client, orderServiceId) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE order_service_id = $1::uuid`, [sid]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findEnrichedByOrderServiceId(client, orderServiceId) {
  const sid = normalizeId(orderServiceId);
  if (!isValidId(sid)) return null;
  const { items } = await listEnriched(client, { orderServiceId: sid, limit: 1, page: 1 });
  return items[0] ?? null;
}

/**
 * Partial update of recurring_services row (edit modal fields).
 */
async function updateById(client, id, patch) {
  const rid = normalizeId(id);
  if (!isValidId(rid)) return null;

  const fields = [];
  const params = [];
  let i = 1;
  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };

  if (patch.rsDisplayName !== undefined) push('rs_display_name', patch.rsDisplayName);
  if (patch.productCode !== undefined) push('product_code', patch.productCode);
  if (patch.entityName !== undefined) push('entity_name', patch.entityName);
  if (patch.billingClientName !== undefined) push('billing_client_name', patch.billingClientName);
  if (patch.xeroAccountRef !== undefined) push('xero_account_ref', patch.xeroAccountRef);
  if (patch.accountManagerUserId !== undefined)
    push('account_manager_user_id', patch.accountManagerUserId);
  if (patch.status !== undefined) push('status', patch.status);
  if (patch.billingCycle !== undefined) push('billing_cycle', patch.billingCycle);
  if (patch.unitPrice !== undefined) push('unit_price', patch.unitPrice);
  if (patch.accountBalance !== undefined) push('account_balance', patch.accountBalance);
  if (patch.serviceCommencedAt !== undefined)
    push('service_commenced_at', patch.serviceCommencedAt);
  if (patch.lastBilledAt !== undefined) push('last_billed_at', patch.lastBilledAt);
  if (patch.nextBillingAt !== undefined) push('next_billing_at', patch.nextBillingAt);
  if (patch.amlReviewDueDate !== undefined) push('aml_review_due_date', patch.amlReviewDueDate);
  if (patch.nextAnnualReturnDate !== undefined)
    push('next_annual_return_date', patch.nextAnnualReturnDate);
  if (patch.amlRiskScore !== undefined) push('aml_risk_score', patch.amlRiskScore);
  if (patch.companySealInOffice !== undefined)
    push('company_seal_in_office', patch.companySealInOffice === true);

  if (fields.length === 0) return findById(client, rid);

  params.push(rid);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${fields.join(', ')}, updated_at = NOW()
     WHERE id = $${params.length}::uuid
     RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  mapEnrichedRow,
  upsertPendingFromOrderService,
  listByClientId,
  listEnriched,
  findById,
  findEnrichedById,
  findByOrderServiceId,
  findEnrichedByOrderServiceId,
  updateById,
};
