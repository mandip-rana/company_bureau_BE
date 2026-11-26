const constants = require('../shared/constants');

/**
 * Require one of the given roles. Use after authMiddleware.
 * Example: router.get('/admin', authMiddleware, roleMiddleware(['admin']), handler)
 */
function roleMiddleware(allowedRoles) {
  const set = new Set(Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles]);
  return (req, res, next) => {
    if (!req.user) return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'Not authenticated' });
    if (!set.has(req.user.role)) return res.status(constants.HTTP_STATUS.FORBIDDEN).json({ error: 'Insufficient permissions' });
    next();
  };
}

module.exports = roleMiddleware;
