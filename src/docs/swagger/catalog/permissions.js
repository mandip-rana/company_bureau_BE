const { defineModule } = require('../helpers');

module.exports = defineModule({
  tag: 'Permissions',
  description: 'Current user RBAC matrix (which sections/actions are allowed).',
  basePath: '/permissions',
  endpoints: [
    {
      method: 'get',
      path: '/me',
      summary: 'My permissions',
      description: 'Returns the permission matrix for the authenticated user (used by the CRM shell UI).',
    },
  ],
});
