const { normalizeId, normalizeIds, idKey, isValidId } = require('../../shared/utils/id.util.js');
const TABLE_CATEGORY = 'enquiry_service_categories';
const TABLE_TYPE = 'enquiry_service_types';
const TABLE_SUB = 'enquiry_sub_services';
const OPTIONS_TABLE = 'dropdown_options';
const CATEGORIES_TABLE = 'dropdown_categories';

/** Distinct valid UUID option ids (ignores legacy numeric ids). */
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

/**
 * Filter option ids so that only those belonging to the expected dropdown category key are kept.
 * This prevents accidentally saving options from a different dropdown (e.g. country instead of service_type).
 */
async function filterOptionIdsByCategory(client, optionIds, categoryKey) {
  const ids = normalizeOptionIdArray(optionIds);
  if (!ids.length || !categoryKey) return [];
  const res = await client.query(
    `SELECT o.id
     FROM ${OPTIONS_TABLE} o
     JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
     WHERE o.id = ANY($1::uuid[]) AND c.key = $2 AND o.is_active = true`,
    [ids, categoryKey]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

async function filterOptionIdsByCategoryKeys(client, optionIds, categoryKeys) {
  const ids = normalizeOptionIdArray(optionIds);
  const keys = Array.isArray(categoryKeys) ? categoryKeys.filter(Boolean) : [];
  if (!ids.length || !keys.length) return [];
  const res = await client.query(
    `SELECT o.id
     FROM ${OPTIONS_TABLE} o
     JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
     WHERE o.id = ANY($1::uuid[])
       AND c.key = ANY($2::text[])
       AND o.is_active = true
       AND c.is_active = true`,
    [ids, keys]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/**
 * Keep only option ids whose category key contains "sub_service" (case-insensitive).
 * Matches `/api/v1/dropdowns/list` grouping: any active `dropdown_categories.key` like %sub_service%.
 * Same rule as dropdown.repository getAllSubServiceOptions.
 */
async function filterOptionIdsBySubServiceCategoryKeys(client, optionIds) {
  const ids = normalizeOptionIdArray(optionIds);
  if (!ids.length) return [];
  const res = await client.query(
    `SELECT o.id
     FROM ${OPTIONS_TABLE} o
     JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
     WHERE o.id = ANY($1::uuid[])
       AND o.is_active = true
       AND c.is_active = true
       AND LOWER(c.key) LIKE '%sub_service%'`,
    [ids]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

async function setServiceCategoriesForEnquiry(client, enquiryId, optionIds) {
  const ids = await filterOptionIdsByCategory(client, optionIds, 'service_category');
  await client.query(`DELETE FROM ${TABLE_CATEGORY} WHERE enquiry_id = $1`, [enquiryId]);
  if (!ids.length) return;
  const values = ids
    .map((_, idx) => `($1, $${idx + 2})`)
    .join(', ');
  await client.query(
    `INSERT INTO ${TABLE_CATEGORY} (enquiry_id, option_id) VALUES ${values}`,
    [enquiryId, ...ids]
  );
}

const SERVICE_TYPE_CATEGORY_KEYS = ['service_type', 'one_off_service_type', 'ongoing_service_type'];

async function setServiceTypesForEnquiry(client, enquiryId, optionIds) {
  // Prefer options from known service-type category keys; if none found but ids were provided,
  // fall back to trusting the provided ids so that valid service_type_ids from the payload
  // are not silently dropped due to category key mismatches.
  let ids = await filterOptionIdsByCategoryKeys(client, optionIds, SERVICE_TYPE_CATEGORY_KEYS);
  if ((!ids || !ids.length) && optionIds && normalizeOptionIdArray(optionIds).length) {
    ids = normalizeOptionIdArray(optionIds);
  }
  await client.query(`DELETE FROM ${TABLE_TYPE} WHERE enquiry_id = $1`, [enquiryId]);
  if (!ids.length) return;
  const values = ids
    .map((_, idx) => `($1, $${idx + 2})`)
    .join(', ');
  await client.query(
    `INSERT INTO ${TABLE_TYPE} (enquiry_id, option_id) VALUES ${values}`,
    [enquiryId, ...ids]
  );
}

async function setSubServicesForEnquiry(client, enquiryId, optionIds) {
  const ids = await filterOptionIdsBySubServiceCategoryKeys(client, optionIds);
  await client.query(`DELETE FROM ${TABLE_SUB} WHERE enquiry_id = $1`, [enquiryId]);
  if (!ids.length) return;
  const values = ids
    .map((_, idx) => `($1, $${idx + 2})`)
    .join(', ');
  await client.query(
    `INSERT INTO ${TABLE_SUB} (enquiry_id, option_id) VALUES ${values}`,
    [enquiryId, ...ids]
  );
}

/**
 * List selected dropdown options for an enquiry, grouped by dimension.
 * Returns { serviceCategories: [...], serviceTypes: [...], subServices: [...] }.
 * Each item: { id, label } from dropdown_options.
 */
async function listSelectionsForEnquiry(client, enquiryId) {
  const [catRes, typeRes, subRes] = await Promise.all([
    client.query(
      `SELECT o.id, o.label
       FROM ${TABLE_CATEGORY} esc
       JOIN ${OPTIONS_TABLE} o ON esc.option_id = o.id
       WHERE esc.enquiry_id = $1
       ORDER BY o.sort_order ASC, o.label ASC`,
      [enquiryId]
    ),
    client.query(
      `SELECT o.id, o.label
       FROM ${TABLE_TYPE} est
       JOIN ${OPTIONS_TABLE} o ON est.option_id = o.id
       WHERE est.enquiry_id = $1
       ORDER BY o.sort_order ASC, o.label ASC`,
      [enquiryId]
    ),
    client.query(
      `SELECT o.id, o.label
       FROM ${TABLE_SUB} ess
       JOIN ${OPTIONS_TABLE} o ON ess.option_id = o.id
       WHERE ess.enquiry_id = $1
       ORDER BY o.sort_order ASC, o.label ASC`,
      [enquiryId]
    ),
  ]);

  const mapOption = (r) => ({
    id: normalizeId(r.id),
    label: r.label,
  });

  return {
    serviceCategories: catRes.rows.map(mapOption),
    serviceTypes: typeRes.rows.map(mapOption),
    subServices: subRes.rows.map(mapOption),
  };
}

/**
 * Batch version for multiple enquiries to avoid N+1 in list/search.
 * Returns an object keyed by enquiryId, each value same shape as listSelectionsForEnquiry.
 */
async function listSelectionsForEnquiries(client, enquiryIds) {
  const ids = normalizeOptionIdArray(enquiryIds);
  if (!ids.length) return {};

  const [catRes, typeRes, subRes] = await Promise.all([
    client.query(
      `SELECT esc.enquiry_id, o.id, o.label
       FROM ${TABLE_CATEGORY} esc
       JOIN ${OPTIONS_TABLE} o ON esc.option_id = o.id
       WHERE esc.enquiry_id = ANY($1::uuid[])
       ORDER BY o.sort_order ASC, o.label ASC`,
      [ids]
    ),
    client.query(
      `SELECT est.enquiry_id, o.id, o.label
       FROM ${TABLE_TYPE} est
       JOIN ${OPTIONS_TABLE} o ON est.option_id = o.id
       WHERE est.enquiry_id = ANY($1::uuid[])
       ORDER BY o.sort_order ASC, o.label ASC`,
      [ids]
    ),
    client.query(
      `SELECT ess.enquiry_id, o.id, o.label
       FROM ${TABLE_SUB} ess
       JOIN ${OPTIONS_TABLE} o ON ess.option_id = o.id
       WHERE ess.enquiry_id = ANY($1::uuid[])
       ORDER BY o.sort_order ASC, o.label ASC`,
      [ids]
    ),
  ]);

  const byEnquiryId = {};

  function ensure(enquiryId) {
    const key = idKey(enquiryId);
    if (!key) return null;
    if (!byEnquiryId[key]) {
      byEnquiryId[key] = {
        serviceCategories: [],
        serviceTypes: [],
        subServices: [],
      };
    }
    return byEnquiryId[key];
  }

  const pushOption = (r, field) => {
    const bucket = ensure(r.enquiry_id);
    if (!bucket) return;
    bucket[field].push({ id: normalizeId(r.id), label: r.label });
  };

  catRes.rows.forEach((r) => pushOption(r, 'serviceCategories'));
  typeRes.rows.forEach((r) => pushOption(r, 'serviceTypes'));
  subRes.rows.forEach((r) => pushOption(r, 'subServices'));

  return byEnquiryId;
}

const EMPTY_SELECTIONS = {
  serviceCategories: [],
  serviceTypes: [],
  subServices: [],
};

function getSelectionsForEnquiry(selectionsByEnquiryId, enquiryId) {
  const key = idKey(enquiryId);
  if (!key || !selectionsByEnquiryId || typeof selectionsByEnquiryId !== 'object') {
    return EMPTY_SELECTIONS;
  }
  return (
    selectionsByEnquiryId[key] ||
    selectionsByEnquiryId[String(enquiryId)] ||
    EMPTY_SELECTIONS
  );
}

/**
 * Read-only fallback: derive sub-service labels from order lines when enquiry mappings are empty.
 */
async function listSelectionsFromClientOrders(client, { leadId, clientId } = {}) {
  const lid = leadId != null ? normalizeId(leadId) : null;
  const cid = clientId != null ? normalizeId(clientId) : null;
  if ((!lid || !isValidId(lid)) && (!cid || !isValidId(cid))) return EMPTY_SELECTIONS;

  const res = await client.query(
    `SELECT DISTINCT ON (LOWER(TRIM(os.service_name)))
            os.service_name,
            os.service_key
     FROM orders o
     INNER JOIN order_services os ON os.order_id = o.id AND os.is_active = true
     WHERE (
       ($1::uuid IS NOT NULL AND o.client_id = $1)
       OR ($2::uuid IS NOT NULL AND o.lead_id = $2)
     )
       AND os.service_name IS NOT NULL
       AND TRIM(os.service_name) <> ''
     ORDER BY LOWER(TRIM(os.service_name)), o.created_at DESC
     LIMIT 50`,
    [cid && isValidId(cid) ? cid : null, lid && isValidId(lid) ? lid : null]
  );

  if (!res.rows.length) return EMPTY_SELECTIONS;

  const subServices = [];
  for (const row of res.rows) {
    const label = String(row.service_name || '').trim();
    if (!label) continue;
    let optionId = null;
    const byLabel = await client.query(
      `SELECT o.id
       FROM ${OPTIONS_TABLE} o
       INNER JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
       WHERE o.is_active = true
         AND c.is_active = true
         AND LOWER(c.key) LIKE '%sub_service%'
         AND LOWER(TRIM(o.label)) = LOWER($1)
       LIMIT 1`,
      [label]
    );
    if (byLabel.rows[0]) optionId = normalizeId(byLabel.rows[0].id);
    subServices.push({
      id: optionId && isValidId(optionId) ? optionId : null,
      label,
    });
  }

  return {
    serviceCategories: [],
    serviceTypes: [],
    subServices,
  };
}

module.exports = {
  setServiceCategoriesForEnquiry,
  setServiceTypesForEnquiry,
  setSubServicesForEnquiry,
  listSelectionsForEnquiry,
  listSelectionsForEnquiries,
  getSelectionsForEnquiry,
  listSelectionsFromClientOrders,
  EMPTY_SELECTIONS,
};

