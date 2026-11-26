const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
/**
 * Task automation engine: DB-driven rules create tasks (source=auto) on triggers such as stage_change.
 * Runs in its own transaction after the triggering workflow has committed.
 */

const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');
const taskRepo = require('../../database/repositories/task.repository');
const taskChecklistRepo = require('../../database/repositories/task-checklist.repository');
const taskAutomationRuleRepo = require('../../database/repositories/task-automation-rule.repository');
const taskAutomationLogRepo = require('../../database/repositories/task-automation-log.repository');
const { formatSnakeCaseLabel } = require('../../shared/utils/format-snake-case-label');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const orderServiceStageRepo = require('../../database/repositories/order-service-stage.repository');
const clientRepo = require('../../database/repositories/client.repository');
const clientActivityService = require('../clients/services/client-activity.service');
const notificationService = require('../notifications/notification.service');
const notificationSocket = require('../notifications/notification.socket');
const constants = require('../../shared/constants');
const { generateTaskCode } = require('./task-code.generator');
const { enqueueTaskAutomationCreate } = require('../../queues/task-automation.queue');
const serviceStageTemplateRepo = require('../../database/repositories/service-stage-template.repository');
const assignmentRuleRepo = require('../../database/repositories/assignment-rule.repository');

const TASK_STATUS_TODO = 'TODO';
/** Default priority for automation-created tasks (matches task list filter labels). */
const AUTOMATED_TASK_DEFAULT_PRIORITY = 'Medium';
const TASK_PRIORITY_LABELS = ['Low', 'Medium', 'High', 'Critical'];

const ASSIGN_TO_LOGIC_TYPES = {
  DIRECT_USER: 'direct_user',
  ORDER_ASSIGNEE: 'order_assignee',
  SERVICE_ASSIGNEE: 'service_assignee',
  SERVICE_OR_ORDER_ASSIGNEE: 'service_or_order_assignee',
  NONE: 'none',
};

/** DB / engine values (also accepts API display labels on write). */
function normalizeAssignToType(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE;
  const lower = s.toLowerCase();
  if (lower === 'direct_user' || lower === 'direct user') return ASSIGN_TO_LOGIC_TYPES.DIRECT_USER;
  if (lower === 'user') return ASSIGN_TO_LOGIC_TYPES.DIRECT_USER;
  const underscored = lower.replace(/\s+/g, '_').replace(/-/g, '_');
  const allowed = new Set(Object.values(ASSIGN_TO_LOGIC_TYPES));
  if (allowed.has(underscored)) return underscored;
  return ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE;
}

/** API display label for assign_to_logic.type */
function formatAssignToNameForApi(rawType) {
  const key = normalizeAssignToType(rawType);
  if (key === ASSIGN_TO_LOGIC_TYPES.DIRECT_USER) return 'Direct User';
  if (key === ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE) return 'Service Or Order Assignee';
  if (key === ASSIGN_TO_LOGIC_TYPES.SERVICE_ASSIGNEE) return 'Service Assignee';
  if (key === ASSIGN_TO_LOGIC_TYPES.ORDER_ASSIGNEE) return 'Order Assignee';
  if (key === ASSIGN_TO_LOGIC_TYPES.NONE) return 'None';
  return formatSnakeCaseLabel(key);
}

function normalizeRulePriority(raw) {
  if (raw == null || String(raw).trim() === '') return AUTOMATED_TASK_DEFAULT_PRIORITY;
  const s = String(raw).trim();
  const match = TASK_PRIORITY_LABELS.find((label) => label.toLowerCase() === s.toLowerCase());
  return match || AUTOMATED_TASK_DEFAULT_PRIORITY;
}

function normalizeChecklistItemsInput(input) {
  if (input == null) return [];
  const arr = Array.isArray(input) ? input : [input];
  const out = [];
  for (const raw of arr) {
    if (raw == null) continue;
    const title =
      typeof raw === 'string'
        ? raw.trim()
        : String(raw.title ?? raw.label ?? raw.text ?? '').trim();
    if (!title) continue;
    out.push(title);
  }
  return out;
}

/** Bullet lines in task_template.description become per-task checklist rows (heading line kept as note). */
function parseChecklistFromDescription(description) {
  if (!description || typeof description !== 'string') {
    return { noteText: null, checklistTitles: [] };
  }
  const lines = description.split(/\r?\n/);
  const checklistTitles = [];
  const noteLines = [];
  let firstContentLineSeen = false;
  const bulletTextRe = /^(?:[•\*\-]|[\u2013\u2014]|\d+[.)])\s+(.+)$/;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const bulletMatch = trimmed.match(bulletTextRe);
    if (bulletMatch) {
      checklistTitles.push(bulletMatch[1].trim());
      continue;
    }
    if (!firstContentLineSeen) {
      noteLines.push(trimmed);
      firstContentLineSeen = true;
    }
  }

  return {
    noteText: noteLines.length ? noteLines.join('\n\n') : null,
    checklistTitles,
  };
}

function normalizeTaskTemplateForStorage(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const title = String(raw.titleTemplate ?? raw.title_template ?? raw.title ?? '').trim();
  const descriptionRaw = raw.description ?? raw.note ?? raw.notes ?? null;
  let description = descriptionRaw != null ? String(descriptionRaw).trim() : '';

  const explicitChecklist =
    raw.checklist ?? raw.checklist_items ?? raw.checklistItems ?? null;
  let checklist = [];

  if (explicitChecklist != null) {
    checklist = normalizeChecklistItemsInput(explicitChecklist);
  } else if (description) {
    const parsed = parseChecklistFromDescription(description);
    if (parsed.checklistTitles.length) {
      checklist = parsed.checklistTitles;
      description = parsed.noteText ?? description;
    }
  }

  const out = {
    title,
    description: description || null,
  };
  if (checklist.length) out.checklist = checklist;
  return out;
}

function validateTaskTemplateInput(taskTemplate, { partial = false } = {}) {
  const normalized = normalizeTaskTemplateForStorage(taskTemplate);
  if (!partial && !normalized.title) {
    const err = new Error('task_template.title is required');
    err.statusCode = 400;
    throw err;
  }
  return normalized;
}

function resolveAutomatedTaskContent(tmpl, flatCtx) {
  const safeTmpl = normalizeTaskTemplateForStorage(tmpl);
  const workStageName = flatCtx.work_stage_name || flatCtx.stage_name || '';
  const renderCtx = { ...flatCtx, work_stage_name: workStageName };

  let titleTemplate = String(safeTmpl.title ?? '');
  if (
    workStageName &&
    !titleTemplate.includes('{{work_stage_name}}') &&
    !titleTemplate.includes(workStageName)
  ) {
    titleTemplate = titleTemplate.replace(/ - \{\{order_code\}\}$/i, ' - {{work_stage_name}} - {{order_code}}');
  }

  const title = renderTemplate(titleTemplate, renderCtx).trim() || 'Automated task';
  const description = renderTemplate(safeTmpl.description ?? '', renderCtx).trim() || null;
  const checklistTitles = (safeTmpl.checklist ?? [])
    .map((item) => renderTemplate(item, renderCtx).trim())
    .filter(Boolean);

  return { title, description, checklistTitles };
}

function enrichTaskTemplateForApi(taskTemplate) {
  const normalized = normalizeTaskTemplateForStorage(taskTemplate);
  const checklist = normalized.checklist ?? [];
  return {
    title: normalized.title ?? '',
    description: normalized.description ?? null,
    note: normalized.description ?? null,
    checklist,
  };
}

function taskTemplateTitleUsesDynamicPlaceholders(title) {
  const t = String(title ?? '');
  return t.includes('{{service_name}}') || t.includes('{{work_stage_name}}');
}

/** API read path: human-readable title for UI; keep `titleTemplate` with placeholders for save/runtime. */
async function enrichTaskTemplateForApiDisplay(
  client,
  taskTemplate,
  { serviceKey, triggerStageKey, triggerStageName, serviceName } = {}
) {
  const enriched = enrichTaskTemplateForApi(taskTemplate);
  const titleTemplate = enriched.title ?? '';
  if (!taskTemplateTitleUsesDynamicPlaceholders(titleTemplate)) {
    return enriched;
  }

  const workStageName = await resolveWorkStageNameFromDb(client, {
    serviceKey,
    triggerStageKey,
    triggerStageName,
  });

  return {
    ...enriched,
    titleTemplate,
    title: renderTemplate(titleTemplate, {
      service_name: serviceName ?? '',
      work_stage_name: workStageName ?? triggerStageName ?? '',
      order_code: '{{order_code}}',
    }).trim(),
  };
}

function normalizeAssignToLogic(raw) {
  const fallback = { type: ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE, assignUserId: null };
  if (!raw || typeof raw !== 'object') return fallback;
  const type = normalizeAssignToType(raw.type ?? ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE);
  const userRaw =
    raw.assignUserId ?? raw.assign_user_id ?? raw.userId ?? raw.user_id ?? null;
  const assignUserId =
    userRaw != null && String(userRaw).trim() !== '' ? normalizeId(userRaw) : null;
  return { type, assignUserId: isValidId(assignUserId) ? assignUserId : null };
}

function mergeAssignToLogicInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const base = b.assign_to_logic ?? b.assignToLogic ?? { type: ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE };
  const logic = base && typeof base === 'object' ? { ...base } : {};
  const topUser = b.assign_user_id ?? b.assignUserId ?? null;
  if (topUser != null && String(topUser).trim() !== '') {
    logic.assignUserId = topUser;
    logic.assign_user_id = topUser;
  }
  return logic;
}

