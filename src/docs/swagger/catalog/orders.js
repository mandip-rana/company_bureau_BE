const { defineModule, listEp, queryParams } = require('../helpers');

const orderId = '#/components/parameters/OrderId';

module.exports = defineModule({
  tag: 'Orders',
  description:
    'Orders, order services, workflow stages, documents, and stage emails. Core fulfilment module.',
  basePath: '/orders',
  endpoints: [
    listEp('/list', 'List orders'),
    { method: 'get', path: '/kpi', summary: 'Order KPIs' },
    listEp('/search', 'Search orders'),
    {
      method: 'get',
      path: '/client/{client_id}',
      summary: 'Orders by client',
      parameters: queryParams('#/components/parameters/ClientId'),
    },
    {
      method: 'get',
      path: '/{order_id}',
      summary: 'Get order by ID',
      description: 'Full order header, services, revision info, and formation snapshot.',
      parameters: queryParams(orderId),
    },
    {
      method: 'get',
      path: '/{order_id}/services',
      summary: 'List order services',
      parameters: queryParams(orderId),
    },
    {
      method: 'get',
      path: '/{order_id}/documents',
      summary: 'List order documents',
      parameters: queryParams(orderId),
    },
    {
      method: 'get',
      path: '/{order_id}/activities',
      summary: 'Order activities',
      parameters: queryParams(orderId),
    },
    {
      method: 'get',
      path: '/services/{service_id}/stages-menus',
      summary: 'Service stage menu',
      description: 'Workflow stages and actions for an order service line.',
      parameters: queryParams({
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'integer' },
      }),
    },
    {
      method: 'patch',
      path: '/services/{service_id}/stages/{stage_id}',
      summary: 'Update stage status',
      description: 'Move order service through workflow (triggers task automation on stage_change).',
      parameters: queryParams(
        { name: 'service_id', in: 'path', required: true, schema: { type: 'integer' } },
        { name: 'stage_id', in: 'path', required: true, schema: { type: 'integer' } }
      ),
      requestExample: { status: 'completed', note: 'Lodged with CRO' },
    },
    {
      method: 'post',
      path: '/services/{service_id}/stages/{stage_id}/action',
      summary: 'Apply stage action',
      parameters: queryParams(
        { name: 'service_id', in: 'path', required: true, schema: { type: 'integer' } },
        { name: 'stage_id', in: 'path', required: true, schema: { type: 'integer' } }
      ),
    },
    {
      method: 'post',
      path: '/{order_id}/services/{service_id}/stages/{stage_id}/email-send',
      summary: 'Send stage email',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'integer' },
      }),
    },
    {
      method: 'patch',
      path: '/{order_id}/services/{service_id}/company-incorporation',
      summary: 'Patch company incorporation fields',
      parameters: queryParams(orderId),
    },
    {
      method: 'get',
      path: '/{order_id}/services/{service_id}/recurring-service',
      summary: 'Get recurring service by order service id (edit modal)',
      description:
        'Same payload as GET /recurring-services/{id}, resolved via order_services.id for order-section service rows.',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'patch',
      path: '/{order_id}/services/{service_id}/recurring-service',
      summary: 'Update recurring service by order service id (edit modal)',
      description:
        'Same body and behaviour as PATCH /recurring-services/{id}, scoped to the order service on this order.',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'post',
      path: '/{order_id}/services/{service_id}/section-137-bond/bond-dates',
      summary: 'Save Section 137 Bond start and expiry dates',
      description:
        'Section 137 Bond (`section_137_bond_aos`) only. Sets `bond_start_date` on the service portfolio; `bond_expiry_date` is computed as start + 90 days. Requires an existing portfolio row (created when Job Completed is reached, or on incorporation for formation-bundled orders). Body: `{ "bond_start_date": "YYYY-MM-DD" }`.',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'get',
      path: '/{order_id}/services/{service_id}/section-137-bond/application-lodged-with-aviva-email',
      summary: 'Section 137 Bond Application Lodged with Aviva email preview',
      description:
        'Section 137 Bond (`section_137_bond_aos`) — Stage E Application Lodged with Aviva. Returns subject, HTML/text body, client `to`, and `sent_to` from env (`SECTION_137_BOND_AVIVA_SENT_TO_NAME`, `SECTION_137_BOND_AVIVA_SENT_TO_EMAIL`). Optional `client_name` override.',
      parameters: queryParams(
        orderId,
        {
          name: 'service_id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        { name: 'client_name', in: 'query', schema: { type: 'string' } }
      ),
    },
    {
      method: 'get',
      path: '/{order_id}/services/{service_id}/section-137-bond/application-form-sent-email',
      summary: 'Section 137 Bond Application Form Sent email preview',
      description:
        'Section 137 Bond (`section_137_bond_aos`) — Stage C Application Form Sent. Returns subject, HTML/text body with document links from `brochure_files` (`aos-documents`), default checklist by bundled vs standalone order context, and `stage_key` `application_form_sent_section_137_bond_aos`. Toggle attachments via query: `reg_form`, `non_reg_form`, `cover_letter`, `dir_letter`, `renew_dir_letter` (true/false), or `doc_ids` (comma-separated brochure UUIDs). Optional `client_name` override.',
      parameters: queryParams(
        orderId,
        {
          name: 'service_id',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
        },
        { name: 'client_name', in: 'query', schema: { type: 'string' } },
        { name: 'reg_form', in: 'query', schema: { type: 'boolean' } },
        { name: 'non_reg_form', in: 'query', schema: { type: 'boolean' } },
        { name: 'cover_letter', in: 'query', schema: { type: 'boolean' } },
        { name: 'dir_letter', in: 'query', schema: { type: 'boolean' } },
        { name: 'renew_dir_letter', in: 'query', schema: { type: 'boolean' } },
        { name: 'doc_ids', in: 'query', schema: { type: 'string' } }
      ),
    },
    {
      method: 'patch',
      path: '/{order_id}/services/{service_id}/voluntary-strike-off/invoice-status-review',
      summary: 'VSO — confirm invoice status review (show/hide Renewal Invoice stage)',
      description:
        'Voluntary Strike Off (`voluntary_strike_off_aos`) only. After the user confirms **Invoice Status Reviewed**, pass `show_renewal_invoice_stage: true` to reveal `renewal_invoice_pending_voluntary_strike_off_aos`, or `false` to hide it. Aliases: `showRenewalInvoiceStage`, `invoice_status_reviewed`, `renewal_invoice_pending`.',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'patch',
      path: '/{order_id}/services/{service_id}/is-paid',
      summary: 'Update additional one-off portfolio payment status',
      description:
        'Sets `service_portfolios.is_paid` for portfolio-eligible `*_aos` order lines (scoped by order_id + service_id). Body: `{ "is_paid": true|false }`.',
      parameters: queryParams(orderId, {
        name: 'service_id',
        in: 'path',
        required: true,
        schema: { type: 'string', format: 'uuid' },
      }),
    },
    {
      method: 'post',
      path: '/{order_id}/transfer-client',
      summary: 'Transfer order to another client',
      parameters: queryParams(orderId),
    },
  ],
});
