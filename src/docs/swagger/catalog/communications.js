const { defineModule, listEp } = require('../helpers');

module.exports = [
  defineModule({
    tag: 'Emails',
    description: 'CRM email compose, send, and thread listing.',
    basePath: '/emails',
    endpoints: [
      { method: 'post', path: '/send', summary: 'Send email' },
      { method: 'post', path: '/draft', summary: 'Save draft' },
      listEp('/', 'List emails'),
    ],
  }),
  defineModule({
    tag: 'Threads',
    description: 'Email thread views (inbox, sent, linked to leads/clients).',
    basePath: '/threads',
    endpoints: [
      listEp('/', 'List threads'),
      { method: 'get', path: '/{thread_id}', summary: 'Get thread' },
      { method: 'get', path: '/{thread_id}/messages', summary: 'Thread messages' },
    ],
  }),
  defineModule({
    tag: 'Outlook Mail',
    description: 'Microsoft 365 mailbox OAuth, sync, and CRM-linked mail operations.',
    basePath: '/outlook-mail',
    endpoints: [
      { method: 'get', path: '/connect', summary: 'Start OAuth connect' },
      { method: 'get', path: '/callback', summary: 'OAuth callback', secured: false },
      { method: 'get', path: '/mailboxes', summary: 'List connected mailboxes' },
      { method: 'post', path: '/sync', summary: 'Trigger mailbox sync' },
    ],
  }),
  defineModule({
    tag: 'Notifications',
    description: 'In-app notifications (also pushed via Socket.IO).',
    basePath: '/notifications',
    endpoints: [
      listEp('/', 'List notifications'),
      { method: 'patch', path: '/{id}/read', summary: 'Mark notification read' },
      { method: 'post', path: '/mark-all-read', summary: 'Mark all read' },
    ],
  }),
  defineModule({
    tag: 'Email Campaigns',
    description: 'Bulk email groups and campaigns with open tracking.',
    basePath: '/email-campaigns',
    endpoints: [
      listEp('/groups', 'List campaign groups'),
      { method: 'post', path: '/groups/{group_id}/campaigns', summary: 'Create campaign' },
      { method: 'post', path: '/campaigns/{campaign_id}/send', summary: 'Send campaign' },
      {
        method: 'get',
        path: '/track/open/{token}',
        summary: 'Open tracking pixel',
        secured: false,
      },
    ],
  }),
  defineModule({
    tag: 'Email Templates',
    description: 'Reusable Handlebars email templates.',
    basePath: '/email-templates',
    endpoints: [
      listEp('/', 'List templates'),
      { method: 'post', path: '/', summary: 'Create template' },
      { method: 'patch', path: '/{id}', summary: 'Update template' },
    ],
  }),
];
