const { pool } = require('../../config/database');
const dropdownRepo = require('../../database/repositories/dropdown.repository');
const dropdownService = require('../dropdowns/dropdown.service');

const DEFAULT_TITLE = 'Signed Reliance Letter';
const DOCUMENT_TYPE_KEY = 'document_type';
const RELIANCE_OPTION_LABEL = 'Reliance Letter';

function parseMetadata(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRelianceLetterOption(option) {
  const label = String(option?.label || '').trim();
  if (!label) return false;

  const normalized = label.toLowerCase();
  if (
    normalized === 'reliance letter' ||
    normalized === 'letter of reliance' ||
    normalized === 'signed reliance letter'
  ) {
    return true;
  }
  if (/reliance/i.test(label) && /letter/i.test(label)) {
    return true;
  }

  const meta = parseMetadata(option.metadata);
  if (meta?.key === 'reliance_letter' || meta?.pa_reliance_letter === true) {
    return true;
  }
  return false;
}

function optionsFromDropdownRows(rows) {
  return rows
    .filter((row) => row.opt_id != null)
    .map((row) => ({
      id: row.opt_id,
      label: row.opt_label,
      metadata: row.metadata,
    }));
}

async function findRelianceLetterOptionId(client) {
  const rows = await dropdownRepo.getDropdownByKey(client, DOCUMENT_TYPE_KEY);
  const options = optionsFromDropdownRows(rows);
  const match = options.find(isRelianceLetterOption);
  if (match?.id) return match.id;

  const categoryId = rows[0]?.cat_id;
  if (!categoryId) return null;

  const inactiveRes = await client.query(
    `SELECT id, is_active
     FROM dropdown_options
     WHERE category_id = $1
       AND LOWER(TRIM(label)) = LOWER(TRIM($2))
     ORDER BY is_active DESC, id ASC
     LIMIT 1`,
    [categoryId, RELIANCE_OPTION_LABEL]
  );
  const inactiveRow = inactiveRes.rows[0];
  if (!inactiveRow?.id) return null;

  if (inactiveRow.is_active !== true) {
    await client.query(
      `UPDATE dropdown_options SET is_active = true, updated_at = NOW() WHERE id = $1`,
      [inactiveRow.id]
    );
  }
  return inactiveRow.id;
}

async function ensureDocumentTypeCategoryId(client) {
  const rows = await dropdownRepo.getDropdownByKey(client, DOCUMENT_TYPE_KEY);
  if (rows.length > 0 && rows[0].cat_id) {
    return rows[0].cat_id;
  }

  const existingRes = await client.query(
    `SELECT id, is_active FROM dropdown_categories WHERE key = $1 LIMIT 1`,
    [DOCUMENT_TYPE_KEY]
  );
  const existing = existingRes.rows[0];
  if (existing?.id) {
    if (existing.is_active !== true) {
      await client.query(
        `UPDATE dropdown_categories SET is_active = true, updated_at = NOW() WHERE id = $1`,
        [existing.id]
      );
    }
    return existing.id;
  }

  const category = await dropdownRepo.createCategory(client, {
    key: DOCUMENT_TYPE_KEY,
    label: 'Document Type',
    isActive: true,
  });
  return category.id;
}

async function createRelianceLetterOption(client, categoryId) {
  try {
    const option = await dropdownRepo.createOption(client, {
      categoryId,
      label: RELIANCE_OPTION_LABEL,
      sortOrder: 999,
      isDefault: false,
      isActive: true,
      metadata: { key: 'reliance_letter', pa_reliance_letter: true },
    });
    return option.id;
  } catch (e) {
    if (e?.code === '23505') {
      const existingId = await findRelianceLetterOptionId(client);
      if (existingId) return existingId;
    }
    throw e;
  }
}

/**
 * Resolve CRM `client_documents.document_type_id` for PA signed reliance letter uploads.
 * Uses an existing dropdown option when present; otherwise creates "Reliance Letter".
 */
async function resolveRelianceLetterDocumentTypeId() {
  const client = await pool.connect();
  try {
    let optionId = await findRelianceLetterOptionId(client);
    if (!optionId) {
      const categoryId = await ensureDocumentTypeCategoryId(client);
      optionId = await createRelianceLetterOption(client, categoryId);
    }
    dropdownService.clearCache();
    return optionId;
  } finally {
    client.release();
  }
}

function fileKeyFromUrl(fileUrl) {
  const url = String(fileUrl || '').trim();
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const key = parsed.pathname.replace(/^\//, '');
    return key || url;
  } catch {
    return url;
  }
}

module.exports = {
  DEFAULT_TITLE,
  resolveRelianceLetterDocumentTypeId,
  fileKeyFromUrl,
  isRelianceLetterOption,
};
