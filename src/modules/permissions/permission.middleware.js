const constants = require('../../shared/constants');
const permissionService = require('./permission.service');

/**
 * Middleware: require permission for a section and action (view, create, edit, delete).
 * Use after authMiddleware so req.user exists.
 * Admins (legacy role) bypass and are always allowed.
 *
 * @param {string} sectionKey - Section key (e.g. 'notifications', 'products', 'leads')
 * @param {string} action - One of 'view', 'create', 'edit', 'delete'
 * @returns {function(req, res, next)}
 *
 * @example
 * router.get('/products', authMiddleware, requirePermission('products', 'view'), listProducts);
 * router.post('/products', authMiddleware, requirePermission('products', 'create'), createProduct);
 */
function requirePermission(sectionKey, action) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({
        status: constants.HTTP_STATUS.UNAUTHORIZED,
        message: 'Not authenticated',
        data: null,
      });
    }
    const userId = req.user.userId;
    const role = req.user.role;
    const allowed = await permissionService.canAccess(userId, role, sectionKey, action);
    if (!allowed) {
      return res.status(constants.HTTP_STATUS.FORBIDDEN).json({
        status: constants.HTTP_STATUS.FORBIDDEN,
        message: 'Insufficient permissions',
        data: null,
      });
    }
    next();
  };
}

module.exports = {
  requirePermission,
};
