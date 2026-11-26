const { normalizeId, parseOptionalId, isPresentId, isValidId } = require('../../shared/utils/id.util.js');
const { normalizeOrderServiceType } = require('../../shared/utils/order-service-type.util');

const TABLE = 'public.order_services';

function toRow(row) {
  if (!row) return null;
  return {
    id: normalizeId(row.id),
    orderId: normalizeId(row.order_id),
    serviceKey: row.service_key,
    serviceName: row.service_name,
    serviceType: normalizeOrderServiceType(row.service_type) ?? row.service_type ?? null,
    teamId: row.department_id ?? row.team_id ?? row.department_ref_id ?? null,
    assignedToUserId: row.assigned_to_user_id ?? null,
    templateId: row.template_id ?? null,
    templateVersion: row.template_version ?? 1,
    serviceCost: row.service_cost != null ? Number(row.service_cost) : null,
    status: row.status,
    currentStageInstanceId: row.current_stage_instance_id ?? null,
    rawSourceJson: row.raw_source_json ?? null,
    isActive: row.is_active === undefined ? true : row.is_active === true,
    provisionSource: row.provision_source ?? 'order_form',
    triggeredByOrderServiceId:
      row.triggered_by_order_service_id != null
        ? normalizeId(row.triggered_by_order_service_id)
        : null,
    companyNo: row.company_no != null ? String(row.company_no).trim() || null : null,
    ipn: row.ipn != null ? String(row.ipn).trim() || null : null,
    isCompanyIncorporated: row.is_company_incorporated === true,
    assignedShelfDirectorId:
      row.assigned_shelf_director_id != null ? String(row.assigned_shelf_director_id) : null,
    dateOfIncorporation:
      row.date_of_incorporation != null
        ? row.date_of_incorporation instanceof Date
          ? row.date_of_incorporation.toISOString().slice(0, 10)
          : String(row.date_of_incorporation).slice(0, 10)
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const UUID_INSERT_COLUMNS = new Set([
  'order_id',
  'template_id',
  'assigned_to_user_id',
  'team_id',
  'department_id',
  'triggered_by_order_service_id',
]);

function sqlPlaceholder(index, columnName, { jsonb = false } = {}) {
  if (jsonb) return `$${index}::jsonb`;
  if (UUID_INSERT_COLUMNS.has(columnName)) return `$${index}::uuid`;
  return `$${index}`;
}

async function resolveOrderServiceDepartmentColumn(client) {
  const res = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'order_services'
       AND column_name IN ('department_id', 'team_id')
     ORDER BY CASE column_name WHEN 'team_id' THEN 0 WHEN 'department_id' THEN 1 END`
  );
  return res.rows[0]?.column_name ?? null;
}

async function create(client, data) {
  const departmentColumn = await resolveOrderServiceDepartmentColumn(client);
  const columns = [];
  const values = [];
  const params = [];
  let i = 1;

  const add = (column, value, opts = {}) => {
    columns.push(column);
    values.push(sqlPlaceholder(i, column, opts));
    params.push(value);
    i += 1;
  };

  add('order_id', data.orderId != null ? normalizeId(data.orderId) : null);
  add('service_key', data.serviceKey);
  add('service_name', data.serviceName);
  add('service_type', normalizeOrderServiceType(data.serviceType) ?? data.serviceType ?? null);

  if (departmentColumn) {
    add(departmentColumn, data.teamId != null ? parseOptionalId(data.teamId) : null);
  }

  add('assigned_to_user_id', data.assignedToUserId != null ? parseOptionalId(data.assignedToUserId) : null);
  add('template_id', data.templateId != null ? parseOptionalId(data.templateId) : null);
  add('template_version', data.templateVersion ?? 1);
  add('service_cost', data.serviceCost ?? null);
  add('status', data.status ?? 'active');
  add(
    'raw_source_json',
    data.rawSourceJson == null ? null : JSON.stringify(data.rawSourceJson),
    { jsonb: true }
  );

  if (data.provisionSource != null && String(data.provisionSource).trim() !== '') {
    add('provision_source', String(data.provisionSource).trim());
  }
  if (data.triggeredByOrderServiceId != null && isPresentId(data.triggeredByOrderServiceId)) {
    add('triggered_by_order_service_id', normalizeId(data.triggeredByOrderServiceId));
  }

  const res = await client.query(
    `INSERT INTO ${TABLE} (${columns.join(', ')})
     VALUES (${values.join(', ')})
     RETURNING *`,
    params
  );

  return toRow(res.rows[0]);
}

async function updateCurrentStage(client, serviceId, stageInstanceId) {
  await client.query(
    `UPDATE ${TABLE}
     SET current_stage_instance_id = $2, updated_at = NOW()
     WHERE id = $1`,
    [serviceId, stageInstanceId]
  );
}

/**
 * Assign user and optionally set department/team ref column (whichever exists on order_services).
 * @param {{ set: boolean, value: number|null }} departmentRefUpdate - `set: false` leaves ref column unchanged.
 */
async function updateAssignedUserAndDepartmentRef(
  client,
  serviceId,
  assignedToUserId,
  departmentRefUpdate = { set: false, value: null }
) {
  const deptCol = await resolveOrderServiceDepartmentColumn(client);
  if (deptCol && departmentRefUpdate && departmentRefUpdate.set === true) {
    const refVal =
      departmentRefUpdate.value == null || departmentRefUpdate.value === ''
        ? null
        : parseOptionalId(departmentRefUpdate.value);
    const res = await client.query(
      `UPDATE ${TABLE}
       SET assigned_to_user_id = $2,
           ${deptCol} = $3,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [serviceId, assignedToUserId, refVal]
    );
    return res.rows[0];
  }
  const res = await client.query(
    `UPDATE ${TABLE}
     SET assigned_to_user_id = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [serviceId, assignedToUserId]
  );
  return res.rows[0];
}

async function updateStatus(client, serviceId, status) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = $2, updated_at = NOW()
     WHERE id = $1`,
    [serviceId, status]
  );
}

