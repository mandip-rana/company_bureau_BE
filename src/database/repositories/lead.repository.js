const { query } = require('../index');
const { normalizeId, normalizeIds, isValidId } = require('../../shared/utils/id.util');
const enquiryServiceMappingRepo = require('./enquiry-service-mapping.repository');

const TABLE = 'leads';

/**
 * List/detail label for assignment author. Auto/cron leads have no assigned_by user → "Auto Generated".
 * Manual creates store creator as assigned_by_user_id even when lead is unassigned.
 */
function formatAssignedByLabel(r) {
  if (r.assigned_by_user_id != null) {
    const name = [r.assigned_by_first_name, r.assigned_by_last_name]
      .filter(Boolean)
      .join(' ')
      .trim();
    return name || 'Unknown user';
  }
  if (r.is_auto_assigned === true) return 'Auto Generated';
  if (r.created_via === 'manual' && r.is_auto_assigned === false) {
    return 'Not recorded';
  }
  return 'Auto Generated';
}

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    enquiryId: row.enquiry_id,
    leadCode: row.lead_code,
    leadStage: row.lead_stage,
    lostReason: row.lost_reason,
    isDuplicate: row.is_duplicate,
    convertedToClient: row.converted_to_client,
    clientId: row.client_id ?? null,
    createdAt: row.created_at,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (enquiry_id, lead_code, lead_stage)
     VALUES ($1, $2, $3)
     RETURNING id, enquiry_id, lead_code, lead_stage, created_at`,
    [data.enquiryId, data.leadCode, data.leadStage ?? 'New']
  );
  return toRow(res.rows[0]);
}

async function findByEnquiryId(client, enquiryId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE enquiry_id = $1 LIMIT 1`, [
    enquiryId,
  ]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Batch fetch by ids (for assignment badges). Returns array of toRow, order not guaranteed. */
