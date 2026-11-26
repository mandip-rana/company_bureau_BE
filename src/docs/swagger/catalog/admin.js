const { defineModule, listEp } = require('../helpers');

module.exports = [
  defineModule({
    tag: 'Users',
    description: 'CRM users and agents.',
    basePath: '/users',
    endpoints: [
      listEp('/list', 'List users'),
      listEp('/search', 'Search users'),
      { method: 'get', path: '/{id}', summary: 'Get user' },
      { method: 'post', path: '/create', summary: 'Create user' },
      { method: 'patch', path: '/{id}', summary: 'Update user' },
      {
        method: 'post',
        path: '/{id}/send-set-password-email',
        summary: 'Send set-password invite email to user',
      },
      { method: 'delete', path: '/{id}', summary: 'Delete user' },
    ],
  }),
  defineModule({
    tag: 'Departments',
    description: 'Teams/departments and agents per department.',
    basePath: '/departments',
    endpoints: [
      { method: 'get', path: '/list', summary: 'List departments' },
      { method: 'get', path: '/agents', summary: 'List all agents' },
      { method: 'get', path: '/{department_id}/agents', summary: 'Agents in department' },
    ],
  }),
  defineModule({
    tag: 'Settings',
    description: 'Admin settings: departments and RBAC roles.',
    basePath: '/settings',
    endpoints: [
      listEp('/departments', 'Settings departments'),
      listEp('/roles', 'List roles'),
      { method: 'get', path: '/roles/sections', summary: 'RBAC sections catalog' },
    ],
  }),
  defineModule({
    tag: 'Dropdowns',
    description: 'Reference data for forms (statuses, sub-services, etc.).',
    basePath: '/dropdowns',
    endpoints: [
      { method: 'get', path: '/list', summary: 'All dropdown groups' },
      { method: 'get', path: '/sub-services', summary: 'Sub-services list' },
      { method: 'get', path: '/{key}', summary: 'Dropdown by key' },
    ],
  }),
  defineModule({
    tag: 'Assignment Rules',
    description: 'Auto-assign leads/orders to teams/users on order form submit.',
    basePath: '/assignment-rules',
    endpoints: [
      listEp('/', 'List assignment rules'),
      { method: 'post', path: '/', summary: 'Create rule' },
      { method: 'patch', path: '/{id}', summary: 'Update rule' },
    ],
  }),
  defineModule({
    tag: 'Services',
    description: 'Service catalogue and workflow stage templates.',
    basePath: '/services',
    endpoints: [
      { method: 'get', path: '/subservices', summary: 'Sub-services dropdown data' },
      { method: 'get', path: '/{service_key}/stages', summary: 'Stages for service key' },
    ],
  }),
  defineModule({
    tag: 'Uploads',
    description: 'S3 folder uploads (brochures, attachments).',
    basePath: '/uploads',
    endpoints: [
      { method: 'get', path: '/{folder}', summary: 'List files in folder' },
      { method: 'post', path: '/{folder}', summary: 'Upload file (multipart field `file`)' },
    ],
  }),
  defineModule({
    tag: 'Notes',
    description: 'Notes on leads, clients, and orders.',
    basePath: '/notes',
    endpoints: [
      { method: 'get', path: '/lead/{lead_id}', summary: 'Notes for lead' },
      { method: 'post', path: '/lead/{lead_id}', summary: 'Add lead note' },
      { method: 'get', path: '/client/{client_id}', summary: 'Notes for client' },
      { method: 'get', path: '/order/{order_id}', summary: 'Notes for order' },
    ],
  }),
  defineModule({
    tag: 'Recurring Services',
    description: 'Ongoing/recurring service entities (RS portfolio).',
    basePath: '/recurring-services',
    endpoints: [
      { method: 'get', path: '/list', summary: 'List recurring services' },
      { method: 'get', path: '/{id}', summary: 'Get recurring service by id' },
      { method: 'patch', path: '/{id}', summary: 'Update recurring service (edit modal)' },
    ],
  }),
  defineModule({
    tag: 'Shelf Directors',
    description: 'Shelf director pool for readymade formations.',
    basePath: '/shelf-directors',
    endpoints: [
      { method: 'post', path: '/add', summary: 'Add shelf director' },
      listEp('/list', 'List shelf directors'),
      listEp('/search', 'Search shelf directors'),
    ],
  }),
  defineModule({
    tag: 'Readymade Companies',
    description: 'Shelf/readymade company inventory.',
    basePath: '/readymade-companies',
    endpoints: [
      { method: 'post', path: '/create', summary: 'Create readymade company' },
      listEp('/list', 'List readymade companies'),
      listEp('/search', 'Search readymade companies'),
    ],
  }),
  defineModule({
    tag: 'Document Templates',
    description: 'PDF/Word templates for document generation.',
    basePath: '/templates',
    endpoints: [
      { method: 'post', path: '/create', summary: 'Create template' },
      listEp('/list', 'List templates'),
    ],
  }),
  defineModule({
    tag: 'Generated Documents',
    description: 'Generate documents from templates for orders/clients.',
    basePath: '/documents',
    endpoints: [
      { method: 'post', path: '/generate', summary: 'Generate document' },
      listEp('/list', 'List generated documents'),
    ],
  }),
  defineModule({
    tag: 'Calls',
    description: '3CX telephony webhook and call log.',
    basePath: '/calls',
    endpoints: [
      { method: 'post', path: '/3CX-webhook', summary: '3CX webhook', secured: false },
      listEp('/', 'List calls'),
    ],
  }),
  defineModule({
    tag: 'Dashboard',
    description: 'Dashboard widgets (stub/placeholder in some builds).',
    basePath: '/dashboard',
    endpoints: [{ method: 'get', path: '/', summary: 'Dashboard root' }],
  }),
  defineModule({
    tag: 'Activities',
    description: 'Cross-entity activity feed (stub in some builds).',
    basePath: '/activities',
    endpoints: [{ method: 'get', path: '/', summary: 'Activities root' }],
  }),
];
