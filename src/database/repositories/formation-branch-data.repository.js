const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'formation_branch_data';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    orderId: row.order_id != null ? normalizeId(row.order_id) : null,
    leadId: row.lead_id != null ? normalizeId(row.lead_id) : null,
    orderFormRequestId:
      row.order_form_request_id != null ? normalizeId(row.order_form_request_id) : null,
    parentCompanyLegalName: row.parent_company_legal_name ?? null,
    businessNameIreland: row.business_name_ireland ?? null,
    parentJurisdiction: row.parent_jurisdiction ?? null,
    parentRegistrationNumber: row.parent_registration_number ?? null,
    rawPayloadJson: row.raw_payload_json ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * @param {object} client - pg client
 * @param {object} data
 * @param {number} data.orderId
 * @param {number|null} [data.leadId]
 * @param {number|null} [data.orderFormRequestId]
 * @param {string|null} [data.parentCompanyLegalName]
 * @param {string|null} [data.businessNameIreland]
 * @param {string|null} [data.parentJurisdiction]
 * @param {string|null} [data.parentRegistrationNumber]
 * @param {object|null} [data.rawPayloadJson]
 */
async function create(client, data) {
  const raw =
    data.rawPayloadJson != null && typeof data.rawPayloadJson === 'object'
      ? JSON.stringify(data.rawPayloadJson)
      : data.rawPayloadJson ?? null;
  const res = await client.query(
    `INSERT INTO ${TABLE} (
       order_id, lead_id, order_form_request_id,
       parent_company_legal_name, business_name_ireland, parent_jurisdiction, parent_registration_number,
       raw_payload_json
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING *`,
    [
      data.orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.parentCompanyLegalName ?? null,
      data.businessNameIreland ?? null,
      data.parentJurisdiction ?? null,
      data.parentRegistrationNumber ?? null,
      raw,
    ]
  );
  return mapRow(res.rows[0]);
}

async function findByOrderId(client, orderId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE order_id = $1 LIMIT 1`, [orderId]);
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

/**
 * Overwrite branch snapshot after CRM revision (one row per order).
 */
async function updateByOrderId(client, orderId, data) {
  const raw =
    data.rawPayloadJson != null && typeof data.rawPayloadJson === 'object'
      ? JSON.stringify(data.rawPayloadJson)
      : data.rawPayloadJson ?? null;
  const res = await client.query(
    `UPDATE ${TABLE} SET
       lead_id = COALESCE($2, lead_id),
       order_form_request_id = COALESCE($3, order_form_request_id),
       parent_company_legal_name = $4,
       business_name_ireland = $5,
       parent_jurisdiction = $6,
       parent_registration_number = $7,
       raw_payload_json = $8::jsonb,
       updated_at = NOW()
     WHERE order_id = $1
     RETURNING *`,
    [
      orderId,
      data.leadId ?? null,
      data.orderFormRequestId ?? null,
      data.parentCompanyLegalName ?? null,
      data.businessNameIreland ?? null,
      data.parentJurisdiction ?? null,
      data.parentRegistrationNumber ?? null,
      raw,
    ]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

module.exports = {
  create,
  findByOrderId,
  updateByOrderId,
  mapRow,
};
