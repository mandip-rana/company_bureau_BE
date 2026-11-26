const { ROLES, ALL_ROLES, isAdmin, isAgent, isCustomer } = require('./roles');
const { RBAC_SECTIONS, RBAC_SECTION_META, RBAC_ACTIONS } = require('./rbac.constants');

/** Notification type: drives UI icon (e.g. assignment, update, comment, mention, status_update). */
const NOTIFICATION_TYPES = {
  ASSIGNMENT: 'assignment',
  UPDATE: 'update',
  COMMENT: 'comment',
  MENTION: 'mention',
  STATUS_UPDATE: 'status_update',
};

module.exports = {
  HTTP_STATUS: {
    OK: 200,
    CREATED: 201,
    ACCEPTED: 202,
    CONFLICT: 409,
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    UNPROCESSABLE_ENTITY: 422,
    BAD_GATEWAY: 502,
    INTERNAL_SERVER_ERROR: 500,
  },
  ROLES,
  ALL_ROLES,
  isAdmin,
  isAgent,
  isCustomer,
  NOTIFICATION_TYPES,
  RBAC_SECTIONS,
  RBAC_SECTION_META,
  RBAC_ACTIONS,
};