async function findByIds(client, ids) {
  if (!ids || ids.length === 0) return [];
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = ANY($1::uuid[])`, [ids]);
  return res.rows.map((r) => toRow(r));
}

async function findByIdWithEnquiryAndClient(client, id) {
  const res = await client.query(
    `SELECT l.id, l.enquiry_id, l.lead_code, l.lead_stage, l.created_at, l.converted_to_client, l.client_id AS lead_client_id,
            e.company_name, e.first_name, e.last_name, e.email, e.phone, e.phone_country_code, e.source, e.form_source, e.status AS enquiry_status, e.lead_type, e.is_reliance_letter, e.created_at AS enquiry_created_at,
            e.source_website, e.decision_timeframe, e.description, e.rating, e.last_contact_at, e.followup_date,
            e.assigned_to_user_id, e.assigned_by_user_id, e.department_id,
            e.created_via, e.is_auto_assigned,
            e.is_deleted, e.deleted_on, e.deleted_by_user_id, e.do_not_contact, e.do_not_contact_reason, e.do_not_contact_at, e.do_not_contact_by_user_id, e.lead_lost, e.lead_lost_reason, e.lead_lost_note, e.lead_lost_at, e.lead_lost_by_user_id,
            COALESCE(d.name, d_to.name) AS department_name,
            u_to.first_name AS assigned_to_first_name, u_to.last_name AS assigned_to_last_name,
            u_by.first_name AS assigned_by_first_name, u_by.last_name AS assigned_by_last_name,
            c.id AS client_id, c.client_code, c.email AS client_email, c.primary_contact_name AS client_contact_name
     FROM ${TABLE} l
     JOIN enquiries e ON e.id = l.enquiry_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN users u_to ON u_to.id = e.assigned_to_user_id
     LEFT JOIN departments d_to ON d_to.id = u_to.department_id
     LEFT JOIN users u_by ON u_by.id = e.assigned_by_user_id
     LEFT JOIN clients c ON c.enquiry_id = e.id
     WHERE l.id = $1`,
    [id]
  );
  const r = res.rows[0];
  if (!r) return null;
  const selections = await enquiryServiceMappingRepo.listSelectionsForEnquiry(
    client,
    r.enquiry_id
  );
  return {
    id: r.id,
    enquiryId: r.enquiry_id,
    leadCode: r.lead_code,
    clientId: r.lead_client_id ?? null,
    createdAt: r.created_at,
    companyName: r.company_name,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email,
    phone: r.phone,
    phoneCountryCode: r.phone_country_code ?? '+353',
    source: r.source,
    formSource: r.form_source ?? 'Contact Us Form',
    enquiryStatus: r.enquiry_status,
    leadType: r.lead_type ?? null,
    isRelianceLetter: r.is_reliance_letter === true,
    enquiryCreatedAt: r.enquiry_created_at,
    sourceWebsite: r.source_website ?? 'companyformation.ie',
    decisionTimeframe: r.decision_timeframe ?? '1-3 month',
    description: r.description ?? null,
    rating: r.rating ?? null,
    department: r.department_name ?? null,
    departmentId: r.department_id ?? null,
    assignedToUserId: r.assigned_to_user_id ?? null,
    assignedTo: r.assigned_to_user_id
      ? [r.assigned_to_first_name, r.assigned_to_last_name].filter(Boolean).join(' ').trim() ||
        'Unassigned'
      : 'Unassigned',
    assignedBy: formatAssignedByLabel(r),
    lastContact: r.last_contact_at ?? null,
    followupDate: r.followup_date ?? null,
    isDeleted: r.is_deleted === true,
    deletedOn: r.deleted_on ?? null,
    deletedByUserId: r.deleted_by_user_id ?? null,
    doNotContact: r.do_not_contact === true,
    doNotContactReason: r.do_not_contact_reason ?? null,
    doNotContactAt: r.do_not_contact_at ?? null,
    doNotContactByUserId: r.do_not_contact_by_user_id ?? null,
    leadLost: r.lead_lost === true,
    leadLostReason: r.lead_lost_reason ?? null,
    leadLostNote: r.lead_lost_note ?? null,
    leadLostAt: r.lead_lost_at ?? null,
    leadLostByUserId: r.lead_lost_by_user_id ?? null,
    serviceCategories: selections.serviceCategories,
    serviceTypes: selections.serviceTypes,
    subServices: selections.subServices,
  };
}

async function findByLeadCode(client, leadCode) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE lead_code = $1`, [leadCode]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Leads tied to a client: direct leads.client_id, or same enquiry as the client's originating enquiry.
 */
async function listAssociatedSummariesByClientId(client, clientId) {
  const res = await client.query(
    `SELECT l.id, l.enquiry_id, l.lead_code, l.lead_stage, l.created_at, l.converted_to_client,
            e.first_name, e.last_name, e.source, e.form_source, e.status AS enquiry_status,
            e.assigned_to_user_id,
            u_to.first_name AS assigned_to_first_name, u_to.last_name AS assigned_to_last_name
     FROM ${TABLE} l
     INNER JOIN enquiries e ON e.id = l.enquiry_id
     LEFT JOIN users u_to ON u_to.id = e.assigned_to_user_id
     WHERE (e.is_deleted = false OR e.is_deleted IS NULL)
       AND (
         l.client_id = $1
         OR EXISTS (
           SELECT 1 FROM clients c
           WHERE c.id = $1
             AND c.enquiry_id IS NOT NULL
             AND c.enquiry_id = l.enquiry_id
         )
       )
     ORDER BY l.created_at DESC, l.id DESC`,
    [clientId]
  );
  return res.rows;
}

async function list(client, filters = {}, pagination = {}) {
  const { status, source, dateFrom, dateTo, includeClosed } = filters;
  const { page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC' } = pagination;
  const offset = (page - 1) * limit;
  const validSort = ['created_at', 'lead_stage', 'id'].includes(sortBy) ? sortBy : 'created_at';
  const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';

  const conditions = [];
  const params = [];
  let i = 1;
  if (includeClosed !== true) {
    conditions.push(`(e.is_deleted = false OR e.is_deleted IS NULL)`);
  }
  if (status) {
    conditions.push(`l.lead_stage = $${i}`);
    params.push(status);
    i++;
  }
  if (source) {
    conditions.push(`e.source = $${i}`);
    params.push(source);
    i++;
  }
  if (dateFrom) {
    conditions.push(`l.created_at >= $${i}`);
    params.push(dateFrom);
    i++;
  }
  if (dateTo) {
    conditions.push(`l.created_at <= $${i}`);
    params.push(dateTo);
    i++;
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(limit, offset);
  const limitParam = params.length - 1;
  const offsetParam = params.length;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} l LEFT JOIN enquiries e ON e.id = l.enquiry_id ${where}`,
    params.slice(0, -2)
  );
  const res = await client.query(
    `SELECT l.id, l.enquiry_id, l.lead_code, l.lead_stage, l.created_at, l.converted_to_client,
            e.first_name, e.last_name, e.email, e.phone, e.phone_country_code, e.company_name, e.source, e.form_source, e.status AS enquiry_status, e.lead_type, e.is_reliance_letter,
            e.source_website, e.decision_timeframe, e.description, e.rating, e.last_contact_at, e.followup_date,
            e.assigned_to_user_id, e.assigned_by_user_id, e.department_id,
            e.created_via, e.is_auto_assigned,
            e.is_deleted, e.deleted_on, e.do_not_contact, e.lead_lost, e.lead_lost_reason,
            COALESCE(d.name, d_to.name) AS department_name,
            u_to.first_name AS assigned_to_first_name, u_to.last_name AS assigned_to_last_name,
            u_by.first_name AS assigned_by_first_name, u_by.last_name AS assigned_by_last_name
     FROM ${TABLE} l
     LEFT JOIN enquiries e ON e.id = l.enquiry_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN users u_to ON u_to.id = e.assigned_to_user_id
     LEFT JOIN departments d_to ON d_to.id = u_to.department_id
     LEFT JOIN users u_by ON u_by.id = e.assigned_by_user_id
     ${where}
     ORDER BY l.${validSort} ${order}
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    params
  );
  const rawRows = res.rows;
  const mappedRows = rawRows.map((r) => mapListRow(r));
  const rowsWithServices = await attachServiceSelectionsToLeadRows(client, rawRows, mappedRows);
  return {
    rows: rowsWithServices,
    total: countRes.rows[0].total,
  };
}

async function attachServiceSelectionsToLeadRows(client, rawRows, mappedRows) {
  const enquiryIds = normalizeIds(rawRows.map((r) => r.enquiry_id).filter((id) => id != null));
  let selectionsByEnquiryId = {};
  if (enquiryIds.length) {
    selectionsByEnquiryId = await enquiryServiceMappingRepo.listSelectionsForEnquiries(
      client,
      enquiryIds
    );
  }
  return Promise.all(
    mappedRows.map(async (row, idx) => {
      const enquiryId = rawRows[idx].enquiry_id;
      let sel = enquiryServiceMappingRepo.getSelectionsForEnquiry(selectionsByEnquiryId, enquiryId);
      if (
        !sel.serviceCategories?.length &&
        !sel.serviceTypes?.length &&
        !sel.subServices?.length &&
        (row.clientId || row.id)
      ) {
        const fromOrders = await enquiryServiceMappingRepo.listSelectionsFromClientOrders(client, {
          leadId: row.id,
          clientId: row.clientId,
        });
        if (
          fromOrders.serviceCategories?.length ||
          fromOrders.serviceTypes?.length ||
          fromOrders.subServices?.length
        ) {
          sel = fromOrders;
        }
      }
      return {
        ...row,
        serviceCategories: sel.serviceCategories,
        serviceTypes: sel.serviceTypes,
        subServices: sel.subServices,
      };
    })
  );
}

/** Map a list/search result row to the same shape as list(). */
function mapListRow(r) {
  return {
    id: r.id,
    leadCode: r.lead_code,
    clientId: r.client_id ?? null,
    clientCode: r.client_code ?? null,
    createdAt: r.created_at,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email,
    phone: r.phone,
    phoneCountryCode: r.phone_country_code ?? '+353',
    companyName: r.company_name,
    source: r.source,
    formSource: r.form_source,
    enquiryStatus: r.enquiry_status,
    leadType: r.lead_type ?? null,
    isRelianceLetter: r.is_reliance_letter === true,
    sourceWebsite: r.source_website ?? 'companyformation.ie',
    decisionTimeframe: r.decision_timeframe ?? '1-3 month',
    description: r.description ?? null,
    rating: r.rating ?? null,
    department: r.department_name ?? null,
    assignedTo: r.assigned_to_user_id
      ? [r.assigned_to_first_name, r.assigned_to_last_name].filter(Boolean).join(' ').trim() ||
        'Unassigned'
      : 'Unassigned',
    assignedByUserId: r.assigned_by_user_id ?? null,
    assignedBy: formatAssignedByLabel(r),
    lastContact: r.last_contact_at ?? null,
    followupDate: r.followup_date ?? null,
    isDeleted: r.is_deleted === true,
    deletedOn: r.deleted_on ?? null,
    doNotContact: r.do_not_contact === true,
    leadLost: r.lead_lost === true,
    leadLostReason: r.lead_lost_reason ?? null,
  };
}

/**
 * Search leads: search box matches leadCode, firstName, lastName, email, phone, companyName, description.
 * Filters: enquiryStatus (e.status), source (e.source), assignedBy (e.assigned_by_user_id),
 * assignedTo (e.assigned_to_user_id), assignmentFilter (assigned => has assignee, unassigned => no assignee),
 * closedOnly (e.is_deleted=true), includeClosed (include closed when not closedOnly).
 * sortBy: created_at | lead_stage | id | last_activity (orders by most recent activity per lead; leads with no activity last).
 */
/** Comma-separated or repeated query params → distinct valid UUID strings (skips legacy numeric ids). */
function normalizeOptionIdArray(value) {
  if (!value) return [];
  const arr = Array.isArray(value)
    ? value
    : String(value)
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
  return normalizeIds(arr);
}

async function search(client, searchTerm, filters = {}, pagination = {}) {
  const {
    enquiryStatus,
    source,
    assignedBy,
    assignedTo,
    includeClosed,
    closedOnly,
    assignmentFilter,
    serviceCategory,
    serviceType,
    subService,
  } = filters;
  const { page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC' } = pagination;
  const offset = (page - 1) * limit;
  const validSort = ['created_at', 'lead_stage', 'id', 'last_activity'].includes(sortBy)
    ? sortBy
    : 'created_at';
  const order = sortOrder === 'ASC' ? 'ASC' : 'DESC';
  const sortByLastActivity = validSort === 'last_activity';

  const conditions = [];
  const params = [];
  let i = 1;

  if (closedOnly === true) {
    conditions.push('e.is_deleted = true');
  } else if (includeClosed !== true) {
    conditions.push('(e.is_deleted = false OR e.is_deleted IS NULL)');
  }

  const term = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  const searchPattern = term ? `%${term.replace(/%/g, '\\%')}%` : null;
  if (searchPattern) {
    conditions.push(
      `(l.lead_code ILIKE $${i} OR e.first_name ILIKE $${i} OR e.last_name ILIKE $${i} OR e.email ILIKE $${i} OR e.phone ILIKE $${i} OR e.company_name ILIKE $${i} OR e.description ILIKE $${i})`
    );
    params.push(searchPattern);
    i++;
  }

  if (enquiryStatus != null && String(enquiryStatus).trim() !== '') {
    conditions.push(`e.status = $${i}`);
    params.push(String(enquiryStatus).trim());
    i++;
  }
  if (source != null && String(source).trim() !== '') {
    conditions.push(`e.source = $${i}`);
    params.push(String(source).trim());
    i++;
  }
  if (assignedBy != null && assignedBy !== '') {
    const assignedById = normalizeId(assignedBy);
    if (isValidId(assignedById)) {
      conditions.push(`e.assigned_by_user_id = $${i}`);
      params.push(assignedById);
      i++;
    }
  }
  if (assignedTo != null && assignedTo !== '') {
    const assignedToId = normalizeId(assignedTo);
    if (isValidId(assignedToId)) {
      conditions.push(`e.assigned_to_user_id = $${i}`);
      params.push(assignedToId);
      i++;
    }
  }
  const af = assignmentFilter != null ? String(assignmentFilter).toLowerCase().trim() : '';
  if (af === 'assigned') {
    conditions.push('e.assigned_to_user_id IS NOT NULL');
  } else if (af === 'unassigned') {
    conditions.push('e.assigned_to_user_id IS NULL');
  }

   const categoryIds = normalizeOptionIdArray(serviceCategory);
   if (categoryIds.length) {
     conditions.push(
       `EXISTS (SELECT 1 FROM enquiry_service_categories esc WHERE esc.enquiry_id = e.id AND esc.option_id = ANY($${i}::uuid[]))`
     );
     params.push(categoryIds);
     i++;
   }
   const typeIds = normalizeOptionIdArray(serviceType);
   if (typeIds.length) {
     conditions.push(
       `EXISTS (SELECT 1 FROM enquiry_service_types est WHERE est.enquiry_id = e.id AND est.option_id = ANY($${i}::uuid[]))`
     );
     params.push(typeIds);
     i++;
   }
   const subIds = normalizeOptionIdArray(subService);
   if (subIds.length) {
     conditions.push(
       `EXISTS (SELECT 1 FROM enquiry_sub_services ess WHERE ess.enquiry_id = e.id AND ess.option_id = ANY($${i}::uuid[]))`
     );
     params.push(subIds);
     i++;
   }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  params.push(limit, offset);
  const limitParam = params.length - 1;
  const offsetParam = params.length;

  const lastActivityJoin = sortByLastActivity
    ? ` LEFT JOIN (SELECT entity_id AS lead_id, MAX(created_at) AS last_activity_at FROM activities WHERE entity_type = 'lead' GROUP BY entity_id) last_act ON last_act.lead_id = l.id`
    : '';
  const orderByClause = sortByLastActivity
    ? `ORDER BY last_act.last_activity_at ${order} NULLS LAST, l.id ${order}`
    : `ORDER BY l.${validSort} ${order}`;

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS total FROM ${TABLE} l INNER JOIN enquiries e ON e.id = l.enquiry_id ${where}`,
    params.slice(0, -2)
  );
  const res = await client.query(
    `SELECT l.id, l.enquiry_id, l.lead_code, l.lead_stage, l.created_at, l.converted_to_client,
            e.first_name, e.last_name, e.email, e.phone, e.phone_country_code, e.company_name, e.source, e.form_source, e.status AS enquiry_status, e.lead_type, e.is_reliance_letter,
            e.source_website, e.decision_timeframe, e.description, e.rating, e.last_contact_at, e.followup_date,
            e.assigned_to_user_id, e.assigned_by_user_id, e.department_id, e.created_via, e.is_auto_assigned,
            e.is_deleted, e.deleted_on, e.do_not_contact, e.lead_lost, e.lead_lost_reason,
            c.id AS client_id, c.client_code,
            COALESCE(d.name, d_to.name) AS department_name,
            u_to.first_name AS assigned_to_first_name, u_to.last_name AS assigned_to_last_name,
            u_by.first_name AS assigned_by_first_name, u_by.last_name AS assigned_by_last_name
     FROM ${TABLE} l
     INNER JOIN enquiries e ON e.id = l.enquiry_id
     LEFT JOIN clients c ON c.enquiry_id = e.id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN users u_to ON u_to.id = e.assigned_to_user_id
     LEFT JOIN departments d_to ON d_to.id = u_to.department_id
     LEFT JOIN users u_by ON u_by.id = e.assigned_by_user_id
     ${lastActivityJoin}
     ${where}
     ${orderByClause}
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    params
  );
  const rawRows = res.rows;
  const mappedRows = rawRows.map((r) => mapListRow(r));
  const rowsWithServices = await attachServiceSelectionsToLeadRows(client, rawRows, mappedRows);
  return {
    rows: rowsWithServices,
    total: countRes.rows[0].total,
  };
}

async function update(client, id, data) {
  const lead = await findById(client, id);
  if (!lead) return null;
  const enquiryId = lead.enquiryId;
  const enquiryUpdates = [];
  const enquiryParams = [];
  let ei = 1;
  if (data.first_name !== undefined) {
    enquiryUpdates.push(`first_name = $${ei}`);
    enquiryParams.push(data.first_name);
    ei++;
  }
  if (data.last_name !== undefined) {
    enquiryUpdates.push(`last_name = $${ei}`);
    enquiryParams.push(data.last_name);
    ei++;
  }
  if (data.email !== undefined) {
    enquiryUpdates.push(`email = $${ei}`);
    enquiryParams.push(data.email);
    ei++;
  }
  if (data.phone !== undefined) {
    enquiryUpdates.push(`phone = $${ei}`);
    enquiryParams.push(data.phone);
    ei++;
  }
  if (data.company_name !== undefined) {
    enquiryUpdates.push(`company_name = $${ei}`);
    enquiryParams.push(data.company_name);
    ei++;
  }
  if (data.source !== undefined) {
    enquiryUpdates.push(`source = $${ei}`);
    enquiryParams.push(data.source);
    ei++;
  }
  if (data.form_source !== undefined) {
    enquiryUpdates.push(`form_source = $${ei}`);
    enquiryParams.push(data.form_source);
    ei++;
  }
  if (data.lead_status !== undefined) {
    enquiryUpdates.push(`status = $${ei}`);
    enquiryParams.push(data.lead_status);
    ei++;
  }
  if (data.source_website !== undefined) {
    enquiryUpdates.push(`source_website = $${ei}`);
    enquiryParams.push(data.source_website);
    ei++;
  }
  if (data.decision_timeframe !== undefined) {
    enquiryUpdates.push(`decision_timeframe = $${ei}`);
    enquiryParams.push(data.decision_timeframe);
    ei++;
  }
  if (data.description !== undefined) {
    enquiryUpdates.push(`description = $${ei}`);
    enquiryParams.push(data.description);
    ei++;
  }
  if (data.department_id !== undefined || data.departmentId !== undefined) {
    enquiryUpdates.push(`department_id = $${ei}`);
    enquiryParams.push(data.department_id ?? data.departmentId);
    ei++;
  }
  if (data.assigned_to_user_id !== undefined) {
    enquiryUpdates.push(`assigned_to_user_id = $${ei}`);
    enquiryParams.push(data.assigned_to_user_id);
    ei++;
  }
  if (data.assigned_by_user_id !== undefined) {
    enquiryUpdates.push(`assigned_by_user_id = $${ei}`);
    enquiryParams.push(data.assigned_by_user_id);
    ei++;
  }
  if (enquiryUpdates.length) {
    enquiryParams.push(enquiryId);
    await client.query(
      `UPDATE enquiries SET ${enquiryUpdates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = $${enquiryParams.length}`,
      enquiryParams
    );
  }
  if (data.status !== undefined) {
    await client.query(`UPDATE ${TABLE} SET lead_stage = $1 WHERE id = $2`, [data.status, id]);
  }
  if (data.convertedToClient === true) {
    await client.query(`UPDATE ${TABLE} SET converted_to_client = true WHERE id = $1`, [id]);
  }
  if (data.client_id !== undefined) {
    await client.query(`UPDATE ${TABLE} SET client_id = $1 WHERE id = $2`, [
      data.client_id ?? null,
      id,
    ]);
  }
  return findByIdWithEnquiryAndClient(client, id);
}

/**
 * Get enquiry email for given lead ids (for thread list "to" field when direction is OUTBOUND).
 * Returns array of { leadId, email }; empty if no lead ids.
 */
async function findEmailByLeadIds(client, leadIds) {
  if (!Array.isArray(leadIds) || leadIds.length === 0) return [];
  const res = await client.query(
    `SELECT l.id AS lead_id, e.email FROM ${TABLE} l
     JOIN enquiries e ON e.id = l.enquiry_id
     WHERE l.id = ANY($1::uuid[])`,
    [leadIds]
  );
  return res.rows.map((r) => ({ leadId: normalizeId(r.lead_id), email: r.email ?? null }));
}

/**
 * Find lead id by contact email (enquiry email). For auto-assign: inbound from this email → assign to this lead.
 * When multiple leads exist for the same email, returns the latest created lead only (one thread per conversation).
 * Returns that lead id or null.
 */
async function findLeadIdByEmail(client, email) {
  if (!email || typeof email !== 'string' || !email.trim()) return null;
  const normalized = email.trim().toLowerCase();
  const res = await client.query(
    `SELECT l.id FROM ${TABLE} l
     JOIN enquiries e ON e.id = l.enquiry_id
     WHERE LOWER(TRIM(e.email)) = $1
     ORDER BY l.created_at DESC NULLS LAST, l.id DESC
     LIMIT 1`,
    [normalized]
  );
  return res.rows[0] ? normalizeId(res.rows[0].id) : null;
}

/**
 * Match using the same rules as `normalizeEmailForOrderFormUnlinkedDedupe` (Gmail +alias collapsed).
 * @param {string} dedupeKey - already normalised in application code
 */
async function findLeadIdByDedupeEmail(client, dedupeKey) {
  if (!dedupeKey || typeof dedupeKey !== 'string' || !dedupeKey.trim()) return null;
  const key = dedupeKey.trim().toLowerCase();
  const res = await client.query(
    `SELECT l.id
     FROM ${TABLE} l
     JOIN enquiries e ON e.id = l.enquiry_id
     WHERE (
       CASE
         WHEN RIGHT(LOWER(TRIM(COALESCE(e.email, ''))), 10) = '@gmail.com'
              OR RIGHT(LOWER(TRIM(COALESCE(e.email, ''))), 14) = '@googlemail.com'
         THEN regexp_replace(split_part(LOWER(TRIM(e.email)), '@', 1), '\\+.*$', '')
              || '@'
              || split_part(LOWER(TRIM(e.email)), '@', 2)
         ELSE LOWER(TRIM(e.email))
       END
     ) = $1
     ORDER BY l.created_at DESC NULLS LAST, l.id DESC
     LIMIT 1`,
    [key]
  );
  return res.rows[0] ? normalizeId(res.rows[0].id) : null;
}

/**
 * KPI counts for a date range: total leads, qualified (converted), unassigned.
 * @param {object} client - DB client
 * @param {Date} startDate - inclusive start (start of day)
 * @param {Date} endDate - inclusive end (end of day)
 */
async function getKpiCounts(client, startDate, endDate) {
  const res = await client.query(
    `SELECT
       COUNT(*)::int AS total_leads,
       COUNT(*) FILTER (WHERE l.converted_to_client = true)::int AS qualified_leads,
       COUNT(*) FILTER (WHERE e.assigned_to_user_id IS NULL)::int AS unassigned_leads
     FROM ${TABLE} l
     JOIN enquiries e ON e.id = l.enquiry_id
     WHERE l.created_at >= $1 AND l.created_at <= $2`,
    [startDate, endDate]
  );
  const r = res.rows[0];
  return {
    totalLeads: r ? r.total_leads : 0,
    qualifiedLeads: r ? r.qualified_leads : 0,
    unassignedLeads: r ? r.unassigned_leads : 0,
  };
}

module.exports = {
  create,
  findByEnquiryId,
  findById,
  findByIds,
  findByIdWithEnquiryAndClient,
  findByLeadCode,
  listAssociatedSummariesByClientId,
  findEmailByLeadIds,
  findLeadIdByEmail,
  findLeadIdByDedupeEmail,
  getKpiCounts,
  list,
  search,
  update,
  toRow,
};
