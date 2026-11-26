const { pool } = require('../../config/database');
const emailTemplateRepo = require('../../database/repositories/email-template.repository');
const constants = require('../../shared/constants');

const MAX_HTML_LENGTH = 500000;

function validateCreatePayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') errors.push('Payload is required');
  if (!payload.name || typeof payload.name !== 'string' || !payload.name.trim()) errors.push('name is required');
  if (!payload.subject || typeof payload.subject !== 'string' || !payload.subject.trim())
    errors.push('subject is required');
  if (!payload.design || typeof payload.design !== 'object') errors.push('design is required');
  if (!payload.html || typeof payload.html !== 'string' || !payload.html.trim()) errors.push('html is required');
  return errors;
}

function validateHtmlSafety(html) {
  if (typeof html !== 'string') {
    const err = new Error('html must be a string');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const len = html.length;
  if (len > MAX_HTML_LENGTH) {
    const err = new Error(`html is too large (max ${MAX_HTML_LENGTH} characters)`);
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  // Very basic safety check. If you need full sanitization, integrate a sanitizer library.
  if (/<script\b/i.test(html)) {
    const err = new Error('html contains disallowed <script> tag');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
}

function extractVariablesFromHtml(html) {
  if (!html || typeof html !== 'string') return [];
  // Enterprise-friendly merge variable extraction:
  // - Supports {{var}}, {{{var}}}, and nested keys like {{user.name}}
  // - Stops at first whitespace to avoid capturing helper names with arguments (e.g. snippet 'Footer')
  // - Ignores known template helpers.
  const regex = /{{{?\s*([^{}\s]+(?:\.[^{}\s]+)*)\s*}?}}/g;
  const matches = [];
  let match;
  const excluded = new Set(['snippet']);

  while ((match = regex.exec(html)) !== null) {
    const token = match[1] ? String(match[1]).trim() : '';
    if (!token) continue;
    if (excluded.has(token.toLowerCase())) continue;
    matches.push(token);
  }
  return [...new Set(matches)];
}

function buildPatchFromPayload(payload) {
  const patch = {};
  if (payload.name !== undefined) patch.name = payload.name;
  if (payload.subject !== undefined) patch.subject = payload.subject;
  if (payload.design !== undefined) patch.design = payload.design;
  if (payload.layoutJson !== undefined) patch.layoutJson = payload.layoutJson;
  if (payload.html !== undefined) patch.html = payload.html;
  if (payload.variables !== undefined) patch.variables = payload.variables;
  if (payload.isActive !== undefined) patch.isActive = payload.isActive;
  return patch;
}

async function createEmailTemplate({ createdByUserId, payload }) {
  const errors = validateCreatePayload(payload);
  if (errors.length) {
    const err = new Error(errors.join('; '));
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  validateHtmlSafety(payload.html);

  const extractedVariables = extractVariablesFromHtml(payload.html);
  const finalVariables =
    extractedVariables.length > 0 ? extractedVariables : Array.isArray(payload.variables) ? payload.variables : [];

  const client = await pool.connect();
  try {
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      await client.query('BEGIN');
      const templateCode = await emailTemplateRepo.generateTemplateCode(client);
      try {
        const created = await emailTemplateRepo.create(client, {
          templateCode,
          name: payload.name.trim(),
          subject: payload.subject.trim(),
          design: payload.design,
          layoutJson: payload.layoutJson,
          html: payload.html,
          variables: finalVariables,
          createdByUserId,
          updatedByUserId: createdByUserId,
          isActive: payload.isActive,
        });
        await client.query('COMMIT');
        return created;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        // Unique violation (template_code) -> retry.
        if (e && e.code === '23505') {
          continue;
        }
        throw e;
      }
    }

    const err = new Error('Could not generate a unique template code. Please retry.');
    err.statusCode = constants.HTTP_STATUS.CONFLICT;
    throw err;
  } finally {
    client.release();
  }
}

async function listEmailTemplates({ page, limit, search, sortBy, sortOrder }) {
  const normalizedSortBy =
    sortBy === 'created_at' || sortBy === 'updated_at' || sortBy === 'name' ? sortBy : 'created_at';
  const normalizedSortOrder =
    String(sortOrder).toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const result = await emailTemplateRepo.list(pool, {
    page,
    limit,
    search,
    sortBy: normalizedSortBy,
    sortOrder: normalizedSortOrder,
  });

  const totalPages = Math.max(Math.ceil(result.total / limit), 1);
  return {
    templates: result.rows,
    meta: {
      total: result.total,
      page: Number(page) > 0 ? Number(page) : 1,
      limit: Number(limit) > 0 ? Number(limit) : 20,
      total_pages: totalPages,
    },
  };
}

async function getEmailTemplateById({ id }) {
  return emailTemplateRepo.findById(pool, { id });
}

async function updateEmailTemplate({ id, updatedByUserId, payload }) {
  const patch = buildPatchFromPayload(payload);

  if (Object.keys(patch).length === 0) {
    const err = new Error('No fields provided to update');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  // Validate some critical fields if provided
  if (patch.name !== undefined && (!patch.name || !String(patch.name).trim())) {
    const err = new Error('name cannot be empty');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (patch.subject !== undefined && (!patch.subject || !String(patch.subject).trim())) {
    const err = new Error('subject cannot be empty');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (patch.design !== undefined && (typeof patch.design !== 'object' || patch.design == null)) {
    const err = new Error('design must be an object');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (patch.html !== undefined && (!patch.html || !String(patch.html).trim())) {
    const err = new Error('html cannot be empty');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  if (patch.html !== undefined) {
    validateHtmlSafety(patch.html);
    const extractedVariables = extractVariablesFromHtml(patch.html);
    // Keep DB consistent with html-defined variables.
    patch.variables = extractedVariables;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await emailTemplateRepo.update(client, {
      id,
      updatedByUserId,
      patch: {
        name: patch.name !== undefined ? String(patch.name).trim() : undefined,
        subject: patch.subject !== undefined ? String(patch.subject).trim() : undefined,
        design: patch.design,
        layoutJson: patch.layoutJson,
        html: patch.html,
        variables: patch.variables,
        isActive: patch.isActive,
      },
    });
    if (!updated) {
      await client.query('ROLLBACK');
      return null;
    }
    await client.query('COMMIT');
    return updated;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function softDeleteEmailTemplate({ id, deletedByUserId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ok = await emailTemplateRepo.softDelete(client, { id, deletedByUserId });
    if (!ok) {
      await client.query('ROLLBACK').catch(() => {});
      return false;
    }
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  createEmailTemplate,
  listEmailTemplates,
  getEmailTemplateById,
  updateEmailTemplate,
  softDeleteEmailTemplate,
};

