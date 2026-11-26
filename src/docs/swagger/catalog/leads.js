const { defineModule, listEp, queryParams } = require('../helpers');

module.exports = defineModule({
  tag: 'Leads',
  description:
    'Lead/enquiry lifecycle: list, KPIs, status changes, brochures, order forms, conversion to orders. Requires LEADS RBAC.',
  basePath: '/leads',
  endpoints: [
    listEp('/list', 'List leads', {
      description: 'Paginated lead list with filters (status, assignee, department, etc.).',
    }),
    listEp('/search', 'Search leads', { description: 'Full-text / field search across leads.' }),
    {
      method: 'get',
      path: '/kpi',
      summary: 'Lead KPIs',
      description:
        'Dashboard metrics. Query: `period=this_month`, `this_year`, or `custom_date&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`.',
      parameters: queryParams(
        { name: 'period', in: 'query', schema: { type: 'string', enum: ['this_month', 'this_year', 'custom_date'] } },
        { name: 'start_date', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'end_date', in: 'query', schema: { type: 'string', format: 'date' } }
      ),
    },
    {
      method: 'post',
      path: '/create',
      summary: 'Create lead',
      description: 'Create a new lead/enquiry. Omit `assigned_to_user_id` for unassigned.',
      requestExample: {
        first_name: 'Jack',
        last_name: 'Anderson',
        email: 'client@example.com',
        phone: '8687688768',
        sub_service_ids: [107],
        assigned_to_user_id: 81,
      },
    },
    { method: 'get', path: '/brochure-files', summary: 'List brochure file options' },
    { method: 'get', path: '/onboarding-files', summary: 'List onboarding file options' },
    {
      method: 'get',
      path: '/{lead_id}',
      summary: 'Get lead by ID',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'get',
      path: '/{lead_id}/assignee',
      summary: 'Get lead assignee',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'put',
      path: '/{lead_id}',
      summary: 'Update lead',
      parameters: queryParams('#/components/parameters/LeadId'),
      requestExample: { first_name: 'Jack', email: 'updated@example.com' },
    },
    {
      method: 'put',
      path: '/{lead_id}/status',
      summary: 'Update lead status',
      parameters: queryParams('#/components/parameters/LeadId'),
      requestExample: { status: 'qualified' },
    },
    { method: 'put', path: '/{lead_id}/rate', summary: 'Rate lead', parameters: queryParams('#/components/parameters/LeadId') },
    {
      method: 'put',
      path: '/{lead_id}/reassign',
      summary: 'Reassign lead',
      parameters: queryParams('#/components/parameters/LeadId'),
      requestExample: { assigned_to_user_id: 81 },
    },
    { method: 'put', path: '/{lead_id}/do-not-contact', summary: 'Mark do not contact', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/close', summary: 'Close lead', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/lead-lost', summary: 'Mark lead lost', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/revert-do-not-contact', summary: 'Revert do not contact', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/revert-close', summary: 'Revert close', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/revert-lead-lost', summary: 'Revert lead lost', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'put', path: '/{lead_id}/mark-standard-client', summary: 'Mark standard client', parameters: queryParams('#/components/parameters/LeadId') },
    { method: 'get', path: '/{lead_id}/status-flags', summary: 'Get status flags', parameters: queryParams('#/components/parameters/LeadId') },
    {
      method: 'post',
      path: '/{lead_id}/send-brochure',
      summary: 'Send brochure email',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'post',
      path: '/{lead_id}/send-order-form',
      summary: 'Send order form link',
      description: 'Emails portal order form URL with token. Supports formation types and Gravity form IDs.',
      parameters: queryParams('#/components/parameters/LeadId'),
      requestExample: { formation_type: 'company', form_ids: [1] },
    },
    {
      method: 'get',
      path: '/{lead_id}/order-form-summary',
      summary: 'Order form summary',
      description:
        'Latest submitted meta_json and revision flags. For standalone ongoing: `?formation_type=company&service_type=uk_annual_cosec`.',
      parameters: queryParams(
        '#/components/parameters/LeadId',
        { name: 'formation_type', in: 'query', schema: { type: 'string', example: 'company' } },
        { name: 'service_type', in: 'query', schema: { type: 'string', example: 'uk_annual_cosec' } }
      ),
    },
    {
      method: 'get',
      path: '/{lead_id}/brochure-email-preview',
      summary: 'Brochure email preview (HTML)',
      description:
        'Returns dynamic HTML email for the lead. Works with no query params (default template), or with `brochure_id` from GET /leads/brochure-files and/or optional `form_id` from GET /order-forms/list.',
      parameters: queryParams(
        '#/components/parameters/LeadId',
        {
          name: 'brochure_id',
          in: 'query',
          required: false,
          schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
          description: 'Optional brochure_files.id values',
        },
        {
          name: 'form_id',
          in: 'query',
          required: false,
          schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
          description: 'Optional order_form.id values',
        }
      ),
    },
    {
      method: 'get',
      path: '/{lead_id}/order-form-email-preview',
      summary: 'Order form email preview (HTML)',
      description:
        'Returns dynamic HTML email body for the lead with selected order form names as hyperlinks. `form_id` from GET /order-forms/list (repeat or comma-separated).',
      parameters: queryParams(
        '#/components/parameters/LeadId',
        {
          name: 'form_id',
          in: 'query',
          required: true,
          schema: { type: 'array', items: { type: 'string', format: 'uuid' } },
          description: 'One or more order_form.id values',
        }
      ),
    },
    {
      method: 'post',
      path: '/{lead_id}/order-form-revision',
      summary: 'Submit order form revision',
      description: 'CRM edit of submitted order form; creates revision history and may trigger first-revision AML.',
      parameters: queryParams(
        '#/components/parameters/LeadId',
        { name: 'formation_type', in: 'query', schema: { type: 'string' } },
        { name: 'service_type', in: 'query', schema: { type: 'string' } }
      ),
      requestExample: { company_name: 'Example Ltd', email: 'client@example.com' },
    },
    {
      method: 'get',
      path: '/{lead_id}/order-form-revision-history',
      summary: 'Order form revision history',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'post',
      path: '/{lead_id}/convert-to-order',
      summary: 'Convert lead to order',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'post',
      path: '/{lead_id}/send-reliance-letter',
      summary: 'Send reliance letter',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
    {
      method: 'get',
      path: '/{lead_id}/activities',
      summary: 'Lead activity timeline',
      parameters: queryParams('#/components/parameters/LeadId'),
    },
  ],
});
