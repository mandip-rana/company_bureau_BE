const { defineModule, listEp, queryParams } = require('../helpers');

module.exports = defineModule({
  tag: 'Tasks',
  description: 'CRM tasks, comments, KPIs, and configurable task automation rules.',
  basePath: '/tasks',
  endpoints: [
    {
      method: 'post',
      path: '/create',
      summary: 'Create task (entity-linked)',
      requestExample: {
        title: 'Follow up with client',
        due_date: '2026-05-25',
        lead_id: 498,
        task_type_label: 'Follow-up',
        checklist_items: ['Collect signed documents', 'Confirm payment'],
      },
    },
    {
      method: 'post',
      path: '/create-global',
      summary: 'Create global task',
      description:
        'Optional multipart attachments. `description` and `note` are interchangeable. Optional `checklist_items` array is supported at create time.',
    },
    listEp('/list', 'List tasks'),
    listEp('/search', 'Search tasks'),
    { method: 'get', path: '/kpi', summary: 'Task KPIs' },
    listEp('/automation/rules', 'List automation rules', {
      description: 'DB-driven rules that create tasks on stage_change, order_submit, etc.',
    }),
    {
      method: 'get',
      path: '/automation/rules/{id}',
      summary: 'Get automation rule',
      parameters: queryParams({ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }),
    },
    {
      method: 'post',
      path: '/automation/rules',
      summary: 'Create automation rule',
      requestExample: {
        name: 'Annual Registered Office with Named Secretary',
        trigger_type: 'stage_change',
        trigger_reference: {
          serviceKey: 'ro_with_named_secretary',
          stageKey: 'service_lodge_ro_ns',
        },
        task_template: {
          title: '{{service_name}} - {{work_stage_name}} - {{order_code}}',
          description: 'Annual Registered Office with Named Secretary',
          checklist: ['Upload signed B10 to CRO', 'Upload signed B2 to CRO'],
        },
        assign_to_logic: { type: 'direct_user', assign_user_id: 'uuid-of-selected-user' },
        priority: 'High',
        due_in_days: 2,
        task_type_label: 'Follow-up',
        activity_type_label: 'To-Do',
        task_create_strategy: 'immediate',
        dedupe_scope: 'once_per_order_service',
        auto_close_on_stage_change: true,
        is_active: true,
      },
    },
    {
      method: 'patch',
      path: '/automation/rules/{id}',
      summary: 'Update automation rule',
      parameters: queryParams({ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }),
    },
    {
      method: 'get',
      path: '/automation/template-suggestion',
      summary: 'Suggested task template copy',
      description:
        'Returns the same `task_template` shape as automation rules (`title`, `description`, `note`, `checklist`). `title` is a human-readable preview (e.g. `Voluntary Strike Off - Service Ordered - {{order_code}}`); `titleTemplate` keeps placeholders for save/runtime. Bullet lines in built-in copy are split into `checklist` automatically.',
      parameters: queryParams(
        { name: 'service_key', in: 'query', schema: { type: 'string' } },
        { name: 'stage_key', in: 'query', schema: { type: 'string' } }
      ),
      responseExample: {
        serviceKey: 'annual_branch_compliance_ra',
        stageKey: 'service_lodge_branch_compliance_ra',
        suggestion: {
          title: 'Branch Compliance (Registered Agent) - Application Lodge - {{order_code}}',
          titleTemplate: '{{service_name}} - {{work_stage_name}} - {{order_code}}',
          description: 'Annual Branch Compliance Service & Registered Agent',
          note: 'Annual Branch Compliance Service & Registered Agent',
          checklist: [
            'Upload signed F3',
            'Add branch to Branch Compliance portfolio',
            "Add branch to Andrew's Watchlist",
          ],
        },
      },
    },
    {
      method: 'get',
      path: '/{id}',
      summary: 'Get task by ID',
      parameters: queryParams({ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }),
    },
    {
      method: 'post',
      path: '/{id}/checklist',
      summary: 'Add checklist item to task',
      requestExample: { title: 'Collect signed documents' },
    },
    {
      method: 'patch',
      path: '/{id}/checklist/{itemId}',
      summary: 'Update checklist item',
      requestExample: { is_completed: true },
    },
    {
      method: 'delete',
      path: '/{id}/checklist/{itemId}',
      summary: 'Delete checklist item',
    },
    {
      method: 'delete',
      path: '/{id}/attachments/{attachmentId}',
      summary: 'Soft-delete task attachment',
      description:
        'Marks the attachment deleted in CRM (hidden from GET/list). The file stays in object storage until the shared document retention cron purges it (default 30 days, same as order service documents). Match by attachment `id` (preferred), `key`, or `url`.',
      parameters: queryParams(
        { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        { name: 'attachmentId', in: 'path', required: true, schema: { type: 'string' } }
      ),
    },
    {
      method: 'patch',
      path: '/{id}/status',
      summary: 'Update task status',
      requestExample: { status: 'COMPLETED' },
    },
    {
      method: 'get',
      path: '/{taskId}/comments',
      summary: 'List task comments',
      parameters: queryParams({ name: 'taskId', in: 'path', required: true, schema: { type: 'integer' } }),
    },
    {
      method: 'post',
      path: '/{taskId}/comments',
      summary: 'Add task comment',
      requestExample: { body: 'Please review AML docs @user' },
    },
  ],
});