async function setIsActive(client, serviceId, isActive) {
  await client.query(
    `UPDATE ${TABLE} SET is_active = $2, updated_at = NOW() WHERE id = $1`,
    [serviceId, !!isActive]
  );
}

async function updateLineItemForRevision(client, serviceId, data) {
  const fields = [];
  const params = [];
  let i = 1;
  if (data.serviceName !== undefined) {
    fields.push(`service_name = $${i}`);
    params.push(data.serviceName);
    i += 1;
  }
  if (data.serviceType !== undefined) {
    fields.push(`service_type = $${i}`);
    params.push(normalizeOrderServiceType(data.serviceType) ?? data.serviceType);
    i += 1;
  }
  if (data.serviceCost !== undefined) {
    fields.push(`service_cost = $${i}`);
    params.push(data.serviceCost);
    i += 1;
  }
  if (data.rawSourceJson !== undefined) {
    fields.push(`raw_source_json = $${i}::jsonb`);
    params.push(data.rawSourceJson == null ? null : JSON.stringify(data.rawSourceJson));
    i += 1;
  }
  if (data.isActive !== undefined) {
    fields.push(`is_active = $${i}`);
    params.push(!!data.isActive);
    i += 1;
  }
  if (data.teamId !== undefined) {
    const departmentColumn = await resolveOrderServiceDepartmentColumn(client);
    if (departmentColumn) {
      fields.push(`${departmentColumn} = $${i}`);
      params.push(data.teamId);
      i += 1;
    }
  }
  if (data.assignedToUserId !== undefined) {
    fields.push(`assigned_to_user_id = $${i}`);
    params.push(data.assignedToUserId);
    i += 1;
  }
  if (fields.length === 0) return findById(client, serviceId);
  params.push(serviceId);
  await client.query(
    `UPDATE ${TABLE} SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${i}`,
    params
  );
  return findById(client, serviceId);
}

async function hasCompletedService(client, orderId) {
  const res = await client.query(
    `SELECT 1 FROM ${TABLE} WHERE order_id = $1 AND status = 'completed' LIMIT 1`,
    [orderId]
  );
  return (res.rowCount ?? 0) > 0;
}

