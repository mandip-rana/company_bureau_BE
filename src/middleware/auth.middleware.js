const jwtService = require('../modules/auth/jwt.service');
const logger = require('../infrastructure/logger/logger');
const constants = require('../shared/constants');
const { patchRequestContext } = require('../infrastructure/request-context/request-context');

/**
 * Verify JWT (current or old secret), attach req.user = { userId, role, email, roles }.
 * All protected routes require this middleware.
 */
function authMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'No token provided' });
    }
    const token = authHeader.substring(7).trim();
    const looksLikeJwt = token && token.split('.').length === 3 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
    if (!looksLikeJwt || /your-jwt-token|placeholder/i.test(token)) {
      return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({
        error: 'Invalid or expired token',
        hint: process.env.NODE_ENV !== 'production' ? 'Call GET /api/auth/token (no auth) for a dev token.' : undefined,
      });
    }
    const decoded = jwtService.verifyAccessToken(token);
    req.user = {
      userId: decoded.userId,
      role: decoded.role,
      email: decoded.email,
      sub: decoded.userId,
      // Matrix RBAC: role IDs from JWT — required so requirePermission can use the fast DB path
      // (checkRoleIdsPermissionAny) instead of Redis-backed getUserPermissionMatrix on every request.
      roles: Array.isArray(decoded.roles) ? decoded.roles : [],
    };
    patchRequestContext({
      actorType: 'crm_user',
      actorId: decoded.userId,
      userId: decoded.userId,
    });
    next();
  } catch (err) {
    logger.error('Auth error', { message: err.message });
    res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid or expired token' });
  }
}

module.exports = authMiddleware;
