const { defineModule } = require('../helpers');

function integrationModule(tag, basePath, description, endpoints) {
  return defineModule({ tag, basePath, description, endpoints });
}

module.exports = [
  integrationModule('Integrations — AML HQ', '/aml', 'AML HQ profile sync, risk, and onboarding.', [
    { method: 'post', path: '/authenticate', summary: 'Authenticate with AML HQ', secured: false },
    { method: 'get', path: '/clients/{clientId}', summary: 'Get AML client profile' },
    { method: 'post', path: '/clients/{clientId}/sync', summary: 'Sync client to AML HQ' },
  ]),
  integrationModule('Integrations — Outlook', '/outlook', 'Legacy Outlook integration health and mailbox read.', [
    { method: 'get', path: '/health', summary: 'Outlook integration health', secured: false },
    { method: 'get', path: '/emails', summary: 'List mailbox emails' },
    { method: 'post', path: '/webhooks/graph', summary: 'Microsoft Graph webhook', secured: false },
  ]),
  integrationModule('Integrations — Xero', '/xero', 'Accounting invoices (stub).', [
    { method: 'get', path: '/invoices', summary: 'List invoices (stub)' },
  ]),
  integrationModule('Integrations — CRO', '/cro', 'Companies Registration Office lookup (stub).', [
    { method: 'post', path: '/company/search', summary: 'Search company (stub)' },
  ]),
  integrationModule('Integrations — DocuSign', '/docusign', 'E-sign envelopes (stub).', [
    { method: 'post', path: '/envelopes', summary: 'Create envelope (stub)' },
    { method: 'post', path: '/webhook', summary: 'DocuSign webhook', secured: false },
  ]),
  integrationModule('Integrations — Diligent', '/diligent', 'Diligent entity sync (stub).', [
    { method: 'get', path: '/', summary: 'Diligent root (stub)' },
  ]),
  integrationModule('Integrations — Search4Less', '/search4less', 'Director/company search (stub).', [
    { method: 'get', path: '/', summary: 'Search4Less root (stub)' },
  ]),
  integrationModule('Integrations — Telephony', '/telephony', 'Click-to-call (stub).', [
    { method: 'get', path: '/calls', summary: 'List calls (stub)' },
  ]),
];
