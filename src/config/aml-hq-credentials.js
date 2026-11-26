/**
 * AML HQ credentials and endpoints — single source for:
 * - Automatic AML (order-form submit, manual client create → queue or inline sync)
 * - Manual AML (POST /api/v1/clients/:id/aml/sync, .../aml/manual-process)
 *
 * .env: AML_USERNAME, AML_PASSWORD (optional AML_TWO_FACTOR_CODE, AML_API_URL, AML_WEB_URL, AML_TIMEOUT)
 *
 * Client questionnaire (external assessment after IDV), optional:
 * - AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID — e.g. 1000009 ("Client Questionaire"); falls back to AML_ASSESSMENT_TEMPLATE_ID;
 *   if still unset and AML_API_URL contains apitest.amlhq.com, defaults to 1000009 (system "Client Questionaire" external template)
 * - AML_CLIENT_QUESTIONNAIRE_NAME — display name for createAssignment (default Client Questionaire)
 * - AML_CLIENT_QUESTIONNAIRE_TYPE — assessmentType (default client_risk_assessment)
 * - AML_SEND_CLIENT_QUESTIONNAIRE_EMAIL=true — email link via SES (requires SES_FROM_EMAIL + AWS creds)
 * - AML_CLIENT_QUESTIONNAIRE_EMAIL_SUBJECT — optional override
 * - AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID_ONGOING — optional separate AML HQ template for business_relationship / ongoing orders
 * - AML_CLIENT_QUESTIONNAIRE_NAME_ONGOING, AML_CLIENT_QUESTIONNAIRE_TYPE_ONGOING — optional overrides when ongoing template is used
 *
 * Auto post-submit sync is on by default; set AML_POST_SUBMIT_SYNC_ENABLED=false to disable
 * only the automatic triggers (manual APIs still work).
 */

function str(v) {
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

function getAmlHqCredentials() {
  const username = str(process.env.AML_USERNAME);
  const password = str(process.env.AML_PASSWORD);
  const twoFactorRaw = str(process.env.AML_TWO_FACTOR_CODE);
  const apiUrl = str(process.env.AML_API_URL) || 'https://apitest.amlhq.com';
  const webUrl = str(process.env.AML_WEB_URL) || 'https://web.amlhq.com';
  const parsedTimeout = parseInt(process.env.AML_TIMEOUT || '30000', 10);
  const timeout = Number.isFinite(parsedTimeout) && parsedTimeout >= 1000 ? parsedTimeout : 30000;
  return {
    username,
    password,
    twoFactorCode: twoFactorRaw || undefined,
    apiUrl,
    webUrl,
    timeout,
  };
}

function hasAmlHqCredentials() {
  const c = getAmlHqCredentials();
  return Boolean(c.username && c.password);
}

/** When false, skip scheduleEnsureAmlProfile after submit / manual client create only. */
function isAmlAutomaticSyncEnabled() {
  const v = process.env.AML_POST_SUBMIT_SYNC_ENABLED;
  if (v === undefined || str(v) === '') return true;
  return !['false', '0', 'no', 'off'].includes(str(v).toLowerCase());
}

function parsePositiveIntEnv(key) {
  const n = parseInt(process.env[key] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** AML HQ system template "Client Questionaire" (external), id 1000009 on apitest — used only when no env template is set. */
const APITEST_DEFAULT_CLIENT_QUESTIONNAIRE_TEMPLATE_ID = 1000009;

/**
 * Template used for post-IDV client questionnaire (AML HQ external assessment).
 * Prefer AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID; else legacy AML_ASSESSMENT_TEMPLATE_ID;
 * else apitest host default 1000009 so POST /assessments works without extra env in dev/test.
 */
function resolveClientQuestionnaireTemplateId() {
  const q = parsePositiveIntEnv('AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID');
  if (q > 0) return q;
  const legacy = parsePositiveIntEnv('AML_ASSESSMENT_TEMPLATE_ID');
  if (legacy > 0) return legacy;
  const apiUrl = str(process.env.AML_API_URL) || 'https://apitest.amlhq.com';
  if (apiUrl.includes('apitest.amlhq.com')) return APITEST_DEFAULT_CLIENT_QUESTIONNAIRE_TEMPLATE_ID;
  return 0;
}

function isClientQuestionnaireTemplateConfigured() {
  if (resolveClientQuestionnaireTemplateId() > 0) return true;
  return parsePositiveIntEnv('AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID_ONGOING') > 0;
}

function getClientQuestionnaireAssessmentConfig() {
  const templateId = resolveClientQuestionnaireTemplateId();
  const name =
    str(process.env.AML_CLIENT_QUESTIONNAIRE_NAME) ||
    str(process.env.AML_ASSESSMENT_NAME) ||
    'Client Questionaire';
  const assessmentType =
    str(process.env.AML_CLIENT_QUESTIONNAIRE_TYPE) ||
    str(process.env.AML_ASSESSMENT_TYPE) ||
    'client_risk_assessment';
  return { templateId, name, assessmentType, configured: templateId > 0 };
}

/** Pick questionnaire template: ongoing/business_relationship when order has ongoing services or profile engagement says so. */
function getClientQuestionnaireAssessmentConfigForEngagement(engagementType, orderContext = {}) {
  const base = getClientQuestionnaireAssessmentConfig();
  const ongoing =
    orderContext.hasOngoingOrderServices === true ||
    String(engagementType || '').toLowerCase() === 'business_relationship';
  const ongoingTid = parsePositiveIntEnv('AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID_ONGOING');
  if (ongoing && ongoingTid > 0) {
    return {
      templateId: ongoingTid,
      name:
        str(process.env.AML_CLIENT_QUESTIONNAIRE_NAME_ONGOING) ||
        str(process.env.AML_CLIENT_QUESTIONNAIRE_NAME) ||
        base.name,
      assessmentType: str(process.env.AML_CLIENT_QUESTIONNAIRE_TYPE_ONGOING) || base.assessmentType,
      configured: true,
    };
  }
  if (base.templateId > 0) {
    return { ...base, configured: true };
  }
  // Only AML_CLIENT_QUESTIONNAIRE_TEMPLATE_ID_ONGOING set: still create assessments (matches isClientQuestionnaireTemplateConfigured).
  if (ongoingTid > 0) {
    return {
      templateId: ongoingTid,
      name:
        str(process.env.AML_CLIENT_QUESTIONNAIRE_NAME_ONGOING) ||
        str(process.env.AML_CLIENT_QUESTIONNAIRE_NAME) ||
        'Client Questionaire',
      assessmentType:
        str(process.env.AML_CLIENT_QUESTIONNAIRE_TYPE_ONGOING) ||
        str(process.env.AML_CLIENT_QUESTIONNAIRE_TYPE) ||
        'client_risk_assessment',
      configured: true,
    };
  }
  return base;
}

module.exports = {
  getAmlHqCredentials,
  hasAmlHqCredentials,
  isAmlAutomaticSyncEnabled,
  resolveClientQuestionnaireTemplateId,
  isClientQuestionnaireTemplateConfigured,
  getClientQuestionnaireAssessmentConfig,
  getClientQuestionnaireAssessmentConfigForEngagement,
};
