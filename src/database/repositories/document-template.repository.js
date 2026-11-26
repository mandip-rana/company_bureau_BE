const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../index');

const TABLE = 'document_templates';

function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id != null ? normalizeId(row.id) : null,
    name: row.name,
    documentType: row.document_type,
    htmlContent: row.html_content,
    variablesJson: row.variables_json,
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listActive() {
  const res = await query(
    `SELECT id, name, document_type, html_content, variables_json, is_active, created_at, updated_at
     FROM ${TABLE}
     WHERE is_active = TRUE
     ORDER BY name ASC, id ASC`
  );
  return res.rows.map(mapRow);
}

async function findById(templateId) {
  const res = await query(
    `SELECT id, name, document_type, html_content, variables_json, is_active, created_at, updated_at
     FROM ${TABLE}
     WHERE id = $1
     LIMIT 1`,
    [templateId]
  );
  return mapRow(res.rows[0]);
}

/** @param {number[]} templateIds */
async function findNamesByIds(templateIds) {
  const ids = normalizeIds(templateIds || []);
  if (!ids.length) return new Map();
  const res = await query(`SELECT id, name FROM ${TABLE} WHERE id = ANY($1::uuid[])`, [ids]);
  const map = new Map();
  for (const row of res.rows) {
    map.set(normalizeId(row.id), row.name);
  }
  return map;
}

/**
 * @param {Object} data
 * @param {string} data.name
 * @param {string} data.documentType
 * @param {string} data.htmlContent
 * @param {unknown} [data.variablesJson] — object or array; stored as JSONB
 * @param {boolean} [data.isActive]
 */
async function create(data) {
  const variablesJson =
    data.variablesJson !== undefined && data.variablesJson !== null
      ? data.variablesJson
      : [];
  const isActive = data.isActive !== false;

  const res = await query(
    `INSERT INTO ${TABLE} (name, document_type, html_content, variables_json, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, NOW(), NOW())
     RETURNING id, name, document_type, html_content, variables_json, is_active, created_at, updated_at`,
    [data.name, data.documentType, data.htmlContent, JSON.stringify(variablesJson), isActive]
  );
  return mapRow(res.rows[0]);
}

module.exports = {
  listActive,
  findById,
  findNamesByIds,
  create,
  mapRow,
};
