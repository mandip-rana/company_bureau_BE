const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId, formatOrderCode } = require('../../shared/utils/id.util.js');
const { resolveManagedClientOrderListDisplay } = require('../../modules/pa-portal/pa-portal-pipeline.helper');
const TABLE = 'orders';

const ORDER_LIST_CLIENT_JOIN = `FROM ${TABLE} o
     LEFT JOIN clients c ON c.id = o.client_id
     LEFT JOIN pa_managed_clients mc ON mc.id = o.managed_client_id`;

const ORDER_LIST_MANAGED_CLIENT_SELECT = `
            mc.client_code AS mc_client_code,
            mc.display_name AS mc_display_name,
            mc.company_name AS mc_company_name,
            mc.email AS mc_email,
            mc.phone AS mc_phone,
            mc.meta_json AS mc_meta_json`;

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    orderCode: row.order_code ?? null,
    clientId: row.client_id != null ? normalizeId(row.client_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    deferAmlUntilFirstOrderFormEdit: row.defer_aml_until_first_order_form_edit === true,
    amlSyncedAfterFirstOrderFormRevision: row.aml_synced_after_first_order_form_revision === true,
    amlComplianceRequired:
      row.aml_compliance_required === true
        ? true
        : row.aml_compliance_required === false
          ? false
          : null,
    paAmlSnapshotJson:
      row.pa_aml_snapshot_json && typeof row.pa_aml_snapshot_json === 'object'
        ? row.pa_aml_snapshot_json
        : null,
    amlComplianceDecidedAt: row.aml_compliance_decided_at ?? null,
    amlComplianceDecidedByUserId:
      row.aml_compliance_decided_by_user_id != null
        ? normalizeId(row.aml_compliance_decided_by_user_id)
        : null,
    orderFormSummaryLocked: row.order_form_summary_locked === true,
    orderType: row.order_type ?? null,
    companyType: row.company_type ?? null,
    engagementType: row.engagement_type ?? null,
    ppsnAvailable: row.ppsn_available ?? null,
    eeaDirector: row.eea_director ?? null,
    bondRequired: row.bond_required ?? null,
    corporateShareholder: row.corporate_shareholder ?? null,
    companyObject: row.company_object ?? null,
    stage: row.stage ?? null,
    stageUpdatedAt: row.stage_updated_at ?? null,
    isDigitalPack: row.is_digital_pack ?? null,
    serviceType: row.service_type ?? null,
    teamName: row.team_name ?? null,
    assignedToUserId: row.assigned_to_user_id ?? null,
    assignedToName: row.assigned_to_name ?? null,
    totalInvoice: row.total_invoice != null ? Number(row.total_invoice) : null,
    invoiceStatus: row.invoice_status ?? 'not_applicable',
    paymentStatus: row.payment_status ?? 'not_required',
    status: row.status ?? 'not_started',
    orderedOn: row.ordered_on ?? null,
    parentOrderId: row.parent_order_id != null ? normalizeId(row.parent_order_id) : null,
    orderGroupingMode: row.order_grouping_mode ?? 'combined',
    paClientId: row.pa_client_id != null ? normalizeId(row.pa_client_id) : null,
    managedClientId: row.managed_client_id != null ? normalizeId(row.managed_client_id) : null,
    ownershipType: row.ownership_type ?? 'crm',
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? null,
  };
}

