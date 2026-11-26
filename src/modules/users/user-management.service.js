const {
  normalizeId,
  normalizeIds,
  normalizeIdsFromInput,
  parseOptionalId,
  isValidId,
  sameId,
} = require('../../shared/utils/id.util.js');
const crypto = require('crypto');
const { pool } = require('../../config/database');
const userRepo = require('../../database/repositories/user.repository');
const roleRepo = require('../../database/repositories/role.repository');
const departmentRepo = require('../../database/repositories/department.repository');
const passwordService = require('../auth/password.service');
const jwtService = require('../auth/jwt.service');
const constants = require('../../shared/constants');
const { sendMail } = require('../../infrastructure/email/ses.service');
const logger = require('../../infrastructure/logger/logger');
const DEFAULT_DEPARTMENT_NAME = 'Sales(Default)';

const FRONTEND_URL = process.env.FRONTEND_URL;

function buildSetPasswordLink(userId) {
  if (!FRONTEND_URL || !String(FRONTEND_URL).trim()) {
    const err = new Error('FRONTEND_URL is not configured');
    err.statusCode = constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    throw err;
  }
  const setPasswordToken = jwtService.signSetPasswordToken(userId);
  return `${FRONTEND_URL.replace(/\/+$/, '')}/set-password?token=${setPasswordToken}`;
}

/**
 * Send welcome email with a set-password link (no plain password). More secure.
 * Link is valid for 24 hours (JWT_SET_PASSWORD_EXPIRES_IN).
 */
