const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCreateLead(body) {
  const errors = [];
  if (!body.first_name || typeof body.first_name !== 'string' || !body.first_name.trim()) {
    errors.push('first_name is required');
  }
  if (!body.email || typeof body.email !== 'string' || !body.email.trim()) {
    errors.push('email is required');
  } else if (!EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be a valid email address');
  }
  const assignedTo =
    body.assigned_to_user_id ?? body.assignedToUserId ?? body.assign_to ?? body.agent;
  if (assignedTo !== undefined && assignedTo !== null && assignedTo !== '') {
    if (!isValidId(assignedTo)) {
      errors.push(
        'When provided, assignee must be a valid user id (assigned_to_user_id, assign_to, or agent)'
      );
    }
  }
  return errors;
}

function validateUpdateLead(body) {
  const errors = [];
  if (body.email !== undefined && (typeof body.email !== 'string' || !body.email.trim())) {
    errors.push('email must be a non-empty string');
  } else if (body.email && !EMAIL_REGEX.test(body.email.trim())) {
    errors.push('email must be a valid email address');
  }
  return errors;
}

function validateReassignLead(body) {
  const errors = [];
  const deptId = body.department_id ?? body.departmentId ?? body.department_id;
  if (deptId === undefined || deptId === null || deptId === '') {
    errors.push('department_id is required');
  } else if (!isValidId(deptId)) {
    errors.push('department_id must be a valid id');
  }
  if (
    body.assigned_to_user_id === undefined ||
    body.assigned_to_user_id === null ||
    body.assigned_to_user_id === ''
  ) {
    errors.push('assigned_to_user_id is required');
  } else if (!isValidId(body.assigned_to_user_id)) {
    errors.push('assigned_to_user_id must be a valid id');
  }
  return errors;
}

function validateSendBrochure(body) {
  const errors = [];
  const mailboxId = body.mailbox_id ?? body.mailboxId;
  if (body.subject === undefined || body.subject === null) {
    errors.push('subject is required');
  } else if (typeof body.subject !== 'string' || !String(body.subject).trim()) {
    errors.push('subject must be a non-empty string');
  }
  if (body.body === undefined || body.body === null) {
    errors.push('body is required');
  } else if (typeof body.body !== 'string') {
    errors.push('body must be a string');
  }
  if (mailboxId === undefined || mailboxId === null || mailboxId === '') {
    errors.push('mailbox_id is required (signed-in Outlook mailbox)');
  } else if (!isValidId(mailboxId)) {
    errors.push('mailbox_id must be a valid id');
  }
  if (
    body.brochure_ids !== undefined &&
    body.brochure_ids !== null &&
    !Array.isArray(body.brochure_ids)
  ) {
    errors.push('brochure_ids must be an array');
  }
  const formId = body.form_id ?? body.formId;
  if (formId !== undefined && formId !== null && formId !== '') {
    if (Array.isArray(formId)) {
      const nonEmpty = formId.filter((id) => id !== null && id !== undefined && id !== '');
      if (
        nonEmpty.length > 0 &&
        nonEmpty.some((id) => id !== null && id !== '' && !isValidId(id))
      ) {
        errors.push('form_id must contain valid ids only');
      }
    } else if (!isValidId(formId)) {
      errors.push('form_id must be a valid id or an array of valid ids when provided');
    }
  }
  const formationType = body.formation_type ?? body.formationType;
  if (formationType !== undefined && formationType !== null && String(formationType).trim() !== '') {
    const {
      isAllowedOrderFormFormationType,
      ALLOWED_ORDER_FORM_FORMATION_TYPES,
    } = require('../order-form-requests/formation-type.constants');
    if (!isAllowedOrderFormFormationType(formationType)) {
      errors.push(
        `formation_type must be one of: ${ALLOWED_ORDER_FORM_FORMATION_TYPES.join(', ')} when provided`
      );
    }
  }
  if (
    body.form_version !== undefined &&
    body.form_version !== null &&
    (typeof body.form_version !== 'string' || !String(body.form_version).trim())
  ) {
    errors.push('form_version must be a non-empty string when provided');
  }
  return errors;
}

function validateSendRelianceLetter(body) {
  const errors = [];
  const onboardingFormId = body.onboarding_form_id ?? body.onboardingFormId;
  const relianceLetterId = body.reliance_letter_id ?? body.relianceLetterId;
  const mailboxId = body.mailbox_id ?? body.mailboxId;

  if (onboardingFormId === undefined || onboardingFormId === null || onboardingFormId === '') {
    errors.push('onboarding_form_id is required');
  } else if (!isValidId(onboardingFormId)) {
    errors.push('onboarding_form_id must be a valid id');
  }
  if (body.subject !== undefined && body.subject !== null && typeof body.subject !== 'string') {
    errors.push('subject must be a string when provided');
  }
  if (body.body !== undefined && body.body !== null && typeof body.body !== 'string') {
    errors.push('body must be a string when provided');
  }
  if (mailboxId === undefined || mailboxId === null || mailboxId === '') {
    errors.push('mailbox_id is required (signed-in Outlook mailbox)');
  } else if (!isValidId(mailboxId)) {
    errors.push('mailbox_id must be a valid id');
  }
  if (
    relianceLetterId !== undefined &&
    relianceLetterId !== null &&
    relianceLetterId !== '' &&
    !isValidId(relianceLetterId)
  ) {
    errors.push('reliance_letter_id must be a valid id');
  }
  return errors;
}

