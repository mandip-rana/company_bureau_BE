const { defineModule } = require('../helpers');

module.exports = defineModule({
  tag: 'System',
  description: 'Health checks and operational endpoints (no auth).',
  basePath: '',
  endpoints: [
    {
      method: 'get',
      path: '/health',
      summary: 'API health check',
      description: 'Returns service status and timestamp. Use to verify the API is reachable.',
      secured: false,
      responses: {
        200: {
          description: 'Service is up',
          content: {
            'application/json': {
              example: {
                status: 'ok',
                service: 'company-bureau',
                timestamp: '2026-05-19T12:00:00.000Z',
              },
            },
          },
        },
      },
    },
  ],
});
