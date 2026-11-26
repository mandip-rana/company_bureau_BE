const { checkRoleIdsPermissionAny, checkUserPermissionAny } = require('./rbac.service');
const rbacLogger = require('../infrastructure/logger/logger').child({ module: 'rbac' });

const RBAC_CACHE_DEBUG =
  process.env.RBAC_CACHE_DEBUG === '1' || String(process.env.RBAC_CACHE_DEBUG).toLowerCase() === 'true';

/**
 * Enforce RBAC for one section key or many (OR): user must have `action`
 * on at least one section in the list.
 *
 * @param {string|string[]} sectionKeyOrKeys - e.g. 'clients' or ['clients','orders']
 * @param {string} action - RBAC_ACTIONS.* (can_view, etc.)
 */
function requirePermission(sectionKeyOrKeys, action) {
  return async function permissionMiddleware(req, res, next) {
    try {
      const userId = req.user && req.user.userId;
      const legacyRole = req.user && req.user.role;
      const roleIds = req.user && req.user.roles;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized: missing authenticated user context',
        });
      }

      // Legacy SUPER ADMIN bypass: if JWT role is `admin`, allow all.
      if (legacyRole === 'admin') return next();

      const sectionKeys = Array.isArray(sectionKeyOrKeys)
        ? sectionKeyOrKeys
        : [sectionKeyOrKeys];
      if (sectionKeys.length === 0) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: insufficient permission',
        });
      }

      if (RBAC_CACHE_DEBUG) {
        rbacLogger.debug('[RBAC][Middleware] check', {
          userId,
          legacyRole,
          hasRoleIds: Array.isArray(roleIds) && roleIds.length > 0,
          sectionKeys,
          action,
          method: req.method,
          path: req.originalUrl || req.url,
        });
      }

      // Prefer checking against role IDs embedded in JWT (Matrix RBAC).
      // Falls back to DB join via user_roles when role IDs aren't present.
      // One or many section keys: user needs the action on at least one section (OR).
      const isAllowed = Array.isArray(roleIds) && roleIds.length
        ? await checkRoleIdsPermissionAny(roleIds, sectionKeys, action)
        : await checkUserPermissionAny(userId, sectionKeys, action);
      if (!isAllowed) {
        if (RBAC_CACHE_DEBUG) {
          rbacLogger.debug('[RBAC][Middleware] deny', { userId, sectionKeys, action });
        }
        return res.status(403).json({
          success: false,
          message: 'Forbidden: insufficient permission',
        });
      }

      if (RBAC_CACHE_DEBUG) {
        rbacLogger.debug('[RBAC][Middleware] allow', { userId, sectionKeys, action });
      }
      return next();
    } catch (error) {
      return res.status(500).json({
        success: false,
        message: 'Internal server error while checking permissions',
      });
    }
  };
}

module.exports = {
  requirePermission,
};