async function create(client, data) {
  const clientId = data.clientId != null ? normalizeId(data.clientId) : null;
  const leadId = data.leadId != null ? normalizeId(data.leadId) : null;
  const parentOrderId = data.parentOrderId != null ? normalizeId(data.parentOrderId) : null;
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_code, client_id, lead_id, order_type, company_type, engagement_type, ppsn_available, eea_director, bond_required, corporate_shareholder, company_object,
       stage, stage_updated_at, is_digital_pack, service_type, team_name, assigned_to_user_id, assigned_to_name, total_invoice, invoice_status, payment_status, status, ordered_on,
       parent_order_id, order_grouping_mode)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10,
            $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24::uuid, $25)
     RETURNING *`,
    [
      data.orderCode ?? null,
      clientId,
      leadId,
      data.orderType ?? null,
      data.companyType ?? null,
      data.engagementType ?? null,
      data.ppsnAvailable ?? null,
      data.eeaDirector ?? null,
      data.bondRequired ?? null,
      data.corporateShareholder ?? null,
      data.companyObject ?? null,
      data.stage ?? null,
      data.stageUpdatedAt ?? null,
      data.isDigitalPack ?? null,
      data.serviceType ?? null,
      data.teamName ?? null,
      data.assignedToUserId ?? null,
      data.assignedToName ?? null,
      data.totalInvoice ?? null,
      data.invoiceStatus ?? 'not_applicable',
      data.paymentStatus ?? 'not_required',
      data.status ?? 'not_started',
      data.orderedOn ?? null,
      parentOrderId,
      data.orderGroupingMode ?? 'combined',
    ]
  );
  return toRow(res.rows[0]);
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findByIdForUpdate(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1 FOR UPDATE`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findLatestByLeadId(client, leadId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE lead_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`,
    [leadId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function setDeferAmlUntilFirstOrderFormEdit(client, orderId, value = true) {
  await client.query(
    `UPDATE ${TABLE} SET defer_aml_until_first_order_form_edit = $2, updated_at = NOW() WHERE id = $1`,
    [orderId, !!value]
  );
}

async function setAmlSyncedAfterFirstOrderFormRevision(client, orderId, value = true) {
  await client.query(
    `UPDATE ${TABLE} SET aml_synced_after_first_order_form_revision = $2, updated_at = NOW() WHERE id = $1`,
    [orderId, !!value]
  );
  await client.query(`SELECT recompute_order_status_from_services($1)`, [orderId]);
}

async function setPaAmlSnapshotJson(client, orderId, snapshot) {
  const payload =
    snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : null;
  await client.query(
    `UPDATE ${TABLE} SET pa_aml_snapshot_json = $2::jsonb, updated_at = NOW() WHERE id = $1`,
    [orderId, payload ? JSON.stringify(payload) : null]
  );
}

async function setAmlComplianceRequired(client, orderId, required, decidedByUserId = null) {
  const val = required === true ? true : required === false ? false : null;
  await client.query(
    `UPDATE ${TABLE}
     SET aml_compliance_required = $2::boolean,
         aml_compliance_decided_at = CASE WHEN $2::boolean IS NULL THEN NULL ELSE NOW() END,
         aml_compliance_decided_by_user_id = CASE WHEN $2::boolean IS NULL THEN NULL ELSE $3::uuid END,
         updated_at = NOW()
     WHERE id = $1`,
    [orderId, val, decidedByUserId != null ? normalizeId(decidedByUserId) : null]
  );
}

/**
 * Patch header fields derived from an order-form revision (same columns as buildOrderDataFromMeta output subset).
 */
async function patchHeaderFromOrderForm(client, orderId, patch) {
  const fields = [];
  const params = [];
  let i = 1;
  const push = (col, val) => {
    fields.push(`${col} = $${i}`);
    params.push(val);
    i += 1;
  };
  if (patch.orderType !== undefined) push('order_type', patch.orderType);
  if (patch.companyType !== undefined) push('company_type', patch.companyType);
  if (patch.engagementType !== undefined) push('engagement_type', patch.engagementType);
  if (patch.ppsnAvailable !== undefined) push('ppsn_available', patch.ppsnAvailable);
  if (patch.eeaDirector !== undefined) push('eea_director', patch.eeaDirector);
  if (patch.bondRequired !== undefined) push('bond_required', patch.bondRequired);
  if (patch.corporateShareholder !== undefined) push('corporate_shareholder', patch.corporateShareholder);
  if (patch.companyObject !== undefined) push('company_object', patch.companyObject);
  if (patch.serviceType !== undefined) push('service_type', patch.serviceType);
  if (patch.totalInvoice !== undefined) push('total_invoice', patch.totalInvoice);
  if (fields.length === 0) return findById(client, orderId);
  params.push(orderId);
  await client.query(
    `UPDATE ${TABLE} SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`,
    params
  );
  return findById(client, orderId);
}

async function updateOrderCode(client, id, orderCode) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET order_code = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, orderCode]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Next ORD-{n} from sequence (display code; orders.id stays UUID). */
async function allocateOrderCode(client) {
  const res = await client.query(`SELECT nextval('orders_order_code_seq')::bigint AS n`);
  const n = res.rows[0]?.n != null ? Number(res.rows[0].n) : null;
  return formatOrderCode(n);
}

async function findOrderCodesByIds(client, ids) {
  const normalized = normalizeIds(ids);
  if (!normalized.length) return new Map();
  const res = await client.query(
    `SELECT id, order_code FROM ${TABLE} WHERE id = ANY($1::uuid[])`,
    [normalized]
  );
  const map = new Map();
  for (const r of res.rows) {
    const key = normalizeId(r.id);
    if (!key) continue;
    const code =
      r.order_code != null && String(r.order_code).trim() !== ''
        ? String(r.order_code).trim()
        : null;
    if (code) map.set(key, code);
  }
  return map;
}

async function updateClientIdForOrder(client, orderId, newClientId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET client_id = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [orderId, newClientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByFilters(client, filters = {}, pagination = {}) {
  const { page = 1, limit = 20 } = pagination;
  const offset = (page - 1) * limit;
  const sortBy = pagination.sortBy || 'created_at';
  const sortOrder = String(pagination.sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const sortMap = {
    created_at: 'o.created_at',
    order_code: 'o.order_code',
    status: 'o.status',
  };
  const sortCol = sortMap[sortBy] || sortMap.created_at;

  const params = [];
  const conditions = [];
  let i = 1;
  if (filters.clientId != null) {
    conditions.push(`o.client_id = $${i}`);
    params.push(filters.clientId);
    i += 1;
  }
  if (filters.status != null && String(filters.status).trim()) {
    conditions.push(`o.status = $${i}`);
    params.push(String(filters.status).trim());
    i += 1;
  }
  if (filters.dateFrom instanceof Date && !Number.isNaN(filters.dateFrom.getTime())) {
    conditions.push(`o.created_at >= $${i}`);
    params.push(filters.dateFrom);
    i += 1;
  }
  if (filters.dateTo instanceof Date && !Number.isNaN(filters.dateTo.getTime())) {
    conditions.push(`o.created_at <= $${i}`);
    params.push(filters.dateTo);
    i += 1;
  }
  if (filters.searchTerm && String(filters.searchTerm).trim()) {
    const term = `%${String(filters.searchTerm).trim()}%`;
    conditions.push(
      `(o.order_code ILIKE $${i} OR c.company_name ILIKE $${i} OR c.contact_name ILIKE $${i} OR c.primary_contact_name ILIKE $${i} OR c.email ILIKE $${i} OR c.client_code ILIKE $${i} OR mc.company_name ILIKE $${i} OR mc.display_name ILIKE $${i} OR mc.email ILIKE $${i} OR mc.client_code ILIKE $${i})`
    );
    params.push(term);
    i += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total ${ORDER_LIST_CLIENT_JOIN}
     ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await client.query(
    `SELECT o.*, c.client_code, c.company_name, c.email AS client_email, c.phone AS client_phone,
            c.contact_name AS client_contact_row, c.primary_contact_name AS client_primary_contact_row,
            ${ORDER_LIST_MANAGED_CLIENT_SELECT.trim()}
     ${ORDER_LIST_CLIENT_JOIN}
     ${where}
     ORDER BY ${sortCol} ${sortOrder}, o.id ${sortOrder}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return {
    rows: res.rows.map(mapOrderSearchRow),
    total: countRes.rows[0].total,
  };
}