async function findById(client, serviceId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [serviceId]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Partial update of company_no / date_of_incorporation scoped by order_id + id.
 * Pass `undefined` to leave a column unchanged; pass `null` or '' to set NULL (for company_no empty string -> null).
 */
async function updateCompanyIncorporationByOrderScope(client, orderId, serviceId, patch) {
  const fields = [];
  const params = [];
  let i = 1;
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'companyNo')) {
    const v = patch.companyNo;
    const stored =
      v == null || v === '' || (typeof v === 'string' && !String(v).trim())
        ? null
        : String(v).trim().slice(0, 64);
    fields.push(`company_no = $${i}`);
    params.push(stored);
    i += 1;
  }
  if (
    patch &&
    Object.prototype.hasOwnProperty.call(patch, 'dateOfIncorporation') &&
    patch.dateOfIncorporation !== undefined
  ) {
    fields.push(`date_of_incorporation = $${i}`);
    params.push(patch.dateOfIncorporation);
    i += 1;
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'isCompanyIncorporated')) {
    fields.push(`is_company_incorporated = $${i}`);
    params.push(patch.isCompanyIncorporated === true);
    i += 1;
  }
  if (fields.length === 0) {
    const res = await client.query(
      `SELECT * FROM ${TABLE} WHERE id = $1 AND order_id = $2 LIMIT 1`,
      [serviceId, orderId]
    );
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }
  params.push(serviceId, orderId);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ${fields.join(', ')}, updated_at = NOW()
     WHERE id = $${i} AND order_id = $${i + 1}
     RETURNING *`,
    params
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Partial update of ipn scoped by order_id + id.
 * Pass `undefined` to leave unchanged; pass `null` or '' to set NULL.
 */
async function updateServiceCostByOrderScope(client, orderId, serviceId, serviceCost, rawSourceJson) {
  const cost =
    serviceCost != null && Number.isFinite(Number(serviceCost))
      ? Number(Number(serviceCost).toFixed(2))
      : null;
  if (rawSourceJson !== undefined) {
    const res = await client.query(
      `UPDATE ${TABLE}
       SET service_cost = $1,
           raw_source_json = $2::jsonb,
           updated_at = NOW()
       WHERE id = $3 AND order_id = $4
       RETURNING *`,
      [
        cost,
        rawSourceJson == null ? null : JSON.stringify(rawSourceJson),
        serviceId,
        orderId,
      ]
    );
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }
  const res = await client.query(
    `UPDATE ${TABLE}
     SET service_cost = $1, updated_at = NOW()
     WHERE id = $2 AND order_id = $3
     RETURNING *`,
    [cost, serviceId, orderId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateIpnByOrderScope(client, orderId, serviceId, patch) {
  if (!patch || !Object.prototype.hasOwnProperty.call(patch, 'ipn')) {
    const res = await client.query(
      `SELECT * FROM ${TABLE} WHERE id = $1 AND order_id = $2 LIMIT 1`,
      [serviceId, orderId]
    );
    return res.rows[0] ? toRow(res.rows[0]) : null;
  }
  const v = patch.ipn;
  const stored =
    v == null || v === '' || (typeof v === 'string' && !String(v).trim())
      ? null
      : String(v).trim().slice(0, 64);
  const res = await client.query(
    `UPDATE ${TABLE}
     SET ipn = $1, updated_at = NOW()
     WHERE id = $2 AND order_id = $3
     RETURNING *`,
    [stored, serviceId, orderId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function lockOrderServiceRowForUpdate(client, orderId, serviceId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE id = $1 AND order_id = $2 FOR UPDATE`,
    [serviceId, orderId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Set assigned_shelf_director_id (nullable). Scoped by order_id + id.
 */
async function updateAssignedShelfDirectorByOrderScope(client, orderId, serviceId, assignedShelfDirectorId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET assigned_shelf_director_id = $1, updated_at = NOW()
     WHERE id = $2 AND order_id = $3
     RETURNING *`,
    [assignedShelfDirectorId, serviceId, orderId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

function formatPortfolioDateColumn(raw) {
  if (raw == null) return null;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  const s = String(raw).trim();
  return s ? s.slice(0, 10) : null;
}

function mapListRow(r) {
  return {
    ...toRow(r),
    hasPortfolio: r.has_portfolio === true,
    ard: formatPortfolioDateColumn(r.portfolio_ard),
    ardDeadline: formatPortfolioDateColumn(r.portfolio_ard_deadline),
    teamName: r.team_name ?? null,
    assignedToName: r.assigned_to_user_id
      ? [r.assigned_to_first_name, r.assigned_to_last_name].filter(Boolean).join(' ').trim() || null
      : null,
  };
}

const PORTFOLIO_EXISTS_SQL = `EXISTS (
  SELECT 1 FROM public.service_portfolios sp
  WHERE sp.order_service_id = os.id
)`;

async function listByOrderId(client, orderId) {
  const departmentColumn = await resolveOrderServiceDepartmentColumn(client);
  const departmentRefSelect = departmentColumn
    ? `os.${departmentColumn} AS department_ref_id`
    : `NULL::uuid AS department_ref_id`;
  const departmentJoinCondition = departmentColumn ? `d.id = os.${departmentColumn}` : 'FALSE';
  const res = await client.query(
    `SELECT os.*,
            ${departmentRefSelect},
            (${PORTFOLIO_EXISTS_SQL}) AS has_portfolio,
            sp.ard AS portfolio_ard,
            sp.ard_deadline AS portfolio_ard_deadline,
            d.name AS team_name,
            u.first_name AS assigned_to_first_name,
            u.last_name AS assigned_to_last_name
     FROM ${TABLE} os
     LEFT JOIN public.service_portfolios sp ON sp.order_service_id = os.id
     LEFT JOIN departments d ON ${departmentJoinCondition}
     LEFT JOIN users u ON u.id = os.assigned_to_user_id
     WHERE os.order_id = $1
     ORDER BY os.created_at ASC, os.id ASC`,
    [orderId]
  );
  return res.rows.map(mapListRow);
}

/** Same row shape as listByOrderId, for many orders in one query (order list enrichment). */
async function listByOrderIds(client, orderIds) {
  const ids = [
    ...new Set((orderIds || []).map((x) => normalizeId(x)).filter((id) => isValidId(id))),
  ];
  if (ids.length === 0) return [];
  const departmentColumn = await resolveOrderServiceDepartmentColumn(client);
  const departmentRefSelect = departmentColumn
    ? `os.${departmentColumn} AS department_ref_id`
    : `NULL::uuid AS department_ref_id`;
  const departmentJoinCondition = departmentColumn ? `d.id = os.${departmentColumn}` : 'FALSE';
  const res = await client.query(
    `SELECT os.*,
            ${departmentRefSelect},
            (${PORTFOLIO_EXISTS_SQL}) AS has_portfolio,
            sp.ard AS portfolio_ard,
            sp.ard_deadline AS portfolio_ard_deadline,
            d.name AS team_name,
            u.first_name AS assigned_to_first_name,
            u.last_name AS assigned_to_last_name
     FROM ${TABLE} os
     LEFT JOIN public.service_portfolios sp ON sp.order_service_id = os.id
     LEFT JOIN departments d ON ${departmentJoinCondition}
     LEFT JOIN users u ON u.id = os.assigned_to_user_id
     WHERE os.order_id = ANY($1::uuid[])
     ORDER BY os.order_id ASC, os.created_at ASC, os.id ASC`,
    [ids]
  );
  return res.rows.map(mapListRow);
}

/**
 * Latest order service (by updated/created) for a client with incorporation data populated.
 */
async function findLatestIncorporationByClientId(client, clientId) {
  const res = await client.query(
    `SELECT os.*
     FROM ${TABLE} os
     INNER JOIN orders o ON o.id = os.order_id
     WHERE o.client_id = $1
       AND (
         (os.company_no IS NOT NULL AND BTRIM(os.company_no) <> '')
         OR os.date_of_incorporation IS NOT NULL
       )
     ORDER BY COALESCE(os.updated_at, os.created_at) DESC, os.id DESC
     LIMIT 1`,
    [clientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  create,
  updateCurrentStage,
  updateAssignedUserAndDepartmentRef,
  updateStatus,
  setIsActive,
  updateLineItemForRevision,
  hasCompletedService,
  findById,
  updateCompanyIncorporationByOrderScope,
  updateServiceCostByOrderScope,
  updateIpnByOrderScope,
  lockOrderServiceRowForUpdate,
  updateAssignedShelfDirectorByOrderScope,
  listByOrderId,
  listByOrderIds,
  findLatestIncorporationByClientId,
};
