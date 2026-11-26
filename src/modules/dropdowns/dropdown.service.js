const { pool } = require('../../config/database');
const dropdownRepo = require('../../database/repositories/dropdown.repository');

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
let cache = { data: null, expiresAt: 0 };

function clearCache() {
  cache = { data: null, expiresAt: 0 };
}

function isCacheValid() {
  return cache.data != null && Date.now() < cache.expiresAt;
}

/**
 * Transform raw joined rows (category + option) into grouped object
 * { key: [{ id, label }, ...] }.
 */
function groupRows(rows) {
  const grouped = {};
  for (const row of rows) {
    const key = row.cat_key;
    if (!key) continue;
    if (!grouped[key]) grouped[key] = [];
    if (row.opt_id != null) {
      grouped[key].push({
        id: row.opt_id,
        label: row.opt_label,
      });
    }
  }
  return grouped;
}

/**
 * Transform raw joined rows for a single category into array of { id, label }.
 */
function optionsFromRows(rows) {
  const list = [];
  for (const row of rows) {
    if (row.opt_id != null) {
      list.push({ id: row.opt_id, label: row.opt_label });
    }
  }
  return list;
}

/**
 * Get all dropdowns grouped by category key. Uses in-memory cache (5 min TTL).
 */
async function getGroupedDropdowns() {
  if (isCacheValid()) {
    return cache.data;
  }
  const client = await pool.connect();
  try {
    const rows = await dropdownRepo.getAllActiveDropdowns(client);
    const grouped = groupRows(rows);
    cache = { data: grouped, expiresAt: Date.now() + CACHE_TTL_MS };
    return grouped;
  } finally {
    client.release();
  }
}

/**
 * Get options for a single dropdown by key.
 */
async function getDropdown(key) {
  if (!key || typeof key !== 'string' || !key.trim()) {
    return null;
  }
  const client = await pool.connect();
  try {
    const rows = await dropdownRepo.getDropdownByKey(client, key.trim());
    if (rows.length === 0) return null;
    return optionsFromRows(rows);
  } finally {
    client.release();
  }
}

/**
 * Get merged sub-services across all category keys that contain "sub_service".
 */
async function getAllSubServices() {
  const client = await pool.connect();
  try {
    const rows = await dropdownRepo.getAllSubServiceOptions(client);
    return rows.map((row) => ({
      id: row.opt_id,
      label: row.opt_label,
      categoryKey: row.cat_key,
    }));
  } finally {
    client.release();
  }
}

/**
 * Create a category and clear cache.
 */
async function createCategory(data) {
  const client = await pool.connect();
  try {
    const category = await dropdownRepo.createCategory(client, data);
    clearCache();
    return category;
  } finally {
    client.release();
  }
}

/**
 * Create an option and clear cache.
 */
async function createOption(data) {
  const client = await pool.connect();
  try {
    const option = await dropdownRepo.createOption(client, data);
    clearCache();
    return option;
  } finally {
    client.release();
  }
}

module.exports = {
  getGroupedDropdowns,
  getDropdown,
  getAllSubServices,
  createCategory,
  createOption,
  clearCache,
};
