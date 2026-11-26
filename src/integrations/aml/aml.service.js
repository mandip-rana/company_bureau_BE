const httpClient = require('../../shared/utils/httpClient');
const logger = require('../../infrastructure/logger/logger');
const { getAmlHqCredentials } = require('../../config/aml-hq-credentials');
const { normalizeAmlHqNumericId } = require('../../shared/utils/id.util.js');

let _token = null;
let _tokenExpiry = null;
let _tokenCredentialKey = '';

function credentialKey(cfg) {
  return `${cfg.username}\0${cfg.password}\0${cfg.twoFactorCode || ''}\0${cfg.apiUrl}`;
}

async function getAuthHeaders(accessToken) {
  const token = accessToken || (await getToken());
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function authenticate() {
  const cfg = getAmlHqCredentials();
  _tokenCredentialKey = credentialKey(cfg);
  const response = await httpClient.post(`${cfg.apiUrl}/user/authenticate`, {
    headers: { 'Content-Type': 'application/json' },
    body: {
      username: cfg.username,
      password: cfg.password,
      twoFactorCode: cfg.twoFactorCode,
    },
    timeout: cfg.timeout,
  });
  _token = response.token;
  _tokenExpiry = new Date(response.tokenExpiryDate);
  return response;
}

async function getToken() {
  const cfg = getAmlHqCredentials();
  const key = credentialKey(cfg);
  if (key !== _tokenCredentialKey) {
    _token = null;
    _tokenExpiry = null;
    _tokenCredentialKey = key;
  }
  if (_token && _tokenExpiry && _tokenExpiry.getTime() > Date.now() + 5 * 60 * 1000) return _token;
  await authenticate();
  return _token;
}

async function getReferenceData(accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/referencedata`, { headers: await getAuthHeaders(accessToken), timeout: c.timeout });
}
async function getJurisdictions(accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/referencedata/jurisdictions`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}

async function searchCompany(jurisdiction, name, number, register) {
  const c = getAmlHqCredentials();
  const params = new URLSearchParams({ Jurisdiction: jurisdiction });
  if (number) params.append('Number', number);
  else params.append('Name', name);
  if (register) params.append('Register', register);
  const response = await httpClient.get(`${c.apiUrl}/search/company?${params.toString()}`, {
    headers: await getAuthHeaders(),
    timeout: c.timeout,
  });
  return Array.isArray(response) ? response : [response];
}

/**
 * AML HQ duplicate check — only sends `number` when it is a real company number (never "undefined").
 */
async function checkForDuplicateClient({ jurisdiction, name, number }, accessToken) {
  const c = getAmlHqCredentials();
  const j = String(jurisdiction || '').trim();
  const q = new URLSearchParams();
  q.set('jurisdiction', j);
  const n = name != null ? String(name).trim() : '';
  if (n) q.set('name', n);
  const numRaw = number != null ? String(number).trim() : '';
  if (numRaw && numRaw.toLowerCase() !== 'undefined') q.set('number', numRaw);
  const url = `${c.apiUrl}/clients/checkforduplicateclient?${q.toString()}`;
  return httpClient.get(url, { headers: await getAuthHeaders(accessToken), timeout: c.timeout });
}

/**
 * AML HQ POST /clients — normalise id + accessToken (camelCase or PascalCase).
 */
function normalizeAmlClientResponse(raw) {
  if (raw == null || typeof raw !== 'object') return raw;
  const id = normalizeAmlHqNumericId(raw.id ?? raw.Id);
  const accessRaw = raw.accessToken ?? raw.AccessToken ?? raw.access_token;
  const riskLevelRaw = raw.riskLevel ?? raw.RiskLevel;
  const riskScoreRaw = raw.riskScore ?? raw.RiskScore;
  let riskScore = null;
  if (riskScoreRaw != null && riskScoreRaw !== '') {
    const n = Number(riskScoreRaw);
    if (Number.isFinite(n)) riskScore = n;
  }
  const riskLevel =
    riskLevelRaw != null && String(riskLevelRaw).trim() !== ''
      ? String(riskLevelRaw).trim()
      : null;
  return {
    ...raw,
    id,
    accessToken: accessRaw != null && String(accessRaw).trim() !== '' ? String(accessRaw).trim() : null,
    riskLevel,
    riskScore,
  };
}

/**
 * AML HQ POST /assessments/{id}/complete — riskLevel + clientId for CRM risk sync.
 */
function normalizeAssessmentCompleteResponse(raw) {
  if (raw == null || typeof raw !== 'object') return raw;
  const id = normalizeAmlHqNumericId(raw.id ?? raw.Id);
  const clientId = normalizeAmlHqNumericId(raw.clientId ?? raw.ClientId);
  const riskLevelRaw = raw.riskLevel ?? raw.RiskLevel;
  const riskScoreRaw = raw.riskScore ?? raw.RiskScore;
  let riskScore = null;
  if (riskScoreRaw != null && riskScoreRaw !== '') {
    const n = Number(riskScoreRaw);
    if (Number.isFinite(n)) riskScore = n;
  }
  const riskLevel =
    riskLevelRaw != null && String(riskLevelRaw).trim() !== ''
      ? String(riskLevelRaw).trim()
      : null;
  return {
    ...raw,
    id,
    clientId,
    riskLevel,
    riskScore,
    status: raw.status ?? raw.Status ?? null,
  };
}

function amlHqClientPathId(id) {
  const n = normalizeAmlHqNumericId(id);
  if (!n) {
    const err = new Error('Invalid AML HQ client id');
    err.statusCode = 400;
    throw err;
  }
  return n;
}

async function createClient(body, accessToken) {
  const c = getAmlHqCredentials();
  const raw = await httpClient.post(`${c.apiUrl}/clients`, {
    headers: await getAuthHeaders(accessToken),
    body,
    timeout: c.timeout,
  });
  return normalizeAmlClientResponse(raw);
}
async function getClient(id, accessToken) {
  const c = getAmlHqCredentials();
  const cid = amlHqClientPathId(id);
  const raw = await httpClient.get(`${c.apiUrl}/clients/${cid}`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
  return normalizeAmlClientResponse(raw);
}
async function updateClient(id, body, accessToken) {
  const c = getAmlHqCredentials();
  const cid = amlHqClientPathId(id);
  const raw = await httpClient.put(`${c.apiUrl}/clients/${cid}`, {
    headers: await getAuthHeaders(accessToken),
    body,
    timeout: c.timeout,
  });
  return normalizeAmlClientResponse(raw);
}

function normalizeAmlPartyResponse(raw) {
  if (raw == null || typeof raw !== 'object') return raw;
  const id = normalizeAmlHqNumericId(raw.id ?? raw.Id);
  return { ...raw, id };
}

async function createClientParty(clientId, body, accessToken) {
  const c = getAmlHqCredentials();
  const cid = amlHqClientPathId(clientId);
  const raw = await httpClient.post(`${c.apiUrl}/clients/${cid}/parties`, {
    headers: await getAuthHeaders(accessToken),
    body,
    timeout: c.timeout,
  });
  return normalizeAmlPartyResponse(raw);
}
async function getClientParty(clientId, partyId, accessToken) {
  const c = getAmlHqCredentials();
  const cid = amlHqClientPathId(clientId);
  return httpClient.get(`${c.apiUrl}/clients/${cid}/parties/${partyId}`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}
async function updateClientParty(clientId, partyId, body, accessToken) {
  const c = getAmlHqCredentials();
  const cid = amlHqClientPathId(clientId);
  return httpClient.put(`${c.apiUrl}/clients/${cid}/parties/${partyId}`, {
    headers: await getAuthHeaders(accessToken),
    body,
    timeout: c.timeout,
  });
}

async function createIdvSession(body, accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.post(`${c.apiUrl}/idvsessions`, { headers: await getAuthHeaders(accessToken), body, timeout: c.timeout });
}
async function getIdvSession(id, accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/idvsessions/${id}`, { headers: await getAuthHeaders(accessToken), timeout: c.timeout });
}
function getSessionUrl(sessionId, accessToken) {
  const c = getAmlHqCredentials();
  return `${c.webUrl}/idv/${sessionId}/${accessToken}`;
}

/** Public web URL for client to open an assessment / questionnaire (external template). */
function getAssessmentClientUrl(assessmentId, accessToken) {
  const c = getAmlHqCredentials();
  const base = String(c.webUrl || '').replace(/\/+$/, '');
  return `${base}/assessments/${assessmentId}/${accessToken}`;
}
async function completeIdvSession(id, result, resultComment, accessToken) {
  const c = getAmlHqCredentials();
  const params = new URLSearchParams({ result });
  if (resultComment) params.append('resultComment', resultComment);
  return httpClient.post(`${c.apiUrl}/idvsessions/${id}/complete?${params.toString()}`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}
async function getCertificate(id, options, accessToken) {
  const c = getAmlHqCredentials();
  const params = new URLSearchParams();
  if (options?.generateVanillaCertificate !== undefined)
    params.append('generateVanillaCertificate', options.generateVanillaCertificate);
  if (options?.clientPartyId) params.append('clientPartyId', options.clientPartyId);
  const q = params.toString() ? `?${params.toString()}` : '';
  return httpClient.get(`${c.apiUrl}/idvsessions/${id}/certificate${q}`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}
async function cancelIdvSession(id, accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.post(`${c.apiUrl}/idvsessions/${id}/cancel`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}

async function getSystemTemplates(accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/assessments/templates/system`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}

/**
 * AML HQ may return camelCase or PascalCase for POST /assessments. Normalise so callers always get id + accessToken.
 */
function normalizeAssessmentCreateResponse(raw) {
  if (raw == null || typeof raw !== 'object') return raw;
  const idRaw = raw.id != null ? raw.id : raw.Id;
  const accessRaw =
    raw.accessToken != null && raw.accessToken !== ''
      ? raw.accessToken
      : raw.AccessToken != null && raw.AccessToken !== ''
        ? raw.AccessToken
        : raw.access_token;
  const status = raw.status ?? raw.Status ?? 'inprogress';
  const numId = idRaw != null ? Number(idRaw) : NaN;
  return {
    ...raw,
    id: Number.isFinite(numId) ? numId : idRaw,
    accessToken: accessRaw != null ? String(accessRaw) : null,
    status,
  };
}

async function createAssignment(body, accessToken) {
  const c = getAmlHqCredentials();
  const raw = await httpClient.post(`${c.apiUrl}/assessments`, {
    headers: await getAuthHeaders(accessToken),
    body,
    timeout: c.timeout,
  });
  return normalizeAssessmentCreateResponse(raw);
}

async function completeAssessment(assessmentId, accessToken) {
  const c = getAmlHqCredentials();
  const aid = normalizeAmlHqNumericId(assessmentId);
  if (!aid) {
    const err = new Error('completeAssessment: invalid AML HQ assessment id');
    err.statusCode = 400;
    throw err;
  }
  const raw = await httpClient.post(`${c.apiUrl}/assessments/${aid}/complete`, {
    headers: await getAuthHeaders(accessToken),
    body: {},
    timeout: c.timeout,
  });
  return normalizeAssessmentCompleteResponse(raw);
}

/** Client-facing step: POST /assessments/{id}/{assessmentAccessToken}/submit */
async function submitAssessmentClientStep(assessmentId, assessmentAccessToken, body) {
  const c = getAmlHqCredentials();
  const aid = normalizeAmlHqNumericId(assessmentId);
  if (!aid) throw new Error('submitAssessmentClientStep: invalid AML HQ assessment id');
  const token = String(assessmentAccessToken || '').trim();
  if (!token) throw new Error('submitAssessmentClientStep: missing assessment access token');
  return httpClient.post(`${c.apiUrl}/assessments/${aid}/${token}/submit`, {
    headers: await getAuthHeaders(),
    body: body || {},
    timeout: c.timeout,
  });
}

/** Staff API: PUT /assessments/{id}/answers */
async function putAssessmentAnswers(assessmentId, body) {
  const c = getAmlHqCredentials();
  const aid = normalizeAmlHqNumericId(assessmentId);
  if (!aid) throw new Error('putAssessmentAnswers: invalid AML HQ assessment id');
  return httpClient.put(`${c.apiUrl}/assessments/${aid}/answers`, {
    headers: await getAuthHeaders(),
    body: body || {},
    timeout: c.timeout,
  });
}

/** Published templates (AML HQ UI uses ?isPublished=true). */
async function getPublishedAssessmentTemplates(accessToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/assessments/templates?isPublished=true`, {
    headers: await getAuthHeaders(accessToken),
    timeout: c.timeout,
  });
}
async function getAssignment(id, accessToken, userAmlToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/assessments/${id}/${accessToken}`, {
    headers: await getAuthHeaders(userAmlToken),
    timeout: c.timeout,
  });
}
async function getAssessmentQuestions(id, accessToken, userAmlToken) {
  const c = getAmlHqCredentials();
  return httpClient.get(`${c.apiUrl}/assessments/${id}/${accessToken}/questions`, {
    headers: await getAuthHeaders(userAmlToken),
    timeout: c.timeout,
  });
}

async function processWebhook(webhookData) {
  logger.info('AML webhook', { eventType: webhookData.EventType, data: webhookData });
  return { processed: true, eventType: webhookData.EventType, timestamp: new Date().toISOString() };
}

module.exports = {
  authenticate,
  getAuthHeaders,
  getReferenceData,
  getJurisdictions,
  searchCompany,
  checkForDuplicateClient,
  createClient,
  getClient,
  updateClient,
  createClientParty,
  getClientParty,
  updateClientParty,
  createIdvSession,
  getIdvSession,
  getSessionUrl,
  getAssessmentClientUrl,
  normalizeAssessmentCreateResponse,
  normalizeAssessmentCompleteResponse,
  normalizeAmlClientResponse,
  completeIdvSession,
  getCertificate,
  cancelIdvSession,
  getSystemTemplates,
  createAssignment,
  completeAssessment,
  submitAssessmentClientStep,
  putAssessmentAnswers,
  getPublishedAssessmentTemplates,
  getAssignment,
  getAssessmentQuestions,
  processWebhook,
};