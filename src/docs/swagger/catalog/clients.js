const { defineModule, listEp, queryParams } = require('../helpers');

module.exports = defineModule({
  tag: 'Clients',
  description: 'Client records, AML sync, documents, and associated leads/orders.',
  basePath: '/clients',
  endpoints: [
    {
      method: 'post',
      path: '/create',
      summary: 'Create client manually',
      requestExample: {
        company_name: 'Vertex Private Limited',
        email: 'client@example.com',
        client_type: 'company',
      },
    },
    listEp('/list', 'List clients'),
    listEp('/search', 'Search clients'),
    { method: 'get', path: '/kpi', summary: 'Client KPIs' },
    {
      method: 'get',
      path: '/{client_id}',
      summary: 'Get client by ID',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'put',
      path: '/{client_id}',
      summary: 'Update client',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'post',
      path: '/{client_id}/aml/sync',
      summary: 'Sync client to AML HQ',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'get',
      path: '/{client_id}/activities',
      summary: 'Client activities',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'get',
      path: '/{client_id}/leads',
      summary: 'Associated leads',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'get',
      path: '/{client_id}/documents',
      summary: 'List client documents',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'post',
      path: '/{client_id}/documents',
      summary: 'Upload client document',
      description: 'Multipart: `file` field.',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
  ],
});
