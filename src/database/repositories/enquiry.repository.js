const { query } = require('../index');

const TABLE = 'enquiries';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadCode: row.lead_code,
    companyName: row.company_name,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    phoneCountryCode: row.phone_country_code ?? '+353',
    source: row.source,
    formSource: row.form_source,
    status: row.status,
    sourceWebsite: row.source_website,
    decisionTimeframe: row.decision_timeframe,
    description: row.description,
    departmentId: row.department_id ?? null,
    rating: row.rating,
    createdVia: row.created_via,
    isAutoAssigned: row.is_auto_assigned,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDeleted: row.is_deleted === true,
    deletedOn: row.deleted_on ?? null,
    deletedByUserId: row.deleted_by_user_id ?? null,
    doNotContact: row.do_not_contact === true,
    doNotContactReason: row.do_not_contact_reason ?? null,
    doNotContactAt: row.do_not_contact_at ?? null,
    doNotContactByUserId: row.do_not_contact_by_user_id ?? null,
    leadLost: row.lead_lost === true,
    leadLostReason: row.lead_lost_reason ?? null,
    leadLostNote: row.lead_lost_note ?? null,
    leadLostAt: row.lead_lost_at ?? null,
    leadLostByUserId: row.lead_lost_by_user_id ?? null,
    leadType: row.lead_type ?? null,
    isRelianceLetter: row.is_reliance_letter === true,
  };
}

async function create(client, data) {
  const res = await client.query(
    `INSERT INTO ${TABLE} (lead_code, company_name, first_name, last_name, email, phone, phone_country_code, source, form_source, status, source_website, decision_timeframe, description, department_id, assigned_to_user_id, assigned_by_user_id, created_via, is_auto_assigned)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     RETURNING id, lead_code, company_name, first_name, last_name, email, phone, phone_country_code, source, form_source, status, lead_type, created_via, is_auto_assigned, created_at`,
    [
      data.leadCode ?? null,
      data.companyName ?? 'TBD',
      data.firstName ?? null,
      data.lastName ?? null,
      data.email ?? null,
      data.phone ?? null,
      data.phoneCountryCode ?? '+353',
      data.source ?? null,
      data.formSource ?? null,
      data.status ?? 'New Lead',
      data.sourceWebsite ?? 'companyformation.ie',
      data.decisionTimeframe ?? '1-3 month',
      data.description ?? null,
      data.departmentId ?? null,
      data.assignedToUserId ?? null,
      data.assignedByUserId ?? null,
      data.createdVia ?? null,
      data.isAutoAssigned ?? false,
    ]
  );
  return toRow(res.rows[0]);
}

/**
 * Find enquiry by email created within last N hours (for duplicate check).
 */
