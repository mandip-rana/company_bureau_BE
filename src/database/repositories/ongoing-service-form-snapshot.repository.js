const { normalizeId } = require('../../shared/utils/id.util.js');

const TABLE = 'public.ongoing_service_form_snapshots';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderServiceId: row.order_service_id,
    clientId: row.client_id,
    orderId: row.order_id,
    serviceKey: row.service_key,
    metaJson: row.meta_json ?? {},
    companyName: row.company_name ?? null,
    companyRegistrationNumber: row.company_registration_number ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function pickCompanyNameFromPayload(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const flat = p.company_name != null ? String(p.company_name).trim() : '';
  if (flat && flat.toLowerCase() !== 'none') return flat;
  const bd = p.branch_details && typeof p.branch_details === 'object' ? p.branch_details : {};
  const branchName = bd.branch_name != null ? String(bd.branch_name).trim() : '';
  if (branchName && branchName.toLowerCase() !== 'none') return branchName;
  const cod = p.company_details && typeof p.company_details === 'object' ? p.company_details : {};
  const n = cod.company_name != null ? String(cod.company_name).trim() : '';
  if (n && n.toLowerCase() !== 'none') return n;
  return null;
}

function pickCompanyRegFromPayload(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const norm = (v) => {
    const s = v != null ? String(v).trim() : '';
    if (!s || s.toLowerCase() === 'none') return '';
    return s;
  };
  const flat = norm(p.company_registration_number) || norm(p.registration_number) || norm(p.company_number);
  if (flat) return flat;
  const cod = p.company_details && typeof p.company_details === 'object' ? p.company_details : {};
  const bd = p.branch_details && typeof p.branch_details === 'object' ? p.branch_details : {};
  return (
    norm(cod.registration_number) ||
    norm(cod.company_number) ||
    norm(bd.registration_number) ||
    null
  );
}

/**
 * Upsert snapshot for an ongoing/recurring order line (idempotent on order_service_id).
 */
async function upsertFromOrderService(client, row) {
  const metaJson = row.metaJson && typeof row.metaJson === 'object' ? row.metaJson : {};
  const companyName = row.companyName ?? pickCompanyNameFromPayload(metaJson);
  const companyReg = row.companyRegistrationNumber ?? pickCompanyRegFromPayload(metaJson);

  const res = await client.query(
    `INSERT INTO ${TABLE}
      (order_service_id, client_id, order_id, service_key, meta_json, company_name, company_registration_number)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6, $7)
     ON CONFLICT (order_service_id) DO UPDATE SET
       client_id = EXCLUDED.client_id,
       order_id = EXCLUDED.order_id,
       service_key = EXCLUDED.service_key,
       meta_json = EXCLUDED.meta_json,
       company_name = COALESCE(EXCLUDED.company_name, ${TABLE}.company_name),
       company_registration_number = COALESCE(EXCLUDED.company_registration_number, ${TABLE}.company_registration_number),
       updated_at = clock_timestamp()
     RETURNING *`,
    [
      normalizeId(row.orderServiceId),
      normalizeId(row.clientId),
      normalizeId(row.orderId),
      String(row.serviceKey || '').trim() || 'unknown',
      JSON.stringify(metaJson),
      companyName,
      companyReg,
    ]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

module.exports = {
  toRow,
  upsertFromOrderService,
};
