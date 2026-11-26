const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const CATEGORIES_TABLE = 'dropdown_categories';
const OPTIONS_TABLE = 'dropdown_options';

function mapCategoryRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    key: row.key,
    label: row.label,
    description: row.description ?? null,
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOptionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    categoryId: row.category_id,
    label: row.label,
    sortOrder: row.sort_order ?? 0,
    isDefault: row.is_default === true,
    isActive: row.is_active === true,
    metadata: row.metadata ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Get all active categories with their active options, ordered by category key and option sort_order.
 */
async function getAllActiveDropdowns(client) {
  const res = await client.query(
    `SELECT c.id AS cat_id, c.key AS cat_key, c.label AS cat_label, c.description AS cat_description,
            c.is_active AS cat_is_active, c.created_at AS cat_created_at, c.updated_at AS cat_updated_at,
            o.id AS opt_id, o.category_id, o.label AS opt_label,
            o.sort_order, o.is_default, o.is_active AS opt_is_active, o.metadata,
            o.created_at AS opt_created_at, o.updated_at AS opt_updated_at
     FROM ${CATEGORIES_TABLE} c
     LEFT JOIN ${OPTIONS_TABLE} o ON o.category_id = c.id AND o.is_active = true
     WHERE c.is_active = true
     ORDER BY c.key ASC, o.sort_order ASC NULLS LAST, o.label ASC`
  );
  return res.rows;
}

/**
 * Get one category by key with its active options.
 */
async function getDropdownByKey(client, key) {
  const res = await client.query(
    `SELECT c.id AS cat_id, c.key AS cat_key, c.label AS cat_label, c.description AS cat_description,
            c.is_active AS cat_is_active, c.created_at AS cat_created_at, c.updated_at AS cat_updated_at,
            o.id AS opt_id, o.category_id, o.label AS opt_label,
            o.sort_order, o.is_default, o.is_active AS opt_is_active, o.metadata,
            o.created_at AS opt_created_at, o.updated_at AS opt_updated_at
     FROM ${CATEGORIES_TABLE} c
     LEFT JOIN ${OPTIONS_TABLE} o ON o.category_id = c.id AND o.is_active = true
     WHERE c.key = $1 AND c.is_active = true
     ORDER BY o.sort_order ASC NULLS LAST, o.label ASC`,
    [key]
  );
  return res.rows;
}

/**
 * Create a dropdown category.
 */
async function createCategory(client, data) {
  const res = await client.query(
    `INSERT INTO ${CATEGORIES_TABLE} (key, label, description, is_active)
     VALUES ($1, $2, $3, $4)
     RETURNING id, key, label, description, is_active, created_at, updated_at`,
    [
      data.key ?? null,
      data.label ?? null,
      data.description ?? null,
      data.isActive !== false,
    ]
  );
  return mapCategoryRow(res.rows[0]);
}

/**
 * Create a dropdown option.
 */
async function createOption(client, data) {
  const res = await client.query(
    `INSERT INTO ${OPTIONS_TABLE} (category_id, label, sort_order, is_default, is_active, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, category_id, label, sort_order, is_default, is_active, metadata, created_at, updated_at`,
    [
      data.categoryId ?? null,
      data.label ?? null,
      data.sortOrder ?? 0,
      data.isDefault === true,
      data.isActive !== false,
      data.metadata != null ? JSON.stringify(data.metadata) : null,
    ]
  );
  return mapOptionRow(res.rows[0]);
}

/**
 * Find a single dropdown option by id and category key.
 * Returns { id, label } or null when not found / not active / wrong category.
 */
async function findOptionByIdAndKey(client, optionId, categoryKey) {
  if (!optionId || !categoryKey) return null;
  const res = await client.query(
    `SELECT o.id, o.label
     FROM ${OPTIONS_TABLE} o
     JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
     WHERE o.id = $1
       AND c.key = $2
       AND o.is_active = true
       AND c.is_active = true
     LIMIT 1`,
    [optionId, categoryKey]
  );
  const row = res.rows[0];
  if (!row) return null;
  return { id: normalizeId(row.id), label: row.label };
}

/**
 * Get all active options where category key contains "sub_service".
 * Supports future keys like formation_sub_service, xyz_sub_service, etc.
 */
async function getAllSubServiceOptions(client) {
  const res = await client.query(
    `SELECT o.id AS opt_id, o.label AS opt_label, c.key AS cat_key
     FROM ${OPTIONS_TABLE} o
     JOIN ${CATEGORIES_TABLE} c ON c.id = o.category_id
     WHERE o.is_active = true
       AND c.is_active = true
       AND LOWER(c.key) LIKE '%sub_service%'
     ORDER BY c.key ASC, o.sort_order ASC NULLS LAST, o.label ASC`
  );
  return res.rows;
}

module.exports = {
  getAllActiveDropdowns,
  getDropdownByKey,
  createCategory,
  createOption,
  mapCategoryRow,
  mapOptionRow,
  findOptionByIdAndKey,
  getAllSubServiceOptions,
};