async function findByEmailCreatedSince(client, email, hoursAgo = 24) {
  const res = await client.query(
    `SELECT id, email, created_at FROM ${TABLE} WHERE email = $1 AND created_at > NOW() - INTERVAL '1 hour' * $2 ORDER BY created_at DESC LIMIT 1`,
    [email, hoursAgo]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findById(client, id) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [id]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateRating(client, enquiryId, rating) {
  const res = await client.query(
    `UPDATE ${TABLE} SET rating = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, rating, updated_at`,
    [enquiryId, rating]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function updateAssignment(client, enquiryId, data) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET department_id = $2,
         assigned_to_user_id = $3,
         assigned_by_user_id = $4,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    [enquiryId, data.departmentId ?? null, data.assignedToUserId ?? null, data.assignedByUserId ?? null]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Update status of an enquiry (lead_status_enum: e.g. 'Contacted', 'Order Form Sent').
 */
async function updateStatus(client, enquiryId, status) {
  if (!status || typeof status !== 'string' || !status.trim()) return;
  await client.query(
    `UPDATE ${TABLE} SET status = $2::lead_status_enum, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [enquiryId, status.trim()]
  );
}

/**
 * Set enquiry status and lead_type in one update (e.g. PA onboarding send).
 * @param {string|null|undefined} leadType - e.g. 'PA Client'; null clears / sets SQL NULL
 * @param {object} [patch] - optional { isRelianceLetter: boolean } updates is_reliance_letter when provided
 */
async function updateStatusAndLeadType(client, enquiryId, status, leadType, patch = {}) {
  if (!status || typeof status !== 'string' || !status.trim()) return;
  const lt = leadType === undefined ? null : leadType;
  const ltVal = lt === '' ? null : lt;
  if (patch.isRelianceLetter !== undefined) {
    await client.query(
      `UPDATE ${TABLE}
       SET status = $2::lead_status_enum, lead_type = $3, is_reliance_letter = $4, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, status.trim(), ltVal, patch.isRelianceLetter === true]
    );
  } else {
    await client.query(
      `UPDATE ${TABLE}
       SET status = $2::lead_status_enum, lead_type = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, status.trim(), ltVal]
    );
  }
}

/**
 * Update lead_type and is_reliance_letter from order-form PA/AML answers (does not change status).
 */
async function updateLeadClassification(client, enquiryId, { leadType, isRelianceLetter } = {}) {
  if (leadType === undefined && isRelianceLetter === undefined) return;
  const ltVal = leadType === undefined || leadType === '' ? null : leadType;
  if (isRelianceLetter !== undefined) {
    await client.query(
      `UPDATE ${TABLE}
       SET lead_type = COALESCE($2, lead_type),
           is_reliance_letter = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, ltVal, isRelianceLetter === true]
    );
  } else {
    await client.query(
      `UPDATE ${TABLE}
       SET lead_type = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, ltVal]
    );
  }
}

/**
 * Update followup_date for an enquiry (driven by next pending task for the lead).
 * @param {object} client - DB client
 * @param {number} enquiryId - enquiries.id
 * @param {Date|string|null} date - followup date (date part used); null clears it
 */
async function updateFollowupDate(client, enquiryId, date) {
  const dateVal =
    date == null ? null : typeof date === 'string' ? date : date.toISOString().slice(0, 10);
  await client.query(
    `UPDATE ${TABLE} SET followup_date = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [enquiryId, dateVal]
  );
}

/**
 * Set Do not contact on enquiry (reason + who confirmed).
 */
async function updateDoNotContact(client, enquiryId, reason, byUserId) {
  await client.query(
    `UPDATE ${TABLE}
     SET do_not_contact = true, do_not_contact_reason = $2, do_not_contact_at = now(), do_not_contact_by_user_id = $3, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [enquiryId, reason ?? null, byUserId ?? null]
  );
}

/**
 * Set Lead lost on enquiry (reason, note, and optionally do_not_contact).
 */
async function updateLeadLost(client, enquiryId, data) {
  const { lostReason, note, doNotContact, byUserId } = data;
  if (doNotContact) {
    await client.query(
      `UPDATE ${TABLE}
       SET lead_lost = true, lead_lost_reason = $2, lead_lost_note = $3, lead_lost_at = now(), lead_lost_by_user_id = $4,
           do_not_contact = true, do_not_contact_reason = $3, do_not_contact_at = now(), do_not_contact_by_user_id = $4,
           status = 'Lost Lead', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, lostReason ?? null, note ?? null, byUserId ?? null]
    );
  } else {
    await client.query(
      `UPDATE ${TABLE}
       SET lead_lost = true, lead_lost_reason = $2, lead_lost_note = $3, lead_lost_at = now(), lead_lost_by_user_id = $4,
           status = 'Lost Lead', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [enquiryId, lostReason ?? null, note ?? null, byUserId ?? null]
    );
  }
}

/**
 * Soft delete (Close Lead / Archived).
 */
async function updateCloseLead(client, enquiryId, byUserId) {
  await client.query(
    `UPDATE ${TABLE}
     SET is_deleted = true, deleted_on = now(), deleted_by_user_id = $2, status = 'Archived', updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [enquiryId, byUserId ?? null]
  );
}

/**
 * Revert Do not contact: clear do_not_contact and related fields.
 */
async function revertDoNotContact(client, enquiryId) {
  await client.query(
    `UPDATE ${TABLE}
     SET do_not_contact = false, do_not_contact_reason = null, do_not_contact_at = null, do_not_contact_by_user_id = null, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [enquiryId]
  );
}

/**
 * Revert Close Lead (restore): clear soft delete and restore status.
 */
async function revertCloseLead(client, enquiryId) {
  await client.query(
    `UPDATE ${TABLE}
     SET is_deleted = false, deleted_on = null, deleted_by_user_id = null, status = 'New Lead', updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [enquiryId]
  );
}

/**
 * Revert Lead lost: clear lead_lost and related fields, restore status.
 */
async function revertLeadLost(client, enquiryId) {
  await client.query(
    `UPDATE ${TABLE}
     SET lead_lost = false, lead_lost_reason = null, lead_lost_note = null, lead_lost_at = null, lead_lost_by_user_id = null, status = 'New Lead', updated_at = CURRENT_TIMESTAMP
     WHERE id = $1`,
    [enquiryId]
  );
}

module.exports = {
  create,
  findByEmailCreatedSince,
  findById,
  updateRating,
  updateAssignment,
  updateStatus,
  updateStatusAndLeadType,
  updateLeadClassification,
  updateFollowupDate,
  updateDoNotContact,
  updateLeadLost,
  updateCloseLead,
  revertDoNotContact,
  revertCloseLead,
  revertLeadLost,
  toRow,
};
