const {
  normalizeId,
  normalizeIdsFromInput,
  parseOptionalId,
  parseRouteId,
  parsePositiveInt,
} = require('../../shared/utils/id.util.js');
const userService = require('./user.service');
const userManagementService = require('./user-management.service');
const constants = require('../../shared/constants');
const { uploadFileToSpaces } = require('../uploads/upload.service');

function decodeBase64ToBuffer(input) {
  if (!input) return null;
  let s = String(input).trim();
  if (!s) return null;
  // Allow data URI: data:<mime>;base64,<payload>
  const m = s.match(/^data:([^;]+);base64,(.+)$/i);
  if (m) s = m[2];
  // Remove whitespace/newlines
  s = s.replace(/\s+/g, '');
  try {
    return Buffer.from(s, 'base64');
  } catch (_) {
    return null;
  }
}

function normalizeProfileImagePayload(body) {
  if (!body) return null;
  const raw = body.profile_image ?? body.profileImage ?? null;
  if (!raw || typeof raw !== 'object') return null;
  const originalName = (raw.name ?? raw.filename ?? raw.fileName ?? 'profile.png').toString().trim();
  const mimeType = (raw.contentType ?? raw.content_type ?? '').toString().trim() || 'application/octet-stream';
  const base64 =
    raw.contentBytes ?? raw.content_base64 ?? raw.contentBase64 ?? raw.base64 ?? null;
  const buffer = decodeBase64ToBuffer(base64);
  if (!buffer || !buffer.length) return null;
  return { buffer, originalName, mimeType };
}

/** Query: role_ids as UUID array JSON, comma-separated, or repeated params. */
function parseRoleIdsFromQuery(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const ids = normalizeIdsFromInput(Array.isArray(raw) ? raw : String(raw));
  return ids.length ? ids : undefined;
}

function parseDepartmentIdFilter(raw) {
  if (raw == null || String(raw).trim() === '') return undefined;
  return parseOptionalId(raw) ?? undefined;
}

/** Multer/curl --form often sends `"value"` with literal quote characters. */
function sanitizeMultipartField(value) {
  if (value == null) return value;
  if (typeof value !== 'string') return value;
  let s = value.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    s = s.slice(1, -1).trim();
  }
  return s.replace(/\\"/g, '"');
}

function parseBooleanLike(value, fallback = undefined) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const s = sanitizeMultipartField(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'active'].includes(s)) return true;
    if (['false', '0', 'no', 'n', 'inactive'].includes(s)) return false;
  }
  return fallback;
}

