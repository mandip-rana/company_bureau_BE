const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const authRepository = require('./auth.repository');
const userRepository = require('../../database/repositories/user.repository');
const roleRepository = require('../../database/repositories/role.repository');
const departmentRepository = require('../../database/repositories/department.repository');
const { pool } = require('../../config/database');
const passwordService = require('./password.service');
const jwtService = require('./jwt.service');
const refreshTokenService = require('./refresh-token.service');
const constants = require('../../shared/constants');
const permissionService = require('../permissions/permission.service');

/** Resolve role for JWT: derive from dynamic user_roles (roles.name) by priority, else users.role. */
async function resolveRoleForUser(userId, fallbackRole) {
  const roleIds = await roleRepository.getRoleIdsByUserId(userId);
  if (!roleIds || roleIds.length === 0) {
    return fallbackRole || constants.ROLES.CUSTOMER;
  }
  const roles = (await Promise.all(roleIds.map((id) => roleRepository.findById(id)))).filter(Boolean);
  if (!roles.length) return fallbackRole || constants.ROLES.CUSTOMER;
  // Choose role with lowest priority number, then alphabetically by name
  roles.sort((a, b) => {
    const pa = a.priority != null ? Number(a.priority) : 100;
    const pb = b.priority != null ? Number(b.priority) : 100;
    if (pa !== pb) return pa - pb;
    return String(a.name).localeCompare(String(b.name));
  });
  return roles[0].name;
}

const DEFAULT_DEPARTMENT_NAME = 'Sales(Default)';

async function getRoleIdsForUser(userId) {
  const roleResult = await pool.query(
    `
      SELECT role_id
      FROM user_roles
      WHERE user_id = $1
      ORDER BY role_id ASC
    `,
    [userId]
  );
  return normalizeIds(roleResult.rows.map((row) => row.role_id));
}

async function login(email, password) {
  const user = await authRepository.findUserByEmail(email);
  if (!user) throw Object.assign(new Error('Invalid email or password'), { statusCode: constants.HTTP_STATUS.UNAUTHORIZED });
  if (!user.is_active) throw Object.assign(new Error('Account is disabled'), { statusCode: constants.HTTP_STATUS.FORBIDDEN });
  const valid = await passwordService.compare(password, user.password_hash);
  if (!valid) throw Object.assign(new Error('Invalid email or password'), { statusCode: constants.HTTP_STATUS.UNAUTHORIZED });

  // Matrix RBAC: fetch all role IDs assigned to this user from the junction table.
  const roles = await getRoleIdsForUser(user.id);

  const role = await resolveRoleForUser(user.id, user.role);
  const accessToken = jwtService.signAccessToken({
    userId: user.id,
    role,
    email: user.email,
    // Include all assigned role IDs in JWT for RBAC-aware authorization checks.
    roles,
  });
  const refreshToken = await refreshTokenService.createRefreshToken(user.id);
  const permissions = await permissionService.getPermissionsMatrixForRoleIds(roles);
  return {
    accessToken,
    refreshToken,
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    permissions,
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      role,
      roles,
      profile_image_url: user.profile_image_url ?? null,
    },
  };
}

async function register({ email, password, role = constants.ROLES.CUSTOMER, first_name, last_name, department_id }) {
  const existing = await authRepository.findUserByEmail(email);
  if (existing) throw Object.assign(new Error('Email already registered'), { statusCode: constants.HTTP_STATUS.BAD_REQUEST });

  const normalizedRole =
    typeof role === 'string' && role.trim() ? role.trim() : constants.ROLES.CUSTOMER;

  let resolvedDepartmentId = null;
  if (normalizedRole === constants.ROLES.AGENT) {
    resolvedDepartmentId = department_id != null ? parseOptionalId(department_id) : null;
    if (resolvedDepartmentId == null) {
      const defaultDept = await departmentRepository.findByName(DEFAULT_DEPARTMENT_NAME);
      resolvedDepartmentId = defaultDept ? defaultDept.id : null;
    }
  }

  const passwordHash = await passwordService.hash(password);
  const user = await userRepository.create({
    email,
    passwordHash,
    role: normalizedRole,
    first_name,
    last_name,
    department_id: resolvedDepartmentId,
  });
  const accessToken = jwtService.signAccessToken({
    userId: user.id,
    role: user.role,
    email: user.email,
    roles: await getRoleIdsForUser(user.id),
  });
  const refreshToken = await refreshTokenService.createRefreshToken(user.id);
  return {
    accessToken,
    refreshToken,
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    user: { id: user.id, email: user.email, first_name: user.first_name, last_name: user.last_name, role: user.role },
  };
}

async function refresh(refreshTokenRaw) {
  const result = await refreshTokenService.validateAndRotate(refreshTokenRaw);
  if (!result) throw Object.assign(new Error('Invalid or expired refresh token'), { statusCode: constants.HTTP_STATUS.UNAUTHORIZED });

  const user = await userRepository.findById(result.userId);
  if (!user || !user.is_active) throw Object.assign(new Error('User not found or disabled'), { statusCode: constants.HTTP_STATUS.UNAUTHORIZED });

  const role = await resolveRoleForUser(user.id, user.role);
  const roles = await getRoleIdsForUser(user.id);
  const accessToken = jwtService.signAccessToken({
    userId: user.id,
    role,
    email: user.email,
    roles,
  });
  return {
    accessToken,
    refreshToken: result.newRefreshToken,
    expiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    user: { id: user.id, email: user.email, first_name: user.first_name, last_name: user.last_name, role, roles },
  };
}

async function logout(userId) {
  await refreshTokenService.revokeAllForUser(userId);
  return { ok: true };
}

/**
 * Set password using a one-time token (from welcome email link). Expiry: JWT_SET_PASSWORD_EXPIRES_IN.
 */
async function setPasswordWithToken(token, newPassword) {
  if (!token || !newPassword || typeof newPassword !== 'string') {
    throw Object.assign(new Error('Token and new password are required'), { statusCode: constants.HTTP_STATUS.BAD_REQUEST });
  }
  if (newPassword.length < 6) {
    throw Object.assign(new Error('Password must be at least 6 characters'), { statusCode: constants.HTTP_STATUS.BAD_REQUEST });
  }
  const decoded = jwtService.verifySetPasswordToken(token.trim());
  const passwordHash = await passwordService.hash(newPassword);
  const updated = await userRepository.updatePassword(decoded.userId, passwordHash);
  if (!updated) {
    throw Object.assign(new Error('User not found'), { statusCode: constants.HTTP_STATUS.NOT_FOUND });
  }
  return { ok: true };
}

module.exports = {
  login,
  register,
  refresh,
  logout,
  setPasswordWithToken,
};
