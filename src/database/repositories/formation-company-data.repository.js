const { requireId, parseOptionalId } = require('../../shared/utils/id.util.js');

const TABLE = 'formation_company_data';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    orderFormRequestId: row.order_form_request_id,
    companyType: row.company_type ?? null,
    directors: row.directors ?? null,
    shareholders: row.shareholders ?? null,
    hasCorporateShareholder: row.has_corporate_shareholder ?? null,
    hasEeaDirector: row.has_eea_director ?? null,
    ppsnProvided: row.ppsn_provided ?? null,
    amlFlags: row.aml_flags ?? null,
    clientType: row.client_type ?? null,
    hasRelianceLetter: row.has_reliance_letter ?? null,
    bondRequired: row.bond_required ?? null,
    companyName: row.company_name ?? null,
    formationSubtype: row.formation_subtype ?? null,
    derivedFlags: row.derived_flags ?? null,
    beneficialOwners: row.beneficial_owners ?? null,
    numBeneficialOwners:
      row.num_beneficial_owners != null ? Number(row.num_beneficial_owners) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function create(client, data) {
  const leadId = requireId(data.leadId, 'lead_id');
  const orderFormRequestId = requireId(data.orderFormRequestId, 'order_form_request_id');

  const directors = data.directors == null ? null : JSON.stringify(data.directors);
  const shareholders = data.shareholders == null ? null : JSON.stringify(data.shareholders);
  const beneficialOwners =
    data.beneficialOwners == null ? null : JSON.stringify(data.beneficialOwners);
  const amlFlags = data.amlFlags == null ? null : JSON.stringify(data.amlFlags);
  const derivedFlags = data.derivedFlags == null ? null : JSON.stringify(data.derivedFlags);
  const res = await client.query(
    `INSERT INTO ${TABLE}
      (lead_id, order_form_request_id, company_type, directors, shareholders, beneficial_owners, num_beneficial_owners,
       has_corporate_shareholder, has_eea_director, ppsn_provided, aml_flags,
       client_type, has_reliance_letter, bond_required, company_name, formation_subtype, derived_flags)
     VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16, $17::jsonb)
     RETURNING *`,
    [
      leadId,
      orderFormRequestId,
      data.companyType ?? null,
      directors,
      shareholders,
      beneficialOwners,
      data.numBeneficialOwners ?? null,
      data.hasCorporateShareholder ?? null,
      data.hasEeaDirector ?? null,
      data.ppsnProvided ?? null,
      amlFlags,
      data.clientType ?? null,
      data.hasRelianceLetter ?? null,
      data.bondRequired ?? null,
      data.companyName ?? null,
      data.formationSubtype ?? null,
      derivedFlags,
    ]
  );
  return toRow(res.rows[0]);
}

async function findLatestByLead(client, leadId) {
  const lid = requireId(leadId, 'lead_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE lead_id = $1::uuid
     ORDER BY created_at DESC, id DESC
     LIMIT 1`,
    [lid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Latest formation row for a CRM client: any lead tied to this client_id or to the same enquiry.
 */
async function findLatestForCrmClient(dbClient, clientId, enquiryId) {
  const cid = requireId(clientId, 'client_id');
  const eid = enquiryId != null && enquiryId !== '' ? parseOptionalId(enquiryId) : null;
  const res = await dbClient.query(
    `SELECT f.* FROM ${TABLE} f
     INNER JOIN leads l ON l.id = f.lead_id
     WHERE l.client_id = $1::uuid
        OR ($2::uuid IS NOT NULL AND l.enquiry_id = $2::uuid)
     ORDER BY f.created_at DESC, f.id DESC
     LIMIT 1`,
    [cid, eid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  create,
  findLatestByLead,
  findLatestForCrmClient,
};
