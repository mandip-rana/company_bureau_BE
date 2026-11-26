const constants = require('../../shared/constants');
const permissionService = require('./permission.service');

async function me(req, res) {
  try {
    const userId = req.user && req.user.userId;
    if (!userId) {
      return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({
        status: constants.HTTP_STATUS.UNAUTHORIZED,
        message: 'Not authenticated',
        data: null,
      });
    }

    const legacyRole = req.user && req.user.role;
    const roleIds = req.user && Array.isArray(req.user.roles) ? req.user.roles : [];

    // Admin bypass: return all sections with full flags
    if (permissionService.isAdminRole(legacyRole)) {
      const matrix = await permissionService.getPermissionsMatrixForUserId(userId);
      const full = matrix.map((s) => ({
        ...s,
        can_view: true,
        can_create: true,
        can_edit: true,
        can_delete: true,
      }));
      return res.status(constants.HTTP_STATUS.OK).json({
        status: constants.HTTP_STATUS.OK,
        message: 'Permissions retrieved',
        data: full,
      });
    }

    const data =
      roleIds.length > 0
        ? await permissionService.getPermissionsMatrixForRoleIds(roleIds)
        : await permissionService.getPermissionsMatrixForUserId(userId);

    return res.status(constants.HTTP_STATUS.OK).json({
      status: constants.HTTP_STATUS.OK,
      message: 'Permissions retrieved',
      data,
    });
  } catch (err) {
    return res.status(constants.HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      status: constants.HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to retrieve permissions',
      data: null,
    });
  }
}

module.exports = { me };