function mapOrderSearchRow(r) {
  if (r.managed_client_id != null) {
    const managedDisplay = resolveManagedClientOrderListDisplay({
      clientCode: r.mc_client_code ?? null,
      displayName: r.mc_display_name ?? null,
      companyName: r.mc_company_name ?? null,
      email: r.mc_email ?? null,
      phone: r.mc_phone ?? null,
      metaJson: r.mc_meta_json ?? null,
    });
    return {
      ...toRow(r),
      clientCode: managedDisplay.clientCode ?? r.client_code ?? null,
      clientCompanyName: managedDisplay.clientCompanyName,
      clientEmail: managedDisplay.clientEmail,
      clientPhone: managedDisplay.clientPhone,
      clientContactName: managedDisplay.clientContactName,
    };
  }
  const nameFromContact =
    (r.client_contact_row && String(r.client_contact_row).trim()) ||
    (r.client_primary_contact_row && String(r.client_primary_contact_row).trim()) ||
    null;
  return {
    ...toRow(r),
    clientCode: r.client_code ?? null,
    clientCompanyName: r.company_name ?? null,
    clientEmail: r.client_email ?? null,
    clientPhone: r.client_phone ?? null,
    clientContactName: nameFromContact,
  };
}

/**
 * Fuzzy search orders (q on order_code, order_type, client fields) with optional filters:
 * orderType (One-Off | Ongoing), status (DB snake_case or human labels),
 * assignedToUserId (any active order_service assigned to that user).
 */