/** Active flag for PATCH user — omitted field means leave unchanged. */
function parseUserActiveFromBody(body) {
  if (!body || typeof body !== 'object') return undefined;
  if (body.is_active !== undefined || body.isActive !== undefined) {
    const raw = body.is_active ?? body.isActive;
    if (raw === '' || raw === null) return undefined;
    const parsed = parseBooleanLike(raw, undefined);
    if (parsed === undefined) {
      const err = new Error('is_active must be a boolean or active/inactive');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    return parsed;
  }
  if (body.status !== undefined && body.status !== null && String(body.status).trim() !== '') {
    const parsed = parseBooleanLike(body.status, undefined);
    if (parsed === undefined) {
      const err = new Error('status must be active or inactive');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    return parsed;
  }
  return undefined;
}

function extractRoleIdsFromBody(body) {
  const roleIdsInput =
    body.role_ids ?? body.roleIds ?? body['role_ids[]'] ?? body['roleIds[]'];

  if (roleIdsInput !== undefined) {
    if (Array.isArray(roleIdsInput)) {
      return normalizeIdsFromInput(roleIdsInput);
    }
    return normalizeIdsFromInput(sanitizeMultipartField(String(roleIdsInput)));
  }
  if (body.role_id !== undefined || body.roleId !== undefined) {
    return normalizeIdsFromInput(body.role_id ?? body.roleId);
  }
  return [];
}

async function getById(req, res) {
  try {
    const userId = parseRouteId(req.params.id, 'user id');
    const user = await userService.getById(userId);
    res.status(constants.HTTP_STATUS.OK).json(user);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

async function list(req, res) {
  try {
    const department_id = parseDepartmentIdFilter(
      req.query.department_id ?? req.query.departmentId
    );
    const hasValidDept = department_id != null;

    let role_ids = parseRoleIdsFromQuery(req.query.role_ids ?? req.query.roleIds);
    const singleRole = parseOptionalId(req.query.role_id ?? req.query.roleId);
    if (singleRole) {
      role_ids = [...new Set([...(role_ids || []), singleRole])];
    }

    const hasFilters =
      hasValidDept ||
      role_ids != null ||
      req.query.status != null ||
      (req.query.search && req.query.search.trim());
    const users = hasFilters
      ? await userService.listForManagement({
          department_id: hasValidDept ? department_id : undefined,
          role_id: req.query.role_id,
          role_ids,
          status: req.query.status,
          search: req.query.search,
        })
      : await userService.list();
    res.status(constants.HTTP_STATUS.OK).json({ value: users });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

async function search(req, res) {
  try {
    const periodRaw = req.query.period;
    let dateFrom;
    let dateTo;
    if (periodRaw !== undefined && periodRaw !== null && String(periodRaw).trim() !== '') {
      const { startDate, endDate, error } = userService.resolveUserSearchPeriod(
        periodRaw,
        req.query.start_date ?? req.query.startDate,
        req.query.end_date ?? req.query.endDate
      );
      if (error) {
        return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({ error });
      }
      dateFrom = startDate;
      dateTo = endDate;
    }

    const page = parsePositiveInt(req.query.page, 1);
    const limit = Math.min(parsePositiveInt(req.query.limit, 20), 100);

    const q = req.query.q ?? req.query.search;
    const searchText = q != null && String(q).trim() !== '' ? String(q).trim() : undefined;

    const departmentIdFilter = parseDepartmentIdFilter(
      req.query.department_id ?? req.query.departmentId
    );

    let role_ids = parseRoleIdsFromQuery(req.query.role_ids ?? req.query.roleIds);
    const singleRoleSearch = parseOptionalId(req.query.role_id ?? req.query.roleId);
    if (singleRoleSearch) {
      role_ids = [...new Set([...(role_ids || []), singleRoleSearch])];
    }

    const statusFilter = req.query.status;
    if (
      statusFilter != null &&
      String(statusFilter).trim() !== '' &&
      !['active', 'inactive'].includes(String(statusFilter).trim().toLowerCase())
    ) {
      return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
        error: 'status must be active or inactive when provided',
      });
    }

    const filters = {
      department_id: departmentIdFilter,
      role_id: req.query.role_id,
      role_ids,
      status: statusFilter ? String(statusFilter).trim().toLowerCase() : undefined,
      search: searchText,
      ...(dateFrom && dateTo ? { dateFrom, dateTo } : {}),
    };

    const result = await userService.searchUsers(filters, { page, limit });
    res.status(constants.HTTP_STATUS.OK).json({
      value: result.rows,
      meta: {
        total: result.total,
        page: result.page,
        limit: result.limit,
        total_pages: result.totalPages,
      },
    });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

async function create(req, res) {
  try {
    const body = req.body || {};
    let profileImageUrl = null;
    if (req.file && req.file.buffer) {
      const { url } = await uploadFileToSpaces({
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        folder: 'profile',
      });
      profileImageUrl = url;
    } else {
      // JSON body support: profile_image { name/contentType/contentBytes } or { filename/content_base64 }
      const payload = normalizeProfileImagePayload(body);
      if (payload) {
        // Safety cap: 10MB
        if (payload.buffer.length > 10 * 1024 * 1024) {
          return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
            error: 'profile_image is too large (max 10MB)',
          });
        }
        const { url } = await uploadFileToSpaces({
          buffer: payload.buffer,
          originalName: payload.originalName,
          mimeType: payload.mimeType,
          folder: 'profile',
        });
        profileImageUrl = url;
      }
    }
    const departmentId =
      body.department_id ?? body.departmentId ;
    const roleIds = extractRoleIdsFromBody(body);
    const sentViaEmail = parseBooleanLike(
      body.sent_via_email ?? body.sentViaEmail,
      false
    );
    const data = {
      email: body.email,
      first_name: body.first_name ?? body.firstName,
      last_name: body.last_name ?? body.lastName,
      password: body.password,
      department_id: departmentId != null && departmentId !== '' ? normalizeId(departmentId) : null,
      role_ids: roleIds,
      sent_via_email: sentViaEmail,
      phone_country_code: body.phone_country_code ?? body.phoneCountryCode,
      phone_number: body.phone_number ?? body.phoneNumber,
    };
    const user = await userManagementService.createUserByAdmin(data, profileImageUrl);
    res.status(constants.HTTP_STATUS.CREATED).json(user);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

async function update(req, res) {
  try {
    const userId = parseRouteId(req.params.id, 'user id');
    const body = req.body || {};
    let profileImageUrl = undefined;
    if (req.file && req.file.buffer) {
      const { url } = await uploadFileToSpaces({
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        folder: 'profile',
      });
      profileImageUrl = url;
    } else {
      const payload = normalizeProfileImagePayload(body);
      if (payload) {
        if (payload.buffer.length > 10 * 1024 * 1024) {
          return res.status(constants.HTTP_STATUS.BAD_REQUEST).json({
            error: 'profile_image is too large (max 10MB)',
          });
        }
        const { url } = await uploadFileToSpaces({
          buffer: payload.buffer,
          originalName: payload.originalName,
          mimeType: payload.mimeType,
          folder: 'profile',
        });
        profileImageUrl = url;
      }
    }
    const departmentId = sanitizeMultipartField(body.department_id ?? body.departmentId);
    const roleIds =
      body.role_ids !== undefined ||
      body.roleIds !== undefined ||
      body['role_ids[]'] !== undefined ||
      body['roleIds[]'] !== undefined ||
      body.role_id !== undefined ||
      body.roleId !== undefined
        ? extractRoleIdsFromBody(body)
        : undefined;
    const isActive = parseUserActiveFromBody(body);
    const data = {
      first_name: sanitizeMultipartField(body.first_name ?? body.firstName),
      last_name: sanitizeMultipartField(body.last_name ?? body.lastName),
      email: sanitizeMultipartField(body.email),
      phone_country_code: sanitizeMultipartField(
        body.phone_country_code ?? body.phoneCountryCode
      ),
      phone_number: sanitizeMultipartField(body.phone_number ?? body.phoneNumber),
      department_id:
        departmentId !== undefined && departmentId !== null && departmentId !== ''
          ? normalizeId(departmentId)
          : undefined,
      role_ids:
        roleIds,
      is_active: isActive,
    };
    const user = await userManagementService.updateUserByAdmin(userId, data, profileImageUrl);
    res.status(constants.HTTP_STATUS.OK).json(user);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

async function remove(req, res) {
  try {
    const userId = parseRouteId(req.params.id, 'user id');
    const actorUserId = req.user && req.user.userId;
    const result = await userManagementService.deleteUserByAdmin(userId, actorUserId);
    res.status(constants.HTTP_STATUS.OK).json(result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

/** Admin: send set-password invite email (for users created without sent_via_email). */
async function sendSetPasswordEmail(req, res) {
  try {
    const userId = parseRouteId(req.params.id, 'user id');
    const result = await userManagementService.resendSetPasswordEmailByAdmin(userId);
    res.status(constants.HTTP_STATUS.OK).json(result);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    res.status(status).json({ error: err.message });
  }
}

module.exports = {
  getById,
  list,
  search,
  create,
  update,
  remove,
  sendSetPasswordEmail,
};