async function enrichAssignToLogicForApi(client, assignToLogic) {
  const normalized = normalizeAssignToLogic(assignToLogic);
  const out = {
    type: normalized.type,
    assignToName: formatAssignToNameForApi(normalized.type),
    assignUserId: normalized.assignUserId,
    assignUserName: null,
  };
  if (normalized.type === ASSIGN_TO_LOGIC_TYPES.DIRECT_USER && normalized.assignUserId) {
    const uRes = await client.query(
      `SELECT id, first_name, last_name, email
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [normalized.assignUserId]
    );
    const u = uRes.rows[0];
    if (u) {
      const name = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
      out.assignUserName = name || u.email || null;
    }
  }
  return out;
}

async function validateAssignToLogic(client, logic) {
  const normalized = normalizeAssignToLogic(logic);
  if (normalized.type === ASSIGN_TO_LOGIC_TYPES.DIRECT_USER) {
    if (!normalized.assignUserId || !isValidId(normalized.assignUserId)) {
      const err = new Error('assign_user_id is required when assign_to_logic.type is direct_user');
      err.statusCode = 400;
      throw err;
    }
    const row = await assignmentRuleRepo.findDirectUserById(client, normalized.assignUserId);
    if (!row) {
      const err = new Error(`assign_user_id ${normalized.assignUserId} not found or inactive`);
      err.statusCode = 400;
      throw err;
    }
  }
  return normalized;
}

/** Session advisory lock keys: one concurrent stage_change run per order service + stage row. */
function stageAutomationAdvisoryKeys(orderServiceId, orderServiceStageId) {
  return {
    k1: `stage_auto:os:${normalizeId(orderServiceId) || ''}`,
    k2: `stage_auto:st:${normalizeId(orderServiceStageId) || ''}`,
  };
}

async function tryAcquireStageAutomationLock(client, orderServiceId, orderServiceStageId) {
  const { k1, k2 } = stageAutomationAdvisoryKeys(orderServiceId, orderServiceStageId);
  const res = await client.query(
    `SELECT pg_try_advisory_lock(
       (hashtext($1::text) & 2147483647)::integer,
       (hashtext($2::text) & 2147483647)::integer
     ) AS acquired`,
    [k1, k2]
  );
  return res.rows[0]?.acquired === true;
}

async function releaseStageAutomationLock(client, orderServiceId, orderServiceStageId) {
  const { k1, k2 } = stageAutomationAdvisoryKeys(orderServiceId, orderServiceStageId);
  await client.query(
    `SELECT pg_advisory_unlock(
       (hashtext($1::text) & 2147483647)::integer,
       (hashtext($2::text) & 2147483647)::integer
     )`,
    [k1, k2]
  );
}

const TRIGGER_TYPES = {
  STAGE_CHANGE: 'stage_change',
  ORDER_SUBMIT: 'order_submit',
  SERVICE_CREATED: 'service_created',
  DOCUMENT_SUBMITTED: 'document_submitted',
  TASK_COMPLETED: 'task_completed',
  ORDER_STATUS_CHANGED: 'order_status_changed',
  EMAIL_NOT_OPENED: 'email_not_opened',
  PAYMENT_PENDING: 'payment_pending',
};

/** @see task_automation_rules.stage_completion_policy */
const STAGE_COMPLETION_POLICY = {
  NONE: 'none',
  ADVANCE_STAGE_WHEN_GROUP_TASKS_DONE: 'advance_stage_when_group_tasks_done',
  ACTIVATE_TARGET_STAGE_WHEN_GROUP_TASKS_DONE: 'activate_target_stage_when_group_tasks_done',
};

/** @see task_automation_rules.group_completion_mode */
const GROUP_COMPLETION_MODE = {
  ALL_COMPLETED: 'all_completed',
  ALL_CLOSED: 'all_closed',
  ANY_COMPLETED: 'any_completed',
  MANUAL_REVIEW: 'manual_review',
};

function normalizeStageCompletionPolicy(raw) {
  const s = String(raw ?? 'none')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (s === STAGE_COMPLETION_POLICY.ADVANCE_STAGE_WHEN_GROUP_TASKS_DONE) {
    return STAGE_COMPLETION_POLICY.ADVANCE_STAGE_WHEN_GROUP_TASKS_DONE;
  }
  if (s === STAGE_COMPLETION_POLICY.ACTIVATE_TARGET_STAGE_WHEN_GROUP_TASKS_DONE) {
    return STAGE_COMPLETION_POLICY.ACTIVATE_TARGET_STAGE_WHEN_GROUP_TASKS_DONE;
  }
  return STAGE_COMPLETION_POLICY.NONE;
}

function normalizeGroupCompletionMode(raw) {
  const s = String(raw ?? GROUP_COMPLETION_MODE.ALL_COMPLETED)
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  if (s === GROUP_COMPLETION_MODE.ALL_CLOSED) return GROUP_COMPLETION_MODE.ALL_CLOSED;
  if (s === GROUP_COMPLETION_MODE.ANY_COMPLETED) return GROUP_COMPLETION_MODE.ANY_COMPLETED;
  if (s === GROUP_COMPLETION_MODE.MANUAL_REVIEW) return GROUP_COMPLETION_MODE.MANUAL_REVIEW;
  return GROUP_COMPLETION_MODE.ALL_COMPLETED;
}

/**
 * Suggested `task_template` copy keyed by `service_key` + trigger `stage_key`.
 * Titles use `DEFAULT_AUTOMATION_TITLE`; `service_name` and `work_stage_name` are resolved from
 * `service_stage_templates` / `order_service_stages` at runtime (see `resolveWorkStageNameFromDb`).
 *
 * Ongoing/recurring workflow: aml_sent → … → service_lodge → service_activated.
 * Shared copy for early/optional/terminal stages lives in `DEFAULT_ONGOING_WORKFLOW_STAGE_HINTS`.
 * Service-specific internal-admin checklists (Stage 6) target **service_lodge** only below.
 */
function stage6Checklist(heading, lines) {
  const body = lines.map((line) => (/^\s{2,}/.test(line) ? line : `• ${line}`)).join('\n');
  return `${heading}\n\n${body}`;
}

/** Built-in rule titles resolve `service_name` + `work_stage_name` from DB at task creation time. */
const DEFAULT_AUTOMATION_TITLE = '{{service_name}} - {{work_stage_name}} - {{order_code}}';

const DEFAULT_AUTOMATION_TEMPLATES = {
  company_formation: {
    vif_required: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Review VIF docs for {{client_name}}.',
    },
    returned_cro_company: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Resolve returned CRO points for {{client_name}}.',
    },
  },
  named_secretary_only: {
    service_lodge_ns: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Named Secretary Only', [
        'Upload signed B10 to CRO',
        'Confirm RBO filing ordered/completed',
        'Ensure company visible in Named Secretary recurring service entities',
      ]),
    },
  },
  annual_registered_office_only: {
    service_lodge_ro: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Registered Office Only', [
        'Upload signed B2 to CRO',
        'Prepare post labels',
        'Email post labels to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add company to POST portfolio',
        'Confirm RBO filing ordered/completed',
      ]),
    },
  },
  annual_company_secretarial: {
    service_lodge_cosec: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist(
        'Annual Company Secretarial Service – Filing Agent (CoSec Only)',
        [
          'Upload signed B77 to CRO',
          'Add to Annual Return Filing portfolio',
          'Add to Diligent:',
          '  – Record directors, secretary, share structure',
          '  – Add PPSN / IPN / RBO numbers',
          '  – Appoint Company Bureau as registered agent',
          '  – Untick compliance boxes',
          '  – Do internal register of RBO',
          'Add to Andrew’s Watchlist (Core)',
          'Notify Anca & Cleo of company details + AR date',
          'Review NARD – flag if overdue/imminent',
          'Apply €100 CoSec uplift to RS entity',
          'Confirm RBO filing ordered/completed',
        ]
      ),
    },
  },
  shares_in_trust: {
    service_lodge_st: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Shares in Trust', [
        'Confirm RBO filing ordered/completed (mandatory)',
        'Appoint CBF Trustees Limited as shareholder',
        'Prepare & store:',
        '  – Signed undated stock transfer form',
        '  – Signed deed of trust',
        'Send executed trust pack to beneficiary (email option)',
        'File CRBOT registration with Revenue',
        'Add trust to AML (PEP/STR/TRUST) Register',
        'Apply trust-specific AML risk notes',
      ]),
    },
  },
  ro_with_named_secretary: {
    service_lodge_ro_ns: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Registered Office with Named Secretary', [
        'Upload signed B10 to CRO',
        'Upload signed B2 to CRO',
        'Prepare post labels',
        'Email post labels to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add company to POST portfolio',
        'Confirm RBO filing ordered/completed',
      ]),
    },
  },
  cosec_with_named_secretary: {
    service_lodge_cosec_ns: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Company Secretarial with Named Secretary', [
        'Upload signed B10 to CRO',
        'Upload signed B77 to CRO',
        'Add company to Annual Return Filing portfolio',
        'Add company to Diligent (full setup)',
        'Add company to Andrew’s Watchlist (Core)',
        'Notify Anca & Cleo of company details + AR date',
        'Review NARD – flag if overdue or imminent',
        'Apply €100 CoSec uplift to RS entity',
        'Confirm RBO filing ordered/completed',
      ]),
    },
  },
  cosec_ro_service: {
    service_lodge_cosec_ro: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Company Secretarial & RO Service', [
        'Upload signed B2 to CRO',
        'Upload signed B77 to CRO',
        'Prepare post labels',
        'Email post labels to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add company to POST portfolio',
        'Add company to Annual Return Filing portfolio',
        'Add company to Diligent (full setup)',
        'Add company to Andrew’s Watchlist (Core)',
        'Notify Anca & Cleo of company details + AR date',
        'Review NARD – flag if overdue or imminent',
        'Apply €100 CoSec uplift to RS entity',
        'Confirm RBO filing ordered/completed',
      ]),
    },
  },
  cosec_ro_named_secretary: {
    service_lodge_cosec_ro_ns: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Company Secretarial, RO Service & Named Secretary', [
        'Upload signed B10 to CRO',
        'Upload signed B2 to CRO',
        'Upload signed B77 to CRO',
        'Prepare post labels',
        'Email post labels to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add company to POST portfolio',
        'Add company to Annual Return Filing portfolio',
        'Add company to Diligent (full setup)',
        'Add company to Andrew’s Watchlist (Core)',
        'Notify Anca & Cleo of company details & AR date',
        'Review NARD – flag if overdue or imminent',
        'Apply €100 CoSec uplift to RS entity',
        'Confirm RBO filing ordered/completed',
      ]),
    },
  },
  annual_branch_compliance_ro_ra: {
    service_lodge_branch_compliance_ro_ra: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Branch Compliance Service – RO & Registered Agent', [
        'Upload signed F3 & F4',
        'Add branch to Branch Compliance portfolio',
        'Add branch to Andrew’s Watchlist',
        'Prepare post labels → Email to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add to POST portfolio',
      ]),
    },
  },
  annual_branch_compliance_ra: {
    service_lodge_branch_compliance_ra: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Branch Compliance Service & Registered Agent', [
        'Upload signed F3',
        'Add branch to Branch Compliance portfolio',
        'Add branch to Andrew’s Watchlist',
      ]),
    },
  },
  annual_branch_compliance_ro: {
    service_lodge_branch_compliance_ro: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual Branch Compliance Service & Registered Office', [
        'Upload signed F4',
        'Prepare post labels → Email to post@companybureau.ie',
        'Notify Aerin: New registered office client',
        'Add to POST portfolio',
      ]),
    },
  },
  virtual_office: {
    service_lodge_virtual_office: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Virtual Office Service', [
        'Set up Irish phone number',
        'Configure call diversion / answering service',
        'Add to Virtual Office portfolio:',
        '  – Record package (Bronze / Silver / Gold)',
        '  – Contact email',
        '  – Diversion number (if Bronze)',
        'If Gold package: Auto-link Mail Scanning Service',
        'Confirm service commencement date',
        'Option to email client with phone number',
      ]),
    },
  },
  mail_scanning: {
    service_lodge_mail_scanning: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Mail Scanning Service', [
        'Add company to Mail Scanning list (Post portfolio)',
        'Confirm:',
        '  – Email address for scanned post',
        '  – Shredding vs posting hard copies',
        'If posting hard copies: Prepare & send labels to post@companybureau.ie',
        'Note: If linked to Virtual Office Gold → No separate RS entity / invoice',
      ]),
    },
  },
  compliance_fee: {
    service_lodge_compliance_fee: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Compliance Fee (Add-on)', [
        'Apply compliance fee to RS entity',
        'Flag client as High Risk in CRM & AML HQ',
        'Add compliance notes to internal record',
      ]),
    },
  },
  uk_annual_ro: {
    service_lodge_uk_annual_ro: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('UK Annual Registered Office Service', [
        'Upload AD01 where required',
        'Add to UK Registered Office portfolio',
        'Add to POST portfolio',
        'Notify Aerin: New UK registered office client',
      ]),
    },
  },
  uk_annual_cosec: {
    service_lodge_uk_annual_cosec: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('UK Annual Company Secretarial Services', [
        'Upload AD01 where required',
        'Add to UK Company Secretarial / Confirmation Statement portfolio',
      ]),
    },
  },
  uk_annual_ro_and_cosec: {
    service_lodge_uk_annual_ro_cosec: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist(
        'UK Annual Registered Office & Company Secretarial Services',
        [
        'Upload AD01 where required',
        'Add to UK Registered Office portfolio',
        'Add to POST portfolio',
        'Notify Aerin: New UK registered office client',
        'Upload AD01 where required',
        'Add to UK Company Secretarial / Confirmation Statement portfolio',
        ]
      ),
    },
  },
  // Keys = trigger stage (active when task is created) — one step before the work stage in the workflow.
  first_annual_return_filing_aos: {
    service_ordered_first_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Annual return details verification', [
        'Verify company details',
        'Retrieve and enter ARD into CRM',
        'Calculate filing deadline (ARD + 56 days)',
        'Verify director PPSN/IPN',
        'Review shareholding changes',
      ]),
    },
    sent_to_client_first_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Review signed filing documents', [
        'Review signed B1',
        'Verify signatures',
        'Verify document completeness',
        'Confirm filing ready for submission',
      ]),
    },
    received_from_client_first_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Monitor CRO penalty payment', [
        'Confirm CRO penalty payment link was sent to client',
        'Advise client filing cannot proceed until payment received',
        'Monitor payment confirmation',
        'Follow up if payment outstanding',
      ]),
    },
    service_lodge_first_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Review CRO rejection', [
        'Review CRO rejection reason',
        'Classify as Internal, PPSN/IPN, or Client issue',
        'Notify client if required',
        'Request missing information',
        'Prepare corrected filing',
      ]),
    },
  },
  full_annual_return_filing_aos: {
    service_ordered_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Verify annual return details', [
        'Verify company details',
        'Retrieve and enter ARD into CRM',
        'Calculate filing deadline (ARD + 56 days)',
        'Review accounts status selection from order form',
      ]),
    },
    ard_received_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Determine accounts pathway', [
        'Review audit exemption status',
        'Review Section 137 compliance',
        'Determine accounts pathway',
        'Request accounts from client, prepare dormant accounts, issue audited questionnaire, or issue accountant referral questionnaire as applicable',
      ]),
    },
    accounts_sent_for_approval_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Prepare annual return filing documents', [
        'Save final approved accounts',
        'Upload accounts to CRM',
        'Prepare annual return signature documents',
      ]),
    },
    sent_to_client_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Review signed filing documents', [
        'Review signed B1',
        'Verify signatures',
        'Verify accounts attached',
        'Confirm filing ready for submission',
      ]),
    },
    received_from_client_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Monitor CRO penalty payment', [
        'Confirm CRO penalty payment link was sent to client',
        'Advise client filing cannot proceed until payment received',
        'Monitor payment confirmation',
        'Follow up if payment outstanding',
      ]),
    },
    service_lodge_full_annual_return_filing_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: stage6Checklist('Review CRO rejection', [
        'Review CRO rejection reason',
        'Classify issue type (Internal, PPSN/IPN, or Client)',
        'Notify client if required',
        'Request additional information',
        'Prepare corrected filing',
      ]),
    },
  },
  // VSO: only doc-approved trigger stages (see VOLUNTARY STRIKE OFF PROCESS MAPPING).
  voluntary_strike_off_aos: {
    service_ordered_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Review company eligibility for voluntary strike off',
      checklist: [
        'Review company status and strike-off eligibility',
        'Verify if Annual Returns are outstanding',
        'Verify if Accounting Bureau tax filings are outstanding',
        'Verify if any Company Secretarial fees remain unpaid',
        'Confirm whether client is AB client or PA client',
        'Determine next workflow path based on review outcome',
      ],
    },
    received_from_client_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Submit application to Revenue',
      checklist: [
        'Review signed documentation',
        'Prepare Revenue submission package',
        'Verify supporting documentation',
        'Submit LONO application',
        'Record application date',
        'Update portfolio LONO status',
      ],
    },
    revenue_query_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Additional information requested by Revenue',
      checklist: [
        'Review Revenue query details',
        'Gather required information',
        'Prepare response package',
        'Submit response to Revenue',
        'Verify receipt by Revenue',
        'Monitor updated application status',
      ],
    },
    lono_received_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Arrange statutory newspaper advertisement',
      checklist: [
        'Verify Letter of No Objection received',
        'Prepare newspaper advertisement wording',
        'Confirm publication requirements',
        'Check Xero account balance is zero before publication',
        'Arrange newspaper publication booking',
        'Record LONO receipt date',
        'Update portfolio',
      ],
    },
    ready_for_newspaper_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Complete newspaper publication requirement',
      checklist: [
        'Confirm advertisement booking',
        'Verify publication date',
        'Obtain proof of publication',
        'Store publication evidence',
        'Record publication date',
        'Update portfolio',
      ],
    },
    newspaper_published_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Issue H15 documentation to client for execution',
      checklist: [
        'Prepare H15 form',
        'Verify client details',
        'Send H15 to client',
        'Provide signing instructions',
        'Record issue date',
        'Update portfolio',
      ],
    },
    h15_received_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Submit final application to CRO',
      checklist: [
        'Review complete application package',
        'Verify H15 execution',
        'Verify supporting documentation',
        'Submit strike off application to CRO',
        'Record lodgement date',
        'Add company to S4L watchlist',
        'Update portfolio',
      ],
    },
    returned_cro_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Correct issues identified by CRO',
      checklist: [
        'Review CRO return reason',
        'Identify corrective actions',
        'Prepare revised application',
        'Validate all corrections',
        'Approve application for relodgement',
      ],
    },
    registered_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Finalize strike off administration',
      checklist: [
        'Verify CRO registration completed',
        'Send client special resolution (template)',
        'Send client meeting minutes (template)',
        'Send client confirmation of filing',
        'If annual ongoing or AB client: inform internal teams for BUFF filing',
        'Update client records',
        'Store registration evidence',
        'Record registration date',
        'Update portfolio',
      ],
    },
    post_registration_voluntary_strike_off_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Finalize and close voluntary strike off service',
      checklist: [
        'Verify all VSO portfolio dates are populated (LONO, newspaper, H15, lodgement, registration)',
        'Confirm all documents stored in CRM',
        'Notify client of voluntary strike off completion',
        'Close voluntary strike off service',
        'Mark order service as completed',
      ],
    },
  },
  ipn_application_aos: {
    vif_form_sent_ipn_application_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Review submitted VIF form',
      checklist: [
        'Verify VIF form is complete',
        'Verify certification requirements are met',
        'Check for existing IPN in CRM',
      ],
    },
  },
  section_137_bond_aos: {
    payment_received_section_137_bond_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Prepare the bond application form',
      checklist: ['Prepare bond application form', 'Send application form to client'],
    },
    application_lodge_with_aviva_section_137_bond_aos: {
      title: DEFAULT_AUTOMATION_TITLE,
      description: 'Pay Aviva for Bond for {{company_name}}',
      checklist: ['Pay Aviva for the Section 137 bond', 'Record Aviva payment reference'],
    },
  },
};

/** FE hints for recurring workflow stages (same text for all `service_key`s that have ongoing templates above, except `company_formation`). */
const DEFAULT_ONGOING_WORKFLOW_STAGE_HINTS = {
  aml_sent: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'AML request issued to the client; track sent date and reminder schedule until AML is returned.',
  },
  aml_received: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'AML returned from client; proceed per template rules (e.g. lock next stage until reviewed).',
  },
  request_missing_info: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Capture missing client or internal information; notes and attachments; reminders until resolved.',
  },
  docs_sent_to_client: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Engagement letter and signature pack sent. Email content may include a dynamic document list plus optional talking points (e.g. RBO, annual return, s.137 bond, PPSN/RBO/IPN, forwarding address). Follow reminder policy.',
  },
  docs_received_from_client: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Validate client submissions against the checklist before lodging; optional missing-info loop before sign-off.',
  },
  returned: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Optional stage when the application is returned or further information is required; document reasons and next actions.',
  },
  application_relodged: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Optional stage after a return: corrected filing lodged again; track new references and any follow-up tasks.',
  },
  service_activated: {
    title: DEFAULT_AUTOMATION_TITLE,
    description:
      'Service live: recurring entity active, billing/review dates set, AML HQ complete, portfolio placement per service rules.',
  },
};

function normKey(v) {
  return v != null ? String(v).trim().toLowerCase() : '';
}

/**
 * AOS automations fire one step early — title uses the next workflow stage name from DB.
 * Other services use the trigger stage's own `stage_name`.
 */
function usesNextStageForWorkTitle(serviceKey) {
  return normKey(serviceKey).endsWith('_aos');
}

async function resolveStageNameFromTemplate(client, serviceKey, stageKey) {
  const sk = String(serviceKey || '').trim();
  const want = normKey(stageKey);
  if (!sk || !want) return null;
  const template = await serviceStageTemplateRepo.findActiveByServiceKey(client, sk);
  if (!template) return null;
  const steps = await serviceStageTemplateRepo.listSteps(client, template.id);
  const hit = steps.find((s) => normKey(s.stageKey) === want);
  return hit?.stageName ? String(hit.stageName).trim() : null;
}

async function resolveNextStageNameFromTemplate(client, serviceKey, triggerStageKey) {
  const sk = String(serviceKey || '').trim();
  const want = normKey(triggerStageKey);
  if (!sk || !want) return null;
  const template = await serviceStageTemplateRepo.findActiveByServiceKey(client, sk);
  if (!template) return null;
  const steps = await serviceStageTemplateRepo.listSteps(client, template.id);
  const idx = steps.findIndex((s) => normKey(s.stageKey) === want);
  if (idx < 0) return null;
  const next = steps[idx + 1];
  return next?.stageName ? String(next.stageName).trim() : null;
}

async function resolveWorkStageNameFromDb(
  client,
  { serviceKey, triggerStageKey, triggerStageName, orderServiceId, triggerSequenceNo }
) {
  const useNext = usesNextStageForWorkTitle(serviceKey);
  if (useNext) {
    if (orderServiceId != null && triggerSequenceNo != null) {
      const nextPending = await orderServiceStageRepo.findNextPendingByOrderServiceId(
        client,
        orderServiceId,
        triggerSequenceNo
      );
      if (nextPending?.stageName) return String(nextPending.stageName).trim();
    }
    const fromTemplate = await resolveNextStageNameFromTemplate(client, serviceKey, triggerStageKey);
    if (fromTemplate) return fromTemplate;
  }

  if (triggerStageName) return String(triggerStageName).trim();
  return resolveStageNameFromTemplate(client, serviceKey, triggerStageKey);
}

/** Display label or mixed input → canonical snake_case key. */
function labelToSnakeKey(v) {
  return String(v || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickTriggerRefField(ref, ...keys) {
  const r = ref && typeof ref === 'object' && !Array.isArray(ref) ? ref : {};
  for (const k of keys) {
    if (r[k] != null && String(r[k]).trim() !== '') return String(r[k]).trim();
  }
  return null;
}

/** Resolve keys + display names (write + read). Accepts key or name in any alias field. */
async function resolveTriggerReference(client, ref) {
  const r = ref && typeof ref === 'object' && !Array.isArray(ref) ? ref : {};
  const svcIn = pickTriggerRefField(r, 'serviceKey', 'service_key', 'serviceName', 'service_name');
  const stgIn = pickTriggerRefField(r, 'stageKey', 'stage_key', 'stageName', 'stage_name');

  let serviceKey = null;
  let serviceName = null;
  let stageKey = null;
  let stageName = null;

  if (svcIn) {
    const pairs = await serviceStageTemplateRepo.listActiveServiceKeyNamePairs(client);
    const snake = labelToSnakeKey(svcIn);
    const want = normKey(svcIn);
    const hit = pairs.find(
      (p) =>
        normKey(p.service_key) === want ||
        normKey(p.service_key) === snake ||
        normKey(p.service_name) === want
    );
    serviceKey = hit?.service_key ?? snake;
    serviceName = hit?.service_name ?? formatSnakeCaseLabel(serviceKey);
  }

  if (stgIn && serviceKey) {
    const tmpl = await serviceStageTemplateRepo.findActiveByServiceKey(client, serviceKey);
    const steps = tmpl ? await serviceStageTemplateRepo.listSteps(client, tmpl.id) : [];
    const snake = labelToSnakeKey(stgIn);
    const want = normKey(stgIn);
    const hit = steps.find(
      (st) => normKey(st.stageKey) === want || normKey(st.stageKey) === snake || normKey(st.stageName) === want
    );
    stageKey = hit?.stageKey ?? snake;
    stageName = hit?.stageName ?? formatSnakeCaseLabel(stageKey);
  }

  const out = {};
  if (serviceKey) {
    out.serviceKey = serviceKey;
    out.serviceName = serviceName;
  }
  if (stageKey) {
    out.stageKey = stageKey;
    out.stageName = stageName;
  }
  if (r.orderServiceStageId != null && String(r.orderServiceStageId).trim() !== '') {
    const stageId = normalizeId(r.orderServiceStageId);
    if (isValidId(stageId)) out.orderServiceStageId = stageId;
  }
  return out;
}

async function normalizeTriggerReferenceForStorage(client, ref) {
  const resolved = await resolveTriggerReference(client, ref);
  const out = {};
  if (resolved.serviceKey) out.serviceKey = resolved.serviceKey;
  if (resolved.stageKey) out.stageKey = resolved.stageKey;
  if (resolved.orderServiceStageId != null) out.orderServiceStageId = resolved.orderServiceStageId;
  return out;
}

/** Legacy rule rows may use a different key than `order_services.service_key`. */
const SERVICE_KEY_MATCH_ALIASES = {
  ro_with_named_secretary: ['cosec_with_named_secretary'],
  cosec_with_named_secretary: ['ro_with_named_secretary'],
};

function getLodgeStageKeyForService(serviceKey) {
  const sk = normKey(serviceKey);
  const perService = DEFAULT_AUTOMATION_TEMPLATES[sk];
  if (!perService || typeof perService !== 'object') return null;
  for (const key of Object.keys(perService)) {
    if (normKey(key).startsWith('service_lodge')) return key;
  }
  return null;
}

function serviceKeysMatch(ruleServiceKey, ctxServiceKey) {
  const want = normKey(ruleServiceKey);
  const ctx = normKey(ctxServiceKey);
  if (!want) return true;
  if (!ctx) return false;
  if (want === ctx) return true;
  const aliases = SERVICE_KEY_MATCH_ALIASES[want] || [];
  return aliases.some((a) => normKey(a) === ctx);
}

function stageKeysMatch(ruleStageKey, ctxStageKey, ctxServiceKey) {
  const want = normKey(ruleStageKey);
  const ctx = normKey(ctxStageKey);
  if (!want) return true;
  if (!ctx) return false;
  if (want === ctx) return true;

  // Template menus / automation rules may use short keys; runtime rows are often suffixed per service.
  if (want === 'returned_cro' && ctx.includes('returned_cro')) return true;
  if (ctx === 'returned_cro' && want.includes('returned_cro')) return true;
  if (want === 'returned' && (ctx === 'returned' || ctx.startsWith('returned_'))) return true;
  if (ctx === 'returned' && (want === 'returned' || want.startsWith('returned_'))) return true;
  if (
    (want === 'application_relodged' ||
      want === 'application_relodge' ||
      want === 'relodge' ||
      want === 're_lodge') &&
    (ctx.includes('relodge') || ctx.includes('re_lodge'))
  ) {
    return true;
  }

  const lodgeForService = getLodgeStageKeyForService(ctxServiceKey);
  if (!lodgeForService) return false;
  const lodge = normKey(lodgeForService);
  if (want === lodge && (ctx === lodge || ctx === 'service_lodge')) return true;
  if (ctx === lodge && want === 'service_lodge') return true;
  return false;
}

function matchesTriggerReference(ref, ctx) {
  const r = ref && typeof ref === 'object' ? ref : {};
  const refStageKey = r.stageKey ?? r.stage_key;
  const refServiceKey = r.serviceKey ?? r.service_key;
  if (refStageKey != null && String(refStageKey).trim() !== '') {
    if (!stageKeysMatch(refStageKey, ctx.stageKey, ctx.serviceKey)) return false;
  }
  if (refServiceKey != null && String(refServiceKey).trim() !== '') {
    if (!serviceKeysMatch(refServiceKey, ctx.serviceKey)) return false;
  }
  if (r.orderServiceStageId != null && String(r.orderServiceStageId).trim() !== '') {
    if (!sameId(ctx.orderServiceStageId, r.orderServiceStageId)) return false;
  }
  return true;
}

function readCtxValue(ctx, key) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(ctx, key)) return ctx[key];
  const snake = String(key)
    .replace(/([A-Z])/g, '_$1')
    .toLowerCase()
    .replace(/^_/, '');
  if (snake !== key && Object.prototype.hasOwnProperty.call(ctx, snake)) return ctx[snake];
  return undefined;
}

function compareCondition(fieldValue, operator, expected) {
  const op = normKey(operator || 'equals');
  if (op === 'is_null') return fieldValue == null || String(fieldValue).trim() === '';
  if (op === 'equals') {
    if (isValidId(fieldValue) || isValidId(expected)) return sameId(fieldValue, expected);
    return normKey(fieldValue) === normKey(expected);
  }
  if (op === 'not_equals') return normKey(fieldValue) !== normKey(expected);
  if (op === 'contains')
    return String(fieldValue || '')
      .toLowerCase()
      .includes(String(expected || '').toLowerCase());
  if (op === 'greater_than') return Number(fieldValue) > Number(expected);
  if (op === 'less_than') return Number(fieldValue) < Number(expected);
  if (op === 'in') {
    const arr = Array.isArray(expected) ? expected : [expected];
    return arr.some((x) => normKey(x) === normKey(fieldValue));
  }
  return false;
}

function matchesConditionDsl(node, ctx) {
  if (!node || typeof node !== 'object') return true;
  if (Array.isArray(node.and)) {
    return node.and.every((n) => matchesConditionDsl(n, ctx));
  }
  if (Array.isArray(node.or)) {
    return node.or.some((n) => matchesConditionDsl(n, ctx));
  }
  const field = node.field != null ? String(node.field).trim() : '';
  if (!field) return true;
  const fieldNorm = normKey(field);
  const op = normKey(node.operator || 'equals');
  if (fieldNorm === 'servicekey' && op === 'equals') {
    return serviceKeysMatch(node.value, ctx.serviceKey);
  }
  if (fieldNorm === 'stagekey' && op === 'equals') {
    return stageKeysMatch(node.value, ctx.stageKey, ctx.serviceKey);
  }
  const fieldValue = readCtxValue(ctx, field);
  return compareCondition(fieldValue, node.operator, node.value);
}

function matchesConditions(conditions, ctx) {
  const c = conditions && typeof conditions === 'object' ? conditions : {};

  // Backward compatible key-value matcher.
  if (!Array.isArray(c.and) && !Array.isArray(c.or) && c.field == null) {
    for (const [k, v] of Object.entries(c)) {
      if (v === null || v === undefined) continue;
      const cv = ctx[k];
      if (cv === undefined || cv === null) return false;
      if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(String(v).trim()))) {
        if (!sameId(cv, v)) return false;
      } else if (normKey(cv) !== normKey(v)) return false;
    }
    return true;
  }

  return matchesConditionDsl(c, ctx);
}

function renderTemplate(str, flatCtx) {
  if (str == null) return '';
  let out = String(str);
  out = out.replace(/\{\{(\w+)\}\}/g, (_, key) =>
    flatCtx[key] != null && flatCtx[key] !== '' ? String(flatCtx[key]) : ''
  );
  return out;
}

function buildInternalConditionsFromTriggerReference(triggerReference) {
  const ref =
    triggerReference && typeof triggerReference === 'object' && !Array.isArray(triggerReference)
      ? triggerReference
      : {};
  const and = [];
  if (ref.serviceKey != null && String(ref.serviceKey).trim() !== '') {
    and.push({
      field: 'serviceKey',
      operator: 'equals',
      value: String(ref.serviceKey).trim(),
    });
  }
  if (ref.stageKey != null && String(ref.stageKey).trim() !== '') {
    and.push({
      field: 'stageKey',
      operator: 'equals',
      value: String(ref.stageKey).trim(),
    });
  }
  if (ref.orderServiceStageId != null && String(ref.orderServiceStageId).trim() !== '') {
    and.push({
      field: 'orderServiceStageId',
      operator: 'equals',
      value: normalizeId(ref.orderServiceStageId),
    });
  }
  return and.length ? { and } : {};
}

async function hasDuplicateOpenTask(client, rule, ctx) {
  const scope = rule.dedupeScope || 'once_per_order_service';
  if (scope === 'none') return false;
  const ruleId = normalizeId(rule.id);
  if (!isValidId(ruleId)) return false;

  let sql = `
    SELECT 1 FROM tasks
    WHERE source = 'auto'
      AND automation_rule_id = $1
      AND status NOT IN ('COMPLETED', 'CANCELLED')
  `;
  const params = [ruleId];
  let n = 2;
  if (scope === 'once_per_order_service') {
    if (!isValidId(ctx.orderServiceId)) {
      sql += ` AND order_id = $${n}`;
      params.push(normalizeId(ctx.orderId));
    } else {
      sql += ` AND order_service_id = $${n} AND order_id = $${n + 1}`;
      params.push(normalizeId(ctx.orderServiceId), normalizeId(ctx.orderId));
    }
  } else if (scope === 'once_per_order') {
    sql += ` AND order_id = $${n}`;
    params.push(normalizeId(ctx.orderId));
  }
  sql += ' LIMIT 1';
  const res = await client.query(sql, params);
  return res.rows.length > 0;
}

async function closeOpenAutoTasksForRule(client, rule, ctx) {
  const ruleId = normalizeId(rule.id);
  if (!isValidId(ruleId)) return 0;
  const res = await client.query(
    `SELECT id FROM tasks
     WHERE source = 'auto'
       AND automation_rule_id = $1
       AND order_service_id = $2
       AND status NOT IN ('COMPLETED', 'CANCELLED')`,
    [ruleId, normalizeId(ctx.orderServiceId)]
  );
  for (const row of res.rows) {
    await taskRepo.updateStatus(client, normalizeId(row.id), 'COMPLETED');
  }
  return res.rows.length;
}

function resolveAssigneeUserId(rule, ctx) {
  const logic = normalizeAssignToLogic(rule?.assignToLogic);
  switch (logic.type) {
    case ASSIGN_TO_LOGIC_TYPES.DIRECT_USER:
      return logic.assignUserId;
    case ASSIGN_TO_LOGIC_TYPES.ORDER_ASSIGNEE: {
      const ou = normalizeId(ctx.orderAssignedToUserId);
      return isValidId(ou) ? ou : null;
    }
    case ASSIGN_TO_LOGIC_TYPES.SERVICE_ASSIGNEE: {
      const su = normalizeId(ctx.serviceAssignedToUserId);
      return isValidId(su) ? su : null;
    }
    case ASSIGN_TO_LOGIC_TYPES.NONE:
      return null;
    case ASSIGN_TO_LOGIC_TYPES.SERVICE_OR_ORDER_ASSIGNEE:
    default: {
      const su = normalizeId(ctx.serviceAssignedToUserId);
      if (isValidId(su)) return su;
      const ou = normalizeId(ctx.orderAssignedToUserId);
      return isValidId(ou) ? ou : null;
    }
  }
}

/** Order service team (department on line) → assignee user department fallback. */
function resolveAutomatedTaskDepartmentId(ctx, assigneeRow) {
  const fromService = idKey(ctx.serviceTeamId);
  if (fromService) return fromService;
  const fromUser = idKey(assigneeRow?.department_id);
  return fromUser;
}

function computeDueEndAt(dueInDays) {
  const days = dueInDays != null && Number.isFinite(Number(dueInDays)) ? Number(dueInDays) : 0;
  const startAt = new Date();
  const endAt = new Date(startAt.getTime() + days * 24 * 60 * 60 * 1000);
  endAt.setUTCHours(23, 59, 59, 999);
  return { startAt, endAt };
}

function computeDelayMs(rule) {
  if (normKey(rule.taskCreateStrategy) !== 'delayed') return 0;
  const raw = Number(rule.delayValue);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const unit = normKey(rule.delayUnit || 'days');
  if (unit === 'minutes') return raw * 60 * 1000;
  if (unit === 'hours') return raw * 60 * 60 * 1000;
  return raw * 24 * 60 * 60 * 1000;
}

async function createAutomatedTask(client, rule, ctx, flatCtx, performedByUserId) {
  const tmpl = rule.taskTemplate && typeof rule.taskTemplate === 'object' ? rule.taskTemplate : {};
  const { title, description, checklistTitles } = resolveAutomatedTaskContent(tmpl, flatCtx);
  const priority = normalizeRulePriority(rule.priority ?? tmpl.priority);

  const assignedToUserId = resolveAssigneeUserId(rule, ctx);
  let assigneeRow = null;
  if (assignedToUserId) {
    const uRes = await client.query(`SELECT id, department_id FROM users WHERE id = $1`, [
      assignedToUserId,
    ]);
    if (!uRes.rows.length) {
      const err = new Error(`assignee user ${assignedToUserId} not found`);
      err.statusCode = 400;
      throw err;
    }
    assigneeRow = uRes.rows[0];
  }
  const departmentId = resolveAutomatedTaskDepartmentId(ctx, assigneeRow);

  const { startAt, endAt } = computeDueEndAt(rule.dueInDays);
  const taskType = rule.taskTypeLabel || 'Follow-up';
  const activityType = rule.activityTypeLabel || 'To-Do';
  const taskCode = await generateTaskCode(client);

  const orderId = normalizeId(ctx.orderId);
  const clientId = normalizeId(ctx.clientId);
  const orderServiceId =
    ctx.orderServiceId == null || ctx.orderServiceId === '' ? null : normalizeId(ctx.orderServiceId);
  const orderServiceStageId =
    ctx.orderServiceStageId == null || ctx.orderServiceStageId === ''
      ? null
      : normalizeId(ctx.orderServiceStageId);

  const task = await taskRepo.create(client, {
    taskCode,
    taskType,
    activityType,
    entityType: 'client',
    entityId: clientId,
    clientId,
    orderId,
    orderServiceId: isValidId(orderServiceId) ? orderServiceId : null,
    orderServiceStageId: isValidId(orderServiceStageId) ? orderServiceStageId : null,
    subject: title,
    description,
    startAt,
    endAt,
    departmentId,
    assignedToUserId,
    assignedByUserId: performedByUserId ?? null,
    priority: priority || AUTOMATED_TASK_DEFAULT_PRIORITY,
    territory: null,
    status: TASK_STATUS_TODO,
    reminderEnabled: false,
    remindBeforeMinutes: null,
    reminderScheduledAt: null,
    notifyMe: false,
    attachments: [],
    source: 'auto',
    automationRuleId: normalizeId(rule.id),
  });

  for (const itemTitle of checklistTitles) {
    await taskChecklistRepo.create(client, { taskId: task.id, title: itemTitle });
  }

  await clientActivityService.logClientActivity(
    normalizeId(ctx.clientId),
    {
      activityType: 'task',
      title: 'Task created (automation)',
      description: title,
      performedBy: performedByUserId ?? null,
      activityTag: 'INTERNAL',
      activityStatus: 'PENDING',
      metadata: {
        taskId: task.id,
        taskCode: task.taskCode,
        orderId,
        orderServiceId: isValidId(orderServiceId) ? orderServiceId : null,
        automationRuleId: String(rule.id),
        source: 'auto',
      },
    },
    client
  );

  if (assignedToUserId) {
    const taskAssignedNotification = await notificationService.create(client, {
      userId: assignedToUserId,
      assignedByUserId: performedByUserId ?? null,
      type: constants.NOTIFICATION_TYPES.ASSIGNMENT,
      entityType: 'task',
      entityId: task.id,
      title: 'Task assigned',
      message: `Task "${title}" assigned to you.`,
      metadata: {
        taskId: task.id,
        taskCode: task.taskCode,
        source: 'auto',
        orderId,
        orderServiceId: isValidId(orderServiceId) ? orderServiceId : null,
      },
      uniqueKey: `assignment_task_auto_${task.id}_user_${assignedToUserId}`,
    });
    if (taskAssignedNotification) {
      notificationSocket.emitNewNotification(assignedToUserId, {
        id: taskAssignedNotification.id,
        title: taskAssignedNotification.title,
        message: taskAssignedNotification.message,
      });
    }
    notificationSocket.emitUnreadCount(assignedToUserId).catch(() => {});
  }

  return task;
}

async function resolveStageContext(client, orderServiceId, orderServiceStageId) {
  const service = await orderServiceRepo.findById(client, orderServiceId);
  if (!service) return { error: 'order_service_not_found' };
  const stage = await orderServiceStageRepo.findById(client, orderServiceStageId);
  if (!stage || normalizeId(stage.orderServiceId) !== orderServiceId)
    return { error: 'stage_not_found' };
  const orderRow = await orderRepo.findById(client, service.orderId);
  if (!orderRow) return { error: 'order_not_found' };
  const clientId = orderRow.clientId != null ? normalizeId(orderRow.clientId) : null;
  if (!clientId || !isValidId(clientId)) return { error: 'order_has_no_client' };

  const clientRow = await clientRepo.findById(client, clientId);
  const clientDisplay =
    clientRow &&
    [clientRow.companyName, clientRow.primaryContactName].filter(Boolean).join(' — ').trim();

  const ctx = {
    orderId: orderRow.id,
    orderCode: orderRow.orderCode ?? null,
    orderAssignedToUserId: orderRow.assignedToUserId ?? null,
    orderServiceId: service.id,
    serviceKey: service.serviceKey ?? null,
    serviceName: service.serviceName ?? null,
    serviceAssignedToUserId: service.assignedToUserId ?? null,
    serviceTeamId: service.teamId ?? null,
    orderServiceStageId: stage.id,
    stageKey: stage.stageKey ?? null,
    stageName: stage.stageName ?? null,
    stageStatus: stage.status ?? null,
    clientId,
    clientName: clientDisplay || null,
  };

  const workStageName = await resolveWorkStageNameFromDb(client, {
    serviceKey: ctx.serviceKey,
    triggerStageKey: ctx.stageKey,
    triggerStageName: ctx.stageName,
    orderServiceId: service.id,
    triggerSequenceNo: stage.sequenceNo,
  });
  const flatCtx = {
    ...ctx,
    order_code: ctx.orderCode ?? '',
    service_name: ctx.serviceName ?? '',
    stage_name: ctx.stageName ?? '',
    work_stage_name: workStageName,
    client_name: ctx.clientName ?? '',
    company_name:
      clientRow?.companyName != null ? String(clientRow.companyName).trim() : '',
  };
  return { ctx, flatCtx };
}

async function resolveOrderSubmitContext(client, orderId) {
  const orderRow = await orderRepo.findById(client, orderId);
  if (!orderRow) return { error: 'order_not_found' };
  const clientId = orderRow.clientId != null ? normalizeId(orderRow.clientId) : null;
  if (!clientId || !isValidId(clientId)) return { error: 'order_has_no_client' };

  const clientRow = await clientRepo.findById(client, clientId);
  const clientDisplay =
    clientRow &&
    [clientRow.companyName, clientRow.primaryContactName].filter(Boolean).join(' — ').trim();

  const orderServices = await orderServiceRepo.listByOrderId(client, orderId);
  const lineWithTeam = (orderServices || []).find((s) => idKey(s.teamId));
  const lineWithAssignee = (orderServices || []).find((s) => idKey(s.assignedToUserId));

  const ctx = {
    orderId: orderRow.id,
    orderCode: orderRow.orderCode ?? null,
    orderAssignedToUserId: orderRow.assignedToUserId ?? null,
    orderServiceId: lineWithAssignee?.id ?? lineWithTeam?.id ?? null,
    serviceKey: lineWithAssignee?.serviceKey ?? lineWithTeam?.serviceKey ?? null,
    serviceName: lineWithAssignee?.serviceName ?? lineWithTeam?.serviceName ?? null,
    serviceAssignedToUserId: lineWithAssignee?.assignedToUserId ?? null,
    serviceTeamId: lineWithTeam?.teamId ?? lineWithAssignee?.teamId ?? null,
    orderServiceStageId: null,
    stageKey: null,
    stageName: null,
    clientId,
    clientName: clientDisplay || null,
  };
  const flatCtx = {
    ...ctx,
    order_code: ctx.orderCode ?? '',
    service_name: '',
    stage_name: '',
    client_name: ctx.clientName ?? '',
    company_name:
      clientRow?.companyName != null ? String(clientRow.companyName).trim() : '',
  };
  return { ctx, flatCtx };
}

/**
 * Run automation for trigger_type = stage_change after an order service stage is activated.
 * @param {{ orderServiceId: number|string, orderServiceStageId: number|string, performedByUserId?: number|null, skipWhenStageAlreadyActive?: boolean }} payload
 */
async function runStageChangeAutomation(payload) {
  const orderServiceId = normalizeId(payload.orderServiceId);
  const orderServiceStageId = normalizeId(payload.orderServiceStageId);
  const performedByUserId = payload.performedByUserId ?? null;

  if (!isValidId(orderServiceId) || !isValidId(orderServiceStageId)) {
    logger.warn('runStageChangeAutomation: invalid ids', { payload });
    return { processed: 0, skipped: 0, errors: [] };
  }

  if (payload.skipWhenStageAlreadyActive === true) {
    return { processed: 0, skipped: 0, errors: ['skipped_stage_already_active'] };
  }

  const client = await pool.connect();
  const errors = [];
  let processed = 0;
  let skipped = 0;
  let lockHeld = false;

  try {
    lockHeld = await tryAcquireStageAutomationLock(client, orderServiceId, orderServiceStageId);
    if (!lockHeld) {
      logger.info('runStageChangeAutomation: skipped concurrent run for stage activation', {
        orderServiceId,
        orderServiceStageId,
      });
      return { processed: 0, skipped: 0, errors: ['skipped_concurrent_stage_activation'] };
    }

    await client.query('BEGIN');
    const loaded = await resolveStageContext(client, orderServiceId, orderServiceStageId);
    if (loaded.error) {
      await client.query('ROLLBACK');
      return { processed: 0, skipped: 0, errors: [loaded.error] };
    }
    const { ctx, flatCtx } = loaded;

    if (normKey(ctx.stageStatus) !== 'active') {
      await client.query('ROLLBACK');
      return { processed: 0, skipped: 0, errors: ['stage_not_active'] };
    }

    const activeStage = await orderServiceStageRepo.findActiveByOrderServiceId(
      client,
      orderServiceId
    );
    if (!activeStage || !sameId(activeStage.id, orderServiceStageId)) {
      await client.query('ROLLBACK');
      return { processed: 0, skipped: 0, errors: ['stage_not_current_active_for_service'] };
    }

    const rules = await taskAutomationRuleRepo.listActiveByTriggerType(
      client,
      TRIGGER_TYPES.STAGE_CHANGE
    );

    for (const rule of rules) {
      try {
        if (!matchesTriggerReference(rule.triggerReference, ctx)) {
          skipped += 1;
          continue;
        }
        if (!matchesConditions(rule.conditionsJson, ctx)) {
          skipped += 1;
          continue;
        }
        if (rule.autoCloseOnStageChange === true) {
          const closedCount = await closeOpenAutoTasksForRule(client, rule, ctx);
          if (closedCount > 0) {
            await taskAutomationLogRepo.insert(client, {
              ruleId: normalizeId(rule.id),
              entityType: 'order_service',
              entityId: orderServiceId,
              taskId: null,
              status: 'auto_closed_previous',
              detail: { closedCount },
            });
          }
        }

        const delayMs = computeDelayMs(rule);
        if (delayMs > 0) {
          await enqueueTaskAutomationCreate(
            {
              ruleId: normalizeId(rule.id),
              orderServiceId: normalizeId(ctx.orderServiceId),
              orderServiceStageId: normalizeId(ctx.orderServiceStageId),
              performedByUserId: performedByUserId ?? null,
            },
            delayMs
          );
          processed += 1;
          await taskAutomationLogRepo.insert(client, {
            ruleId: normalizeId(rule.id),
            entityType: 'order_service',
            entityId: orderServiceId,
            taskId: null,
            status: 'queued_delayed',
            detail: { delayMs },
          });
          continue;
        }

        if (await hasDuplicateOpenTask(client, rule, ctx)) {
          skipped += 1;
          await taskAutomationLogRepo.insert(client, {
            ruleId: normalizeId(rule.id),
            entityType: 'order_service',
            entityId: orderServiceId,
            taskId: null,
            status: 'skipped_duplicate',
            detail: { dedupeScope: rule.dedupeScope },
          });
          continue;
        }

        const task = await createAutomatedTask(client, rule, ctx, flatCtx, performedByUserId);
        processed += 1;
        await taskAutomationLogRepo.insert(client, {
          ruleId: normalizeId(rule.id),
          entityType: 'order_service',
          entityId: orderServiceId,
          taskId: task.id,
          status: 'created',
          detail: { taskCode: task.taskCode },
        });
      } catch (ruleErr) {
        logger.error('Task automation rule failed', {
          ruleId: rule.id,
          message: ruleErr.message,
        });
        errors.push({ ruleId: rule.id, message: ruleErr.message });
        try {
          await taskAutomationLogRepo.insert(client, {
            ruleId: normalizeId(rule.id),
            entityType: 'order_service',
            entityId: orderServiceId,
            taskId: null,
            status: 'error',
            detail: { message: ruleErr.message },
          });
        } catch (_) {}
      }
    }

    await client.query('COMMIT');
    return { processed, skipped, errors };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('runStageChangeAutomation failed', { message: e.message });
    throw e;
  } finally {
    if (lockHeld) {
      try {
        await releaseStageAutomationLock(client, orderServiceId, orderServiceStageId);
      } catch (unlockErr) {
        logger.warn('runStageChangeAutomation: advisory unlock failed', {
          message: unlockErr.message,
          orderServiceId,
          orderServiceStageId,
        });
      }
    }
    client.release();
  }
}

/** Fire stage_change automation after the workflow transaction has committed (non-blocking). */
function scheduleStageChangeAutomation(payload) {
  if (payload?.skipWhenStageAlreadyActive === true) {
    logger.info('Task automation (stage_change) skipped: stage already active for order service', {
      orderServiceId: payload?.orderServiceId,
      orderServiceStageId: payload?.orderServiceStageId,
    });
    return;
  }
  void runStageChangeAutomation(payload).catch((e) =>
    logger.error('Task automation (stage_change) failed', {
      message: e.message,
      orderServiceId: payload?.orderServiceId,
      orderServiceStageId: payload?.orderServiceStageId,
    })
  );
}

async function runDelayedCreateJob(payload) {
  const ruleId = normalizeId(payload?.ruleId);
  const orderServiceId = normalizeId(payload?.orderServiceId);
  const orderServiceStageId = normalizeId(payload?.orderServiceStageId);
  const performedByUserId = payload?.performedByUserId ?? null;
  if (
    !isValidId(ruleId) ||
    !isValidId(orderServiceId) ||
    !isValidId(orderServiceStageId)
  ) {
    logger.warn('runDelayedCreateJob: invalid payload', { payload });
    return { created: false, reason: 'invalid_payload' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rule = await taskAutomationRuleRepo.findById(client, ruleId);
    if (!rule || rule.isActive !== true) {
      await taskAutomationLogRepo.insert(client, {
        ruleId,
        entityType: 'order_service',
        entityId: orderServiceId,
        taskId: null,
        status: 'skipped_rule_inactive',
        detail: {},
      });
      await client.query('COMMIT');
      return { created: false, reason: 'rule_inactive' };
    }

    const loaded = await resolveStageContext(client, orderServiceId, orderServiceStageId);
    if (loaded.error) {
      await taskAutomationLogRepo.insert(client, {
        ruleId,
        entityType: 'order_service',
        entityId: orderServiceId,
        taskId: null,
        status: 'skipped_context_missing',
        detail: { reason: loaded.error },
      });
      await client.query('COMMIT');
      return { created: false, reason: loaded.error };
    }
    const { ctx, flatCtx } = loaded;

    if (
      !matchesTriggerReference(rule.triggerReference, ctx) ||
      !matchesConditions(rule.conditionsJson, ctx)
    ) {
      await taskAutomationLogRepo.insert(client, {
        ruleId,
        entityType: 'order_service',
        entityId: orderServiceId,
        taskId: null,
        status: 'skipped_not_matching_anymore',
        detail: {},
      });
      await client.query('COMMIT');
      return { created: false, reason: 'no_longer_matching' };
    }

    if (await hasDuplicateOpenTask(client, rule, ctx)) {
      await taskAutomationLogRepo.insert(client, {
        ruleId,
        entityType: 'order_service',
        entityId: orderServiceId,
        taskId: null,
        status: 'skipped_duplicate',
        detail: { dedupeScope: rule.dedupeScope },
      });
      await client.query('COMMIT');
      return { created: false, reason: 'duplicate' };
    }

    const task = await createAutomatedTask(client, rule, ctx, flatCtx, performedByUserId);
    await taskAutomationLogRepo.insert(client, {
      ruleId,
      entityType: 'order_service',
      entityId: orderServiceId,
      taskId: task.id,
      status: 'created',
      detail: { taskCode: task.taskCode, delayed: true },
    });
    await client.query('COMMIT');
    return { created: true, taskId: task.id };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function runOrderSubmitAutomation(payload) {
  const orderId = normalizeId(payload.orderId);
  const performedByUserId = payload.performedByUserId ?? null;
  if (!isValidId(orderId)) {
    logger.warn('runOrderSubmitAutomation: invalid order id', { payload });
    return { processed: 0, skipped: 0, errors: [] };
  }

  const client = await pool.connect();
  const errors = [];
  let processed = 0;
  let skipped = 0;
  try {
    await client.query('BEGIN');
    const loaded = await resolveOrderSubmitContext(client, orderId);
    if (loaded.error) {
      await client.query('ROLLBACK');
      return { processed: 0, skipped: 0, errors: [loaded.error] };
    }
    const { ctx, flatCtx } = loaded;
    const rules = await taskAutomationRuleRepo.listActiveByTriggerType(
      client,
      TRIGGER_TYPES.ORDER_SUBMIT
    );

    for (const rule of rules) {
      try {
        if (!matchesTriggerReference(rule.triggerReference, ctx)) {
          skipped += 1;
          continue;
        }
        if (!matchesConditions(rule.conditionsJson, ctx)) {
          skipped += 1;
          continue;
        }
        if (await hasDuplicateOpenTask(client, rule, { ...ctx, orderServiceId: null })) {
          skipped += 1;
          await taskAutomationLogRepo.insert(client, {
            ruleId: normalizeId(rule.id),
            entityType: 'order',
            entityId: orderId,
            taskId: null,
            status: 'skipped_duplicate',
            detail: { dedupeScope: rule.dedupeScope },
          });
          continue;
        }
        const task = await createAutomatedTask(client, rule, ctx, flatCtx, performedByUserId);
        processed += 1;
        await taskAutomationLogRepo.insert(client, {
          ruleId: normalizeId(rule.id),
          entityType: 'order',
          entityId: orderId,
          taskId: task.id,
          status: 'created',
          detail: { taskCode: task.taskCode, triggerType: TRIGGER_TYPES.ORDER_SUBMIT },
        });
      } catch (ruleErr) {
        errors.push({ ruleId: rule.id, message: ruleErr.message });
        logger.error('Task automation order_submit rule failed', {
          ruleId: rule.id,
          orderId,
          message: ruleErr.message,
        });
      }
    }
    await client.query('COMMIT');
    return { processed, skipped, errors };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('runOrderSubmitAutomation failed', { orderId, message: e.message });
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Generic entry for future triggers (order_submit, service_created, …).
 */
async function run(triggerType, payload) {
  if (triggerType === TRIGGER_TYPES.STAGE_CHANGE) {
    return runStageChangeAutomation(payload);
  }
  if (triggerType === TRIGGER_TYPES.ORDER_SUBMIT) {
    return runOrderSubmitAutomation(payload);
  }
  logger.warn('task automation: unsupported trigger_type', { triggerType });
  return { processed: 0, skipped: 0, errors: ['unsupported_trigger'] };
}

/** Read-path only: enrich trigger_reference with display names; keep canonical keys. */
async function formatTaskAutomationRuleForApiResponse(client, rule) {
  if (!rule || typeof rule !== 'object') return rule;

  const ref =
    rule.triggerReference && typeof rule.triggerReference === 'object'
      ? rule.triggerReference
      : {};
  const triggerReference = await resolveTriggerReference(client, ref);

  let conditionsJson = rule.conditionsJson;
  if (
    conditionsJson &&
    typeof conditionsJson === 'object' &&
    !Array.isArray(conditionsJson) &&
    Array.isArray(conditionsJson.and)
  ) {
    conditionsJson = {
      ...conditionsJson,
      and: conditionsJson.and.map((cond) => {
        if (!cond || typeof cond !== 'object') return cond;
        const out = { ...cond };
        const field = String(cond.field || '').trim();
        if (cond.value != null && String(cond.value).trim() !== '') {
          if (field === 'serviceKey' && triggerReference.serviceName) {
            out.value = triggerReference.serviceName;
          } else if (field === 'stageKey' && triggerReference.stageName) {
            out.value = triggerReference.stageName;
          }
        }
        return out;
      }),
    };
  }

  return {
    ...rule,
    taskTemplate: await enrichTaskTemplateForApiDisplay(client, rule.taskTemplate, {
      serviceKey: triggerReference.serviceKey,
      triggerStageKey: triggerReference.stageKey,
      triggerStageName: triggerReference.stageName,
      serviceName: triggerReference.serviceName,
    }),
    assignToLogic: await enrichAssignToLogicForApi(client, rule.assignToLogic),
    triggerType:
      rule.triggerType != null && String(rule.triggerType).trim() !== ''
        ? formatSnakeCaseLabel(rule.triggerType)
        : rule.triggerType,
    triggerReference,
    conditionsJson,
  };
}

async function listRules(query = {}) {
  const page = parseInt(query.page, 10) || 1;
  const limit = parseInt(query.limit, 10) || 50;
  const search = query.search ?? query.q;
  const result = await taskAutomationRuleRepo.listAllPaginated(pool, { page, limit, search });
  const items = Array.isArray(result.items) ? result.items : [];
  const formatted = await Promise.all(
    items.map((row) => formatTaskAutomationRuleForApiResponse(pool, row))
  );
  return {
    ...result,
    items: formatted,
  };
}

async function getRuleById(id) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = 400;
    throw err;
  }
  const row = await taskAutomationRuleRepo.findById(pool, rid);
  if (!row) {
    const err = new Error('Rule not found');
    err.statusCode = 404;
    throw err;
  }
  return formatTaskAutomationRuleForApiResponse(pool, row);
}

async function createRule(body) {
  const b = body && typeof body === 'object' ? body : {};
  const name = (b.name || '').trim();
  if (!name) {
    const err = new Error('name is required');
    err.statusCode = 400;
    throw err;
  }
  const triggerType = (b.trigger_type ?? b.triggerType ?? '').trim();
  if (!triggerType) {
    const err = new Error('trigger_type is required');
    err.statusCode = 400;
    throw err;
  }
  const triggerReference = await normalizeTriggerReferenceForStorage(
    pool,
    b.trigger_reference ?? b.triggerReference ?? {}
  );
  const ruleGroupKeyRaw = b.rule_group_key ?? b.ruleGroupKey;
  const ruleGroupKey =
    ruleGroupKeyRaw != null && String(ruleGroupKeyRaw).trim() !== ''
      ? String(ruleGroupKeyRaw).trim().slice(0, 120)
      : null;
  const stageCompletionPolicy = normalizeStageCompletionPolicy(
    b.stage_completion_policy ?? b.stageCompletionPolicy
  );
  if (stageCompletionPolicy !== STAGE_COMPLETION_POLICY.NONE && !ruleGroupKey) {
    const err = new Error('rule_group_key is required when stage_completion_policy is not none');
    err.statusCode = 400;
    throw err;
  }
  const groupCompletionMode = normalizeGroupCompletionMode(
    b.group_completion_mode ?? b.groupCompletionMode
  );
  const assignToLogic = await validateAssignToLogic(pool, mergeAssignToLogicInput(b));
  const taskTemplate = validateTaskTemplateInput(b.task_template ?? b.taskTemplate ?? {});
  const row = await taskAutomationRuleRepo.create(pool, {
    name,
    triggerType,
    triggerReference,
    // conditions_json is internal; derived from trigger_reference.
    conditionsJson: buildInternalConditionsFromTriggerReference(triggerReference),
    taskTemplate,
    assignToLogic,
    dueInDays: b.due_in_days ?? b.dueInDays ?? 0,
    dedupeScope: b.dedupe_scope ?? b.dedupeScope ?? 'once_per_order_service',
    taskTypeLabel: b.task_type_label ?? b.taskTypeLabel ?? 'Follow-up',
    activityTypeLabel: b.activity_type_label ?? b.activityTypeLabel ?? 'To-Do',
    priority: normalizeRulePriority(b.priority ?? b.task_template?.priority ?? b.taskTemplate?.priority),
    taskCreateStrategy: b.task_create_strategy ?? b.taskCreateStrategy ?? 'immediate',
    delayValue: b.delay_value ?? b.delayValue ?? null,
    delayUnit: b.delay_unit ?? b.delayUnit ?? null,
    autoCloseOnStageChange:
      b.auto_close_on_stage_change === true || b.autoCloseOnStageChange === true,
    isActive: b.is_active !== false && b.isActive !== false,
    ruleGroupKey,
    stageCompletionPolicy,
    groupCompletionMode,
    completionTargetStageKey:
      b.completion_target_stage_key ?? b.completionTargetStageKey ?? null,
  });
  return formatTaskAutomationRuleForApiResponse(pool, row);
}

async function updateRule(id, body) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = 400;
    throw err;
  }
  const existing = await taskAutomationRuleRepo.findById(pool, rid);
  if (!existing) {
    const err = new Error('Rule not found');
    err.statusCode = 404;
    throw err;
  }
  const b = body && typeof body === 'object' ? body : {};
  const patch = {};
  if (b.name !== undefined) patch.name = String(b.name).trim();
  if (b.trigger_type !== undefined || b.triggerType !== undefined) {
    patch.triggerType = (b.trigger_type ?? b.triggerType ?? '').trim();
  }
  if (b.trigger_reference !== undefined || b.triggerReference !== undefined) {
    patch.triggerReference = await normalizeTriggerReferenceForStorage(
      pool,
      b.trigger_reference ?? b.triggerReference
    );
    patch.conditionsJson = buildInternalConditionsFromTriggerReference(patch.triggerReference);
  }
  // conditions_json is no longer accepted from API payload; managed internally.
  if (b.task_template !== undefined || b.taskTemplate !== undefined) {
    patch.taskTemplate = validateTaskTemplateInput(b.task_template ?? b.taskTemplate, { partial: false });
  }
  if (b.assign_to_logic !== undefined || b.assignToLogic !== undefined || b.assign_user_id !== undefined || b.assignUserId !== undefined) {
    const mergedInput = {
      ...b,
      assign_to_logic: {
        ...(existing.assignToLogic && typeof existing.assignToLogic === 'object' ? existing.assignToLogic : {}),
        ...(b.assign_to_logic ?? b.assignToLogic ?? {}),
      },
    };
    patch.assignToLogic = await validateAssignToLogic(pool, mergeAssignToLogicInput(mergedInput));
  }
  if (b.due_in_days !== undefined || b.dueInDays !== undefined) {
    patch.dueInDays = b.due_in_days ?? b.dueInDays;
  }
  if (b.priority !== undefined) {
    patch.priority = normalizeRulePriority(b.priority);
  }
  if (b.dedupe_scope !== undefined || b.dedupeScope !== undefined) {
    patch.dedupeScope = b.dedupe_scope ?? b.dedupeScope;
  }
  if (b.task_type_label !== undefined || b.taskTypeLabel !== undefined) {
    patch.taskTypeLabel = b.task_type_label ?? b.taskTypeLabel;
  }
  if (b.activity_type_label !== undefined || b.activityTypeLabel !== undefined) {
    patch.activityTypeLabel = b.activity_type_label ?? b.activityTypeLabel;
  }
  if (b.task_create_strategy !== undefined || b.taskCreateStrategy !== undefined) {
    patch.taskCreateStrategy = b.task_create_strategy ?? b.taskCreateStrategy;
  }
  if (b.delay_value !== undefined || b.delayValue !== undefined) {
    patch.delayValue = b.delay_value ?? b.delayValue;
  }
  if (b.delay_unit !== undefined || b.delayUnit !== undefined) {
    patch.delayUnit = b.delay_unit ?? b.delayUnit;
  }
  if (b.auto_close_on_stage_change !== undefined || b.autoCloseOnStageChange !== undefined) {
    patch.autoCloseOnStageChange =
      b.auto_close_on_stage_change === true || b.autoCloseOnStageChange === true;
  }
  if (b.is_active !== undefined || b.isActive !== undefined) {
    patch.isActive = b.is_active === true || b.isActive === true;
  }
  if (b.rule_group_key !== undefined || b.ruleGroupKey !== undefined) {
    const v = b.rule_group_key ?? b.ruleGroupKey;
    patch.ruleGroupKey =
      v != null && String(v).trim() !== '' ? String(v).trim().slice(0, 120) : null;
  }
  if (b.stage_completion_policy !== undefined || b.stageCompletionPolicy !== undefined) {
    patch.stageCompletionPolicy = normalizeStageCompletionPolicy(
      b.stage_completion_policy ?? b.stageCompletionPolicy
    );
  }
  if (b.group_completion_mode !== undefined || b.groupCompletionMode !== undefined) {
    patch.groupCompletionMode = normalizeGroupCompletionMode(
      b.group_completion_mode ?? b.groupCompletionMode
    );
  }
  if (b.completion_target_stage_key !== undefined || b.completionTargetStageKey !== undefined) {
    const v = b.completion_target_stage_key ?? b.completionTargetStageKey;
    patch.completionTargetStageKey =
      v != null && String(v).trim() !== '' ? String(v).trim().slice(0, 120) : null;
  }
  const effectivePolicy = normalizeStageCompletionPolicy(
    patch.stageCompletionPolicy !== undefined
      ? patch.stageCompletionPolicy
      : existing.stageCompletionPolicy
  );
  const effectiveGroup =
    patch.ruleGroupKey !== undefined ? patch.ruleGroupKey : existing.ruleGroupKey;
  if (effectivePolicy !== STAGE_COMPLETION_POLICY.NONE) {
    if (!effectiveGroup || String(effectiveGroup).trim() === '') {
      const err = new Error('rule_group_key is required when stage_completion_policy is not none');
      err.statusCode = 400;
      throw err;
    }
  }
  const row = await taskAutomationRuleRepo.update(pool, rid, patch);
  return formatTaskAutomationRuleForApiResponse(pool, row);
}

async function deleteRule(id) {
  const rid = normalizeId(id);
  if (!rid || !isValidId(rid)) {
    const err = new Error('Invalid rule id');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    const existing = await taskAutomationRuleRepo.findById(client, rid);
    if (!existing) {
      const err = new Error('Rule not found');
      err.statusCode = 404;
      throw err;
    }

    await client.query('BEGIN');
    // Keep auto-created tasks; only unlink the deleted rule.
    await client.query(`UPDATE tasks SET automation_rule_id = NULL WHERE automation_rule_id = $1`, [rid]);
    // Remove execution audit rows for this rule only.
    await client.query(`DELETE FROM task_automation_logs WHERE rule_id = $1`, [rid]);
    const deleted = await taskAutomationRuleRepo.deleteById(client, rid);
    await client.query('COMMIT');

    return {
      id: rid,
      deleted: deleted != null,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function getTemplateSuggestion(query = {}, db = pool) {
  const serviceKey = normKey(query.service_key ?? query.serviceKey);
  const stageKey = normKey(query.stage_key ?? query.stageKey);
  const perService = serviceKey && DEFAULT_AUTOMATION_TEMPLATES[serviceKey];
  let rawSuggestion = perService && stageKey && perService[stageKey] ? perService[stageKey] : null;
  if (
    !rawSuggestion &&
    serviceKey &&
    stageKey &&
    serviceKey !== 'company_formation' &&
    perService &&
    DEFAULT_ONGOING_WORKFLOW_STAGE_HINTS[stageKey]
  ) {
    rawSuggestion = DEFAULT_ONGOING_WORKFLOW_STAGE_HINTS[stageKey];
  }
  let serviceName = null;
  let triggerStageName = null;
  let workStageName = null;
  if (serviceKey && stageKey) {
    const labels = await serviceStageTemplateRepo.listActiveServiceKeyLabels(db);
    serviceName = labels.get(serviceKey) || null;
    triggerStageName = await resolveStageNameFromTemplate(db, serviceKey, stageKey);
    workStageName = await resolveWorkStageNameFromDb(db, {
      serviceKey,
      triggerStageKey: stageKey,
      triggerStageName,
    });
  }

  const suggestion = rawSuggestion
    ? await enrichTaskTemplateForApiDisplay(db, rawSuggestion, {
        serviceKey,
        triggerStageKey: stageKey,
        triggerStageName,
        serviceName,
      })
    : null;

  return {
    serviceKey: serviceKey || null,
    stageKey: stageKey || null,
    serviceName,
    workStageName,
    suggestion,
  };
}

module.exports = {
  TRIGGER_TYPES,
  STAGE_COMPLETION_POLICY,
  GROUP_COMPLETION_MODE,
  normalizeGroupCompletionMode,
  run,
  runStageChangeAutomation,
  scheduleStageChangeAutomation,
  runOrderSubmitAutomation,
  runDelayedCreateJob,
  listRules,
  getRuleById,
  createRule,
  updateRule,
  deleteRule,
  getTemplateSuggestion,
};