async function search(client, searchTerm, filters = {}, pagination = {}) {
  const { orderType, status, assignedToUserId } = filters;
  const { page = 1, limit = 20, sortOrder = 'DESC' } = pagination;
  const offset = (page - 1) * limit;
  const sortOrderSql = String(sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const sortMap = {
    created_at: 'o.created_at',
    order_code: 'o.order_code',
    status: 'o.status',
  };
  const requestedSort = pagination.sortBy || 'created_at';
  const sortByKey = ['created_at', 'order_code', 'status'].includes(String(requestedSort))
    ? String(requestedSort)
    : 'created_at';
  const sortCol = sortMap[sortByKey] || sortMap.created_at;

  const params = [];
  const conditions = [];
  let i = 1;

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  if (term) {
    const pattern = `%${term.replace(/%/g, '\\%')}%`;
    conditions.push(
      `(o.order_code ILIKE $${i} OR o.order_type ILIKE $${i} OR c.company_name ILIKE $${i} OR c.contact_name ILIKE $${i} OR c.primary_contact_name ILIKE $${i} OR c.email ILIKE $${i} OR c.client_code ILIKE $${i} OR mc.company_name ILIKE $${i} OR mc.display_name ILIKE $${i} OR mc.email ILIKE $${i} OR mc.client_code ILIKE $${i})`
    );
    params.push(pattern);
    i += 1;
  }

  if (orderType != null && String(orderType).trim() !== '') {
    conditions.push(`o.order_type = $${i}`);
    params.push(String(orderType).trim());
    i += 1;
  }
  if (status != null && String(status).trim() !== '') {
    conditions.push(`o.status = $${i}`);
    params.push(String(status).trim());
    i += 1;
  }
  if (assignedToUserId != null && Number.isFinite(normalizeId(assignedToUserId))) {
    conditions.push(
      `EXISTS (SELECT 1 FROM order_services osa WHERE osa.order_id = o.id AND osa.assigned_to_user_id = $${i} AND (osa.is_active IS DISTINCT FROM false))`
    );
    params.push(normalizeId(assignedToUserId));
    i += 1;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRes = await client.query(`SELECT COUNT(*)::int AS total ${ORDER_LIST_CLIENT_JOIN} ${where}`, params);

  params.push(limit, offset);
  const res = await client.query(
    `SELECT o.*, c.client_code, c.company_name, c.email AS client_email, c.phone AS client_phone,
            c.contact_name AS client_contact_row, c.primary_contact_name AS client_primary_contact_row,
            ${ORDER_LIST_MANAGED_CLIENT_SELECT.trim()}
     ${ORDER_LIST_CLIENT_JOIN}
     ${where}
     ORDER BY ${sortCol} ${sortOrderSql}, o.id ${sortOrderSql}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return {
    rows: res.rows.map(mapOrderSearchRow),
    total: countRes.rows[0].total,
  };
}

async function listByClientId(client, clientId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE client_id = $1 ORDER BY created_at DESC, id DESC`,
    [clientId]
  );
  return res.rows.map(toRow);
}

async function getKpiCounts(client, startDate, endDate) {
  const res = await client.query(
    `SELECT
       COUNT(*)::int AS all_orders,
       COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress_orders,
       COUNT(*) FILTER (WHERE status = 'not_started')::int AS not_started_orders,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_orders,
       COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders
     FROM ${TABLE}
     WHERE created_at >= $1 AND created_at <= $2`,
    [startDate, endDate]
  );
  const r = res.rows[0];
  return {
    allOrders: r ? r.all_orders : 0,
    inProgressOrders: r ? r.in_progress_orders : 0,
    notStartedOrders: r ? r.not_started_orders : 0,
    completedOrders: r ? r.completed_orders : 0,
    cancelledOrders: r ? r.cancelled_orders : 0,
  };
}

module.exports = {
  toRow,
  create,
  findById,
  findByIdForUpdate,
  findLatestByLeadId,
  setDeferAmlUntilFirstOrderFormEdit,
  setAmlSyncedAfterFirstOrderFormRevision,
  setPaAmlSnapshotJson,
  setAmlComplianceRequired,
  patchHeaderFromOrderForm,
  updateOrderCode,
  allocateOrderCode,
  findOrderCodesByIds,
  updateClientIdForOrder,
  listByFilters,
  search,
  listByClientId,
  getKpiCounts,
};
