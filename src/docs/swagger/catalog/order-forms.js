const { defineModule } = require('../helpers');

module.exports = [
  defineModule({
    tag: 'Order Forms',
    description: 'Public/token order form catalogue (Gravity forms metadata).',
    basePath: '/order-forms',
    endpoints: [
      { method: 'get', path: '/', summary: 'List order forms' },
      { method: 'get', path: '/{id}', summary: 'Get order form by ID' },
    ],
  }),
  defineModule({
    tag: 'Order Form Requests',
    description: 'Portal submission webhook: unlinked + linked order form processing.',
    basePath: '/order-form-requests',
    endpoints: [
      {
        method: 'post',
        path: '/submit',
        summary: 'Submit order form (portal)',
        description:
          'Gravity/portal payload. Creates lead/client/order depending on token. Typically called from public form, not CRM UI.',
        secured: false,
        requestExample: {
          token: '<order-form-token>',
          meta_json: { email: 'client@example.com', service_type: 'uk_annual_cosec' },
        },
      },
    ],
  }),
];