async function sendWelcomeEmailWithSetPasswordLink({
  to,
  firstName,
  lastName,
  setPasswordLink,
  departmentName,
  roleNames,
  isResend = false,
}) {
  const name = [firstName, lastName].filter(Boolean).join(' ').trim() || 'User';
  const departmentLine = departmentName ? `Department: ${departmentName}` : '';
  const rolesLine = roleNames && roleNames.length ? `Roles: ${roleNames.join(', ')}` : '';
  const introLine = isResend
    ? 'An administrator has sent you a link to set your password for Company Bureau CRM.'
    : 'Your account has been created.';
  const subject = isResend
    ? 'Company Bureau CRM – Set your password'
    : 'Welcome to Company Bureau CRM – Set your password';
  const body = [
    `Hello ${name},`,
    '',
    introLine,
    '',
    `Email: ${to}`,
    '',
    departmentLine,
    rolesLine,
    '',
    'Click the link below to set your password and sign in (link valid for 24 hours):',
    setPasswordLink,
    '',
    'Best regards,',
    'Company Bureau CRM',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: sans-serif; line-height: 1.5;">
  <p>Hello ${name},</p>
  <p>${introLine}</p>
  <table style="border-collapse: collapse; margin: 1em 0;">
    <tr><td style="padding: 4px 8px;"><strong>Email:</strong></td><td>${to}</td></tr>
    ${departmentName ? `<tr><td style="padding: 4px 8px;"><strong>Department:</strong></td><td>${departmentName}</td></tr>` : ''}
    ${roleNames && roleNames.length ? `<tr><td style="padding: 4px 8px;"><strong>Roles:</strong></td><td>${roleNames.join(', ')}</td></tr>` : ''}
  </table>
  <p>Click the link below to set your password and sign in (link valid for 24 hours):</p>
  <p><a href="${setPasswordLink}" style="color: #2563eb;">Set your password</a></p>
  <p>Best regards,<br/>Company Bureau</p>
</body>
</html>`;

  try {
    await sendMail({
      to,
      subject,
      text: body,
      html,
    });
  } catch (err) {
    logger.warn('Failed to send set-password email', { to, isResend, error: err.message });
    throw err;
  }
}

/**
 * List users for management UI with optional filters (department_id, role_id, role_ids, status, search).
 */
async function listForManagement(filters = {}) {
  let dep;
  if (filters.department_id != null && String(filters.department_id).trim() !== '') {
    dep = parseOptionalId(filters.department_id) ?? undefined;
  }
  return userRepo.listForManagement({
    department_id: dep,
    role_id: filters.role_id,
    role_ids: filters.role_ids,
    status: filters.status,
    search: filters.search?.trim() || undefined,
  });
}

/**
 * Create user by admin: department, roles, optional send_via_email, optional profile_image_url.
 * Dynamic roles: role_id/role_ids are validated against roles table.
 * user_roles is source of truth; users.role is set to the selected primary role name (lowest priority).
 */
async function createUserByAdmin(data, profileImageUrl = null) {
  const email = (data.email || '').trim().toLowerCase();
  if (!email) {
    const err = new Error('Email is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await userRepo.findByEmail(email);
  if (existing) {
    const err = new Error('Email already registered');
    err.statusCode = constants.HTTP_STATUS.CONFLICT;
    throw err;
  }

  const firstName = (data.first_name || data.firstName || '').trim() || null;
  const lastName = (data.last_name || data.lastName || '').trim() || null;
  const departmentId = data.department_id ?? data.departmentId ?? null;
  const roleIdsRaw = normalizeIdsFromInput(
    data.role_ids ?? data.roleIds ?? data.role_id ?? data.roleId
  );
  const uniqueRoleIds = roleIdsRaw;
  const sendViaEmail = Boolean(data.sent_via_email ?? data.sentViaEmail ?? data.send_via_email);

  let passwordHash;
  if (sendViaEmail) {
    const randomPassword = crypto.randomBytes(24).toString('hex');
    passwordHash = await passwordService.hash(randomPassword);
  } else {
    const passwordPlain = data.password || data.password_plain;
    if (!passwordPlain || typeof passwordPlain !== 'string' || passwordPlain.length < 6) {
      const err = new Error('Password is required and must be at least 6 characters');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    passwordHash = await passwordService.hash(passwordPlain);
  }

  let resolvedDepartmentId =
    parseOptionalId(data.department_id ?? data.departmentId) ??
    (data.department_id ?? data.departmentId ?? null);
  if (!resolvedDepartmentId) {
    const defaultDept = await departmentRepo.findByName(DEFAULT_DEPARTMENT_NAME);
    if (defaultDept) resolvedDepartmentId = defaultDept.id;
  }
  const client = await pool.connect();
  let userRow;
  try {
    await client.query('BEGIN');

    let primaryRoleName = constants.ROLES.CUSTOMER;
    if (uniqueRoleIds.length) {
      const lookedUp = await Promise.all(uniqueRoleIds.map((id) => roleRepo.findById(id)));
      const roles = lookedUp.filter(Boolean);
      if (roles.length !== uniqueRoleIds.length) {
        const invalidIds = uniqueRoleIds.filter((id, idx) => !lookedUp[idx]);
        const err = new Error(`Invalid role_id/role_ids: ${invalidIds.join(', ')}`);
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      roles.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
      primaryRoleName = roles[0].name;
    }

    userRow = await userRepo.createWithClient(client, {
      email,
      passwordHash,
      role: primaryRoleName,
      first_name: firstName,
      last_name: lastName,
      department_id: resolvedDepartmentId,
      profile_image_url: profileImageUrl,
      phone_country_code: data.phone_country_code ?? data.phoneCountryCode ?? null,
      phone_number: data.phone_number ?? data.phoneNumber ?? null,
    });

    if (uniqueRoleIds.length > 0) {
      await roleRepo.setUserRoles(client, userRow.id, uniqueRoleIds);
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const user = userRepo.toUser(userRow);
  const departmentName = departmentId ? (await departmentRepo.findById(departmentId))?.name : null;
  const roleNames = uniqueRoleIds.length
    ? (await Promise.all(uniqueRoleIds.map((id) => roleRepo.findById(id))))
        .filter(Boolean)
        .map((r) => r.name)
    : [];

  if (sendViaEmail) {
    const setPasswordLink = buildSetPasswordLink(userRow.id);
    await sendWelcomeEmailWithSetPasswordLink({
      to: email,
      firstName: user.first_name,
      lastName: user.last_name,
      setPasswordLink,
      departmentName: departmentName ?? undefined,
      roleNames,
    });
  }

  const roles = uniqueRoleIds.length
    ? (await Promise.all(uniqueRoleIds.map((id) => roleRepo.findById(id))))
        .filter(Boolean)
        .map((r) => ({ id: r.id, name: r.name }))
    : [];
  return {
    ...user,
    departmentName: departmentName ?? null,
    roles,
  };
}

/**
 * Update user by admin: department, roles, profile image, etc.
 */
async function updateUserByAdmin(userId, data, profileImageUrl = null) {
  const numId = normalizeId(userId);
  if (!numId || !isValidId(numId)) {
    const err = new Error('Invalid user id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const existing = await userRepo.findById(numId);
  if (!existing) {
    const err = new Error('User not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const updatePayload = {};
  if (data.first_name !== undefined) updatePayload.first_name = data.first_name?.trim() || null;
  if (data.last_name !== undefined) updatePayload.last_name = data.last_name?.trim() || null;
  if (data.email !== undefined) {
    const email = (data.email || '').trim().toLowerCase();
    if (!email) {
      const err = new Error('Email cannot be empty');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    const other = await userRepo.findByEmail(email);
    if (other && !sameId(other.id, numId)) {
      const err = new Error('Email already in use');
      err.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw err;
    }
    updatePayload.email = email;
  }
  if (data.phone_country_code !== undefined)
    updatePayload.phone_country_code = data.phone_country_code ?? null;
  if (data.phone_number !== undefined) updatePayload.phone_number = data.phone_number ?? null;
  const deptId = data.department_id ?? data.departmentId;
  if (deptId !== undefined) updatePayload.department_id = deptId != null ? normalizeId(deptId) : null;
  if (data.is_active !== undefined) updatePayload.is_active = data.is_active;
  if (profileImageUrl !== undefined) updatePayload.profile_image_url = profileImageUrl ?? null;

  // Dynamic role update (role_id + role_ids). Validates all ids exist before writing user_roles.
  const roleIdsRaw = data.role_ids ?? data.roleIds;
  const roleIdSingle = data.role_id ?? data.roleId;
  if (roleIdsRaw !== undefined || roleIdSingle !== undefined) {
    const uniqueNextRoleIds =
      roleIdsRaw !== undefined
        ? normalizeIdsFromInput(roleIdsRaw)
        : normalizeIdsFromInput(roleIdSingle);

    if (uniqueNextRoleIds.length === 0) {
      await roleRepo.setUserRoles(pool, numId, []);
    } else {
      const lookedUp = await Promise.all(uniqueNextRoleIds.map((id) => roleRepo.findById(id)));
      const roles = lookedUp.filter(Boolean);
      if (roles.length !== uniqueNextRoleIds.length) {
        const invalidIds = uniqueNextRoleIds.filter((id, idx) => !lookedUp[idx]);
        const err = new Error(`Invalid role_id/role_ids: ${invalidIds.join(', ')}`);
        err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
        throw err;
      }
      roles.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));
      updatePayload.role = roles[0].name;
      await roleRepo.setUserRoles(pool, numId, uniqueNextRoleIds);
    }
  }

  if (Object.keys(updatePayload).length > 0) {
    await userRepo.update(numId, updatePayload);
  }

  const updated = await userRepo.findById(numId);
  const roleIdsActual = await roleRepo.getRoleIdsByUserId(numId);
  const roles = roleIdsActual.length
    ? (await Promise.all(roleIdsActual.map((id) => roleRepo.findById(id))))
        .filter(Boolean)
        .map((r) => ({ id: r.id, name: r.name }))
    : [];
  const dept = updated.departmentId ? await departmentRepo.findById(updated.departmentId) : null;
  return {
    ...userRepo.toUser(updated),
    departmentName: dept?.name ?? null,
    roles,
  };
}

/**
 * Delete user (admin). Removes user_roles and other user-owned auth/mailbox rows.
 * Departments and roles master records are not deleted.
 */
async function deleteUserByAdmin(userId, actorUserId = null) {
  const uid = normalizeId(userId);
  if (!uid || !isValidId(uid)) {
    const err = new Error('Invalid user id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (actorUserId && sameId(actorUserId, uid)) {
    const err = new Error('You cannot delete your own account');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const existing = await userRepo.findById(uid);
  if (!existing) {
    const err = new Error('User not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const deletedId = await userRepo.deleteById(client, uid);
    if (!deletedId) {
      const err = new Error('User not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    await client.query('COMMIT');
    return { deleted: true, id: deletedId };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23503') {
      const blocked = new Error(
        'User cannot be deleted because they are still referenced by orders, tasks, or other records. Reassign or remove those references first.'
      );
      blocked.statusCode = constants.HTTP_STATUS.CONFLICT;
      throw blocked;
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Admin: send set-password invite email to an existing user (e.g. created with sent_via_email=false).
 * Does not change password or user record; uses same /set-password flow as welcome email.
 */
async function resendSetPasswordEmailByAdmin(userId) {
  const uid = normalizeId(userId);
  if (!uid || !isValidId(uid)) {
    const err = new Error('Invalid user id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const row = await userRepo.findById(uid);
  if (!row) {
    const err = new Error('User not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const email = (row.email || '').trim().toLowerCase();
  if (!email) {
    const err = new Error('User has no email address');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const user = userRepo.toUser(row);
  const roleIds = await roleRepo.getRoleIdsByUserId(uid);
  const roleNames = roleIds.length
    ? (await Promise.all(roleIds.map((id) => roleRepo.findById(id))))
        .filter(Boolean)
        .map((r) => r.name)
    : [];
  const dept = row.department_id ? await departmentRepo.findById(row.department_id) : null;

  const setPasswordLink = buildSetPasswordLink(uid);
  await sendWelcomeEmailWithSetPasswordLink({
    to: email,
    firstName: user.first_name,
    lastName: user.last_name,
    setPasswordLink,
    departmentName: dept?.name ?? undefined,
    roleNames,
    isResend: true,
  });

  return {
    sent: true,
    userId: uid,
    email,
  };
}

module.exports = {
  listForManagement,
  createUserByAdmin,
  updateUserByAdmin,
  deleteUserByAdmin,
  resendSetPasswordEmailByAdmin,
  sendWelcomeEmailWithSetPasswordLink,
};
