const { normalizeId, isValidId, idKey, parseOptionalId, requireId } = require('../../shared/utils/id.util.js');

const TABLE = 'order_form_revision_history';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.lead_id,
    orderId: row.order_id,
    orderFormRequestId: row.order_form_request_id,
    orderFormSubmissionId: row.order_form_submission_id,
    revisionNumber: row.revision_number,
    isFirstRevision: row.is_first_revision === true,
    updatedByUserId: row.updated_by_user_id ?? null,
    metaJsonSnapshot: row.meta_json_snapshot,
    servicesSnapshot: row.services_snapshot,
    orderFormSummaryLocked: row.order_form_summary_locked === true,
    totalInvoice:
      row.total_invoice_snapshot != null && row.total_invoice_snapshot !== ''
        ? Number(row.total_invoice_snapshot)
        : null,
    createdAt: row.created_at,
  };
}

async function getNextRevisionNumber(client, orderId) {
  const oid = requireId(orderId, 'order_id');
  const res = await client.query(
    `SELECT COALESCE(MAX(revision_number), 0) + 1 AS n FROM ${TABLE} WHERE order_id = $1::uuid`,
    [oid]
  );
  return res.rows[0] ? Number(res.rows[0].n) : 1;
}

async function create(client, data) {
  const leadId = requireId(data.leadId, 'lead_id');
  const orderId = requireId(data.orderId, 'order_id');
  const orderFormRequestId =
    data.orderFormRequestId != null && data.orderFormRequestId !== ''
      ? requireId(data.orderFormRequestId, 'order_form_request_id')
      : null;
  const orderFormSubmissionId = parseOptionalId(data.orderFormSubmissionId);
  const updatedByUserId = parseOptionalId(data.updatedByUserId);

  const metaSnap =
    data.metaJsonSnapshot == null ? null : JSON.stringify(data.metaJsonSnapshot);
  const svcSnap =
    data.servicesSnapshot == null ? '[]' : JSON.stringify(data.servicesSnapshot);
  const totalInv =
    data.totalInvoice != null && Number.isFinite(Number(data.totalInvoice))
      ? Number(data.totalInvoice)
      : data.totalInvoiceSnapshot != null && Number.isFinite(Number(data.totalInvoiceSnapshot))
        ? Number(data.totalInvoiceSnapshot)
        : null;

  const res = await client.query(
    `INSERT INTO ${TABLE}
      (lead_id, order_id, order_form_request_id, order_form_submission_id, revision_number,
       is_first_revision, updated_by_user_id, meta_json_snapshot, services_snapshot, order_form_summary_locked,
       total_invoice_snapshot)
     VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::uuid, $8::jsonb, $9::jsonb, $10, $11)
     RETURNING *`,
    [
      leadId,
      orderId,
      orderFormRequestId,
      orderFormSubmissionId,
      data.revisionNumber,
      !!data.isFirstRevision,
      updatedByUserId,
      metaSnap,
      svcSnap,
      !!data.orderFormSummaryLocked,
      totalInv,
    ]
  );
  return toRow(res.rows[0]);
}

async function countByLeadId(client, leadId) {
  const lid = requireId(leadId, 'lead_id');
  const res = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TABLE} WHERE lead_id = $1::uuid`,
    [lid]
  );
  return res.rows[0] ? res.rows[0].c : 0;
}

async function countByOrderId(client, orderId) {
  const oid = requireId(orderId, 'order_id');
  const res = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TABLE} WHERE order_id = $1::uuid`,
    [oid]
  );
  return res.rows[0] ? res.rows[0].c : 0;
}

async function findLatestByOrderId(client, orderId) {
  const oid = requireId(orderId, 'order_id');
  const res = await client.query(
    `SELECT * FROM ${TABLE} WHERE order_id = $1::uuid ORDER BY revision_number DESC, id DESC LIMIT 1`,
    [oid]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/**
 * Per-order revision count + latest revision_number for order list APIs (e.g. GET /orders/client/:id).
 * @returns {Map<string, { revisionCount: number, revisionNumber: number|null }>}
 */
async function getRevisionSummaryByOrderIds(client, orderIds) {
  const ids = [
    ...new Set((orderIds || []).map((x) => normalizeId(x)).filter((id) => isValidId(id))),
  ];
  const out = new Map();
  if (!ids.length) return out;

  const res = await client.query(
    `SELECT order_id,
            COUNT(*)::int AS revision_count,
            MAX(revision_number) AS revision_number
     FROM ${TABLE}
     WHERE order_id = ANY($1::uuid[])
     GROUP BY order_id`,
    [ids]
  );
  for (const row of res.rows) {
    const oid = idKey(row.order_id);
    if (!oid) continue;
    out.set(oid, {
      revisionCount: row.revision_count ?? 0,
      revisionNumber:
        row.revision_number != null && row.revision_number !== ''
          ? Number(row.revision_number)
          : null,
    });
  }
  return out;
}

function mapListRowWithUser(row) {
  if (!row) return null;
  const base = toRow(row);
  const name = [row.updated_by_first_name, row.updated_by_last_name].filter(Boolean).join(' ').trim();
  return {
    ...base,
    updatedBy: row.updated_by_user_id
      ? {
          userId: row.updated_by_user_id,
          displayName: name || null,
          email: row.updated_by_email ?? null,
        }
      : null,
  };
}

/**
 * Paginated revision history for a lead (newest revision first).
 * @param {{ page?: number, limit?: number }} [pagination]
 */
async function listByLeadId(client, leadId, pagination = {}) {
  const limit = Math.min(Math.max(parseInt(String(pagination.limit || 50), 10) || 50, 1), 100);
  const page = Math.max(parseInt(String(pagination.page || 1), 10) || 1, 1);
  const offset = (page - 1) * limit;

  const lid = requireId(leadId, 'lead_id');
  const countRes = await client.query(
    `SELECT COUNT(*)::int AS c FROM ${TABLE} WHERE lead_id = $1::uuid`,
    [lid]
  );
  const total = countRes.rows[0]?.c ?? 0;

  const res = await client.query(
    `SELECT h.*,
            u.first_name AS updated_by_first_name,
            u.last_name AS updated_by_last_name,
            u.email AS updated_by_email
     FROM ${TABLE} h
     LEFT JOIN users u ON u.id = h.updated_by_user_id
     WHERE h.lead_id = $1::uuid
     ORDER BY h.revision_number DESC, h.id DESC
     LIMIT $2 OFFSET $3`,
    [lid, limit, offset]
  );

  return {
    items: res.rows.map(mapListRowWithUser).filter(Boolean),
    meta: {
      total,
      page,
      limit,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

module.exports = {
  TABLE,
  toRow,
  getNextRevisionNumber,
  create,
  countByLeadId,
  countByOrderId,
  findLatestByOrderId,
  getRevisionSummaryByOrderIds,
  listByLeadId,
};