function validateSendOrderForm(body) {
  const errors = [];
  if (body.subject === undefined || body.subject === null) {
    errors.push('subject is required');
  } else if (typeof body.subject !== 'string' || !String(body.subject).trim()) {
    errors.push('subject must be a non-empty string');
  }
  if (body.body === undefined || body.body === null) {
    errors.push('body is required');
  } else if (typeof body.body !== 'string') {
    errors.push('body must be a string');
  }
  if (body.form_id === undefined || body.form_id === null) {
    errors.push('form_id is required (array of order form ids)');
  } else if (!Array.isArray(body.form_id)) {
    errors.push('form_id must be an array');
  } else if (body.form_id.length === 0) {
    errors.push('form_id must contain at least one order form id');
  }
  if (body.mailbox_id === undefined || body.mailbox_id === null || body.mailbox_id === '') {
    errors.push('mailbox_id is required (signed-in Outlook mailbox)');
  } else if (!isValidId(body.mailbox_id)) {
    errors.push('mailbox_id must be a valid id');
  }
  return errors;
}

const ALLOWED_RATINGS = ['A', 'B', 'C', 'D'];

/** Valid values for enquiries.status (lead_status_enum). */
const ALLOWED_LEAD_STATUSES = [
  'New Lead',
  'Contacted',
  'Order Form Sent',
  'Order Form Received',
  'Onboarding Sent',
  'Onboarding Received',
  'Payment Received',
  'Converted',
  'Archived',
  'Lost Lead',
];

function validateUpdateLeadStatus(body) {
  const errors = [];
  if (body.status === undefined || body.status === null) {
    errors.push('status is required');
  } else if (typeof body.status !== 'string' || !body.status.trim()) {
    errors.push('status must be a non-empty string');
  } else {
    const s = body.status.trim();
    if (!ALLOWED_LEAD_STATUSES.includes(s)) {
      errors.push(`status must be one of: ${ALLOWED_LEAD_STATUSES.join(', ')}`);
    }
  }
  return errors;
}

function validateRateLead(body) {
  const errors = [];
  if (body.rating === undefined || body.rating === null || body.rating === '') {
    errors.push('rating is required');
  } else {
    const r = String(body.rating).trim().toUpperCase();
    if (!ALLOWED_RATINGS.includes(r)) {
      errors.push(`rating must be one of: ${ALLOWED_RATINGS.join(', ')}`);
    }
  }
  return errors;
}

function validateDoNotContact(body) {
  const errors = [];
  if (body.reason === undefined || body.reason === null) {
    errors.push('reason is required');
  } else if (typeof body.reason !== 'string' || !String(body.reason).trim()) {
    errors.push('reason must be a non-empty string');
  }
  if (body.confirm !== true) {
    errors.push('confirm must be true to apply Do not contact');
  }
  return errors;
}

function validateLeadLost(body) {
  const errors = [];
  if (body.lost_reason === undefined || body.lost_reason === null) {
    errors.push('lost_reason is required');
  } else if (typeof body.lost_reason !== 'string' || !String(body.lost_reason).trim()) {
    errors.push('lost_reason must be a non-empty string');
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    errors.push('note must be a string');
  }
  if (
    body.do_not_contact !== undefined &&
    body.do_not_contact !== null &&
    typeof body.do_not_contact !== 'boolean'
  ) {
    const v = body.do_not_contact;
    if (v !== 'true' && v !== 'false' && v !== true && v !== false) {
      errors.push('do_not_contact must be a boolean');
    }
  }
  return errors;
}

function parseBrochureIdsFromQuery(query = {}) {
  const raw =
    query.brochure_id ?? query.brochureId ?? query.brochure_ids ?? query.brochureIds;
  if (raw === undefined || raw === null || raw === '') return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  return list
    .map((id) => String(id).trim())
    .filter(Boolean)
    .map((id) => normalizeId(id))
    .filter((id) => isValidId(id));
}

function validateLeadBrochureEmailPreviewQuery() {
  return [];
}

function parseOrderFormIdsFromQuery(query = {}) {
  const raw = query.form_id ?? query.formId ?? query.form_ids ?? query.formIds;
  if (raw === undefined || raw === null || raw === '') return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  return list
    .map((id) => String(id).trim())
    .filter(Boolean)
    .map((id) => normalizeId(id))
    .filter((id) => isValidId(id));
}

function validateLeadOrderFormEmailPreviewQuery(query = {}) {
  const errors = [];
  const formIds = parseOrderFormIdsFromQuery(query);
  if (formIds.length === 0) {
    errors.push('At least one form_id is required (repeat form_id or comma-separated form_ids)');
  }
  return errors;
}

function validateLeadPaOnboardingEmailPreviewQuery(query = {}) {
  const errors = [];
  const onboardingFormId = query.onboarding_form_id ?? query.onboardingFormId;
  const relianceLetterId = query.reliance_letter_id ?? query.relianceLetterId;
  if (onboardingFormId === undefined || onboardingFormId === null || onboardingFormId === '') {
    errors.push('onboarding_form_id is required');
  } else if (!isValidId(onboardingFormId)) {
    errors.push('onboarding_form_id must be a valid id');
  }
  if (
    relianceLetterId !== undefined &&
    relianceLetterId !== null &&
    relianceLetterId !== '' &&
    !isValidId(relianceLetterId)
  ) {
    errors.push('reliance_letter_id must be a valid id when provided');
  }
  return errors;
}

module.exports = {
  validateCreateLead,
  validateUpdateLead,
  validateReassignLead,
  validateRateLead,
  validateUpdateLeadStatus,
  validateDoNotContact,
  validateLeadLost,
  validateSendBrochure,
  validateSendRelianceLetter,
  validateSendOrderForm,
  parseBrochureIdsFromQuery,
  validateLeadBrochureEmailPreviewQuery,
  parseOrderFormIdsFromQuery,
  validateLeadOrderFormEmailPreviewQuery,
  validateLeadPaOnboardingEmailPreviewQuery,
  ALLOWED_RATINGS,
  ALLOWED_LEAD_STATUSES,
};