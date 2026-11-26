const { defineModule, listEp, queryParams } = require('../helpers');

module.exports = defineModule({
  tag: 'Service portfolios',
  description:
    'Additional one-off service (`*_aos`) portfolios — worklists, ARD/deadline tracking, and KPI summary.',
  basePath: '/service-portfolios',
  endpoints: [
    listEp('/list', 'List service portfolios'),
    {
      method: 'get',
      path: '/additional-one-off-services',
      summary: 'Additional one-off portfolio service catalog',
      description:
        'Active `*_aos` services that create service portfolios (excludes snapshot-only lines such as RBO), each with workflow stage keys and names.',
    },
    {
      method: 'get',
      path: '/kpi',
      summary: 'Service portfolio KPIs (AOS)',
      description:
        'Counts for additional one-off portfolios: total, active, paid, late. Filtered by `created_at` in the period window.',
      parameters: queryParams(
        {
          name: 'period',
          in: 'query',
          required: true,
          schema: {
            type: 'string',
            enum: ['this_month', 'this_year', 'custom', 'custom_date'],
          },
        },
        { name: 'start_date', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'end_date', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'portfolio_type', in: 'query', schema: { type: 'string' } },
        { name: 'service_key', in: 'query', schema: { type: 'string' } },
        { name: 'client_id', in: 'query', schema: { type: 'string', format: 'uuid' } },
        { name: 'assigned_owner_user_id', in: 'query', schema: { type: 'string', format: 'uuid' } }
      ),
    },
    {
      method: 'get',
      path: '/{portfolio_id}',
      summary: 'Get portfolio by ID',
      parameters: queryParams({
        name: 'portfolio_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'get',
      path: '/{portfolio_id}/activities',
      summary: 'Portfolio activity timeline',
      parameters: queryParams({
        name: 'portfolio_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
  ],
});
