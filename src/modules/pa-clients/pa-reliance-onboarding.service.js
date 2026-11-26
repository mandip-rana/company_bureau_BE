const crypto = require('crypto');
const { requireId, normalizeId } = require('../../shared/utils/id.util');
const brochureFileRepo = require('../../database/repositories/brochure-file.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const clientRepo = require('../../database/repositories/client.repository');
const orderFormRequestRepo = require('../../database/repositories/order-form-request.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const sentRelianceLetterRepo = require('../../database/repositories/sent-reliance-letter.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const { appendTokenToLink } = require('../order-form-requests/order-form-request.service');
const {
  buildPaOnboardingEmailPreview,
  buildPaOnboardingEmailSubject,
  buildPaOnboardingEmailHtml,
  mergePaOnboardingDocumentLinksIntoBody,
} = require('../leads/lead-pa-onboarding-email.builder');

const ONBOARDING_BROCHURE_FOLDER = 'onboarding';
const PREVIEW_TOKEN = 'preview-token-not-valid-for-submit';

function generateOnboardingToken() {
  return crypto.randomBytes(24).toString('hex');
}

async function resolveOnboardingBrochureFiles(client, { onboardingFormId, relianceLetterId }) {
  let onboardingForm = null;
  let relianceLetter = null;

  if (onboardingFormId) {
    onboardingForm = await brochureFileRepo.findById(client, onboardingFormId);
    if (!onboardingForm || onboardingForm.folder !== ONBOARDING_BROCHURE_FOLDER) {
      const err = new Error('Invalid onboarding_form_id (must be an onboarding folder file)');
      err.statusCode = 400;
      throw err;
    }
    if (!onboardingForm.fileUrl || !String(onboardingForm.fileUrl).trim()) {
      const err = new Error('Onboarding application form has no link URL configured');
      err.statusCode = 400;
      throw err;
    }
  }

  if (relianceLetterId) {
    relianceLetter = await brochureFileRepo.findById(client, relianceLetterId);
    if (!relianceLetter || relianceLetter.folder !== ONBOARDING_BROCHURE_FOLDER) {
      const err = new Error('Invalid reliance_letter_id (must be an onboarding folder file)');
      err.statusCode = 400;
      throw err;
    }
  }

  if (onboardingFormId && relianceLetterId && onboardingFormId === relianceLetterId) {
    const err = new Error('onboarding_form_id and reliance_letter_id must be different files');
    err.statusCode = 400;
    throw err;
  }

  return { onboardingForm, relianceLetter };
}

function tokenizedApplicationUrl(onboardingForm, token) {
  if (!onboardingForm?.fileUrl) return null;
  return appendTokenToLink(onboardingForm.fileUrl, token);
}

async function createOnboardingFormTokenRequest(
  client,
  { lead, paClient, mailboxId, userId, subject, body, formVersion = 'v1' }
) {
  const token = generateOnboardingToken();
  await orderFormRequestRepo.expireActiveOnboardingByLead(client, lead.id);

  const requestRow = await orderFormRequestRepo.create(client, {
    leadId: lead.id,
    email: (lead.email || '').trim(),
    formationType: 'company',
    token,
    expiresAt: null,
    mailboxId,
    subject: String(subject || '').trim(),
    body: String(body || '').trim(),
    createdByUserId: userId,
    formVersion,
    paClientId: paClient?.id ?? null,
    requestType: 'onboarding_form',
    source: 'crm',
  });

  return { token, requestRow };
}

async function syncPaClientDocumentsAfterOnboardingSend(
  client,
  { paClientId, orderFormRequestId, sentRelianceLetterId, relianceLetterIncluded, lead, latestSentReliance }
) {
  if (!paClientId) return;

  await paClientDocumentRepo.upsertForPaClient(client, paClientId, 'onboarding_form', {
    status: 'pending',
    orderFormRequestId,
  });

  if (relianceLetterIncluded) {
    await upsertRelianceLetterPaClientDocument(client, paClientId, {
      lead,
      latestSentReliance,
      sentRelianceLetterId,
      relianceIncluded: true,
    });
  }
}

function leadIndicatesRelianceLetterIncluded(lead, latestSentReliance) {
  if (latestSentReliance?.relianceLetterId) return true;
  if (lead?.isRelianceLetter === true) return true;
  return false;
}

/** Enquiry / CRM flags when brochure id was stripped from sent_reliance_letter audit row. */
async function resolveRelianceLetterIncludedForLead(client, lead, latestSentReliance) {
  if (leadIndicatesRelianceLetterIncluded(lead, latestSentReliance)) return true;
  if (lead?.enquiryId != null) {
    const enquiry = await enquiryRepo.findById(client, lead.enquiryId);
    if (enquiry?.isRelianceLetter === true) return true;
  }
  const crmClientId = lead?.clientId ?? lead?.client_id ?? null;
  if (crmClientId) {
    const crmClient = await clientRepo.findById(client, crmClientId);
    if (crmClient?.isRelianceLetter === true) return true;
  }
  return false;
}

/**
 * Create or update pending reliance letter row for PA portal (same outcome as resend send-reliance-letter).
 * Does not require sent_reliance_letter.reliance_letter_id when enquiry is marked reliance.
 */
async function upsertRelianceLetterPaClientDocument(
  client,
  paClientId,
  { lead, latestSentReliance, sentRelianceLetterId, relianceIncluded } = {}
) {
  const pid = requireId(paClientId, 'pa_client_id');
  const included =
    relianceIncluded === true ||
    (await resolveRelianceLetterIncludedForLead(client, lead, latestSentReliance));
  if (!included) return null;

  const existing = await paClientDocumentRepo.findByPaClientAndType(client, pid, 'reliance_letter');
  const sentId =
    sentRelianceLetterId ??
    latestSentReliance?.id ??
    existing?.sentRelianceLetterId ??
    null;

  return paClientDocumentRepo.upsertForPaClient(client, pid, 'reliance_letter', {
    status: existing?.status ?? 'pending',
    sentRelianceLetterId: sentId,
  });
}

/**
 * Align pa_client_documents with lead onboarding / reliance send history.
 * Used when portal login is first sent (pa_client created after send-reliance-letter)
 * and when the PA portal loads overview/profile (repair missing reliance rows).
 */
function decodeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');
}

function extractAnchorHrefsFromHtml(html) {
  const hrefs = [];
  const re = /<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match;
  while ((match = re.exec(String(html || ''))) !== null) {
    const raw = match[2] || match[3] || match[4] || '';
    const href = decodeHtmlAttr(raw).trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:')) continue;
    hrefs.push(href);
  }
  return hrefs;
}

function classifyPaOnboardingEmailLinks(hrefs) {
  let onboardingFormUrl = null;
  let relianceLetterUrl = null;

  for (const href of hrefs) {
    if (/[?&]token=/i.test(href)) {
      onboardingFormUrl = href;
      continue;
    }
    if (/\.pdf(\?|#|$)/i.test(href) || /reliance/i.test(href)) {
      relianceLetterUrl = href;
    }
  }

  if (!relianceLetterUrl && hrefs.length >= 2) {
    const nonToken = hrefs.filter((h) => !/[?&]token=/i.test(h));
    if (nonToken.length) {
      relianceLetterUrl = nonToken[nonToken.length - 1];
    }
  }

  return { onboardingFormUrl, relianceLetterUrl };
}

function pickOnboardingApplicationBrochure(files) {
  if (!Array.isArray(files) || !files.length) return null;
  return (
    files.find((f) => /new client application|application form|onboarding/i.test(f.fileName || '')) ||
    files.find((f) => f.fileUrl && !/reliance/i.test(f.fileName || '')) ||
    files[0]
  );
}

function pickRelianceLetterBrochure(files) {
  if (!Array.isArray(files) || !files.length) return null;
  return files.find((f) => /reliance/i.test(f.fileName || '')) || null;
}

function buildLeadIdCandidates(lead) {
  const ids = [];
  if (lead?.id) ids.push(normalizeId(lead.id));
  if (lead?.enquiryId && !ids.includes(normalizeId(lead.enquiryId))) {
    ids.push(normalizeId(lead.enquiryId));
  }
  return ids;
}

async function findLatestOnboardingRequestForPaPortal(client, { paClientId, lead, email }) {
  const pid = paClientId ? requireId(paClientId, 'pa_client_id') : null;
  const leadCandidates = lead ? buildLeadIdCandidates(lead) : [];

  if (pid) {
    const byPaClient = await orderFormRequestRepo.findLatestOnboardingByPaClientId(client, pid);
    if (byPaClient) return byPaClient;
  }

  if (leadCandidates.length) {
    const byLead = await orderFormRequestRepo.findLatestOnboardingByLeadIds(client, leadCandidates);
    if (byLead) return byLead;
  }

  if (email) {
    const byEmail = await orderFormRequestRepo.findLatestOnboardingByRequestEmail(client, email);
    if (byEmail) return byEmail;
  }

  return null;
}

async function resolvePaPortalDocumentEmailLinks(client, options = {}) {
  const { paClientId, leadId, lead: leadRow, email } = options;

  let lead = leadRow;
  if (!lead && leadId) {
    lead = await leadRepo.findByIdWithEnquiryAndClient(client, requireId(leadId, 'lead_id'));
  }

  const leadCandidates = lead ? buildLeadIdCandidates(lead) : leadId ? [requireId(leadId, 'lead_id')] : [];

  const sentRows =
    leadCandidates.length > 0
      ? await sentRelianceLetterRepo.listByLeadIdCandidates(client, leadCandidates)
      : [];
  const latestSent = sentRows.length ? sentRows[0] : null;

  let onboardingFormUrl = null;
  let relianceLetterUrl = null;

  for (const sent of sentRows) {
    if (!sent?.body) continue;
    const hrefs = extractAnchorHrefsFromHtml(sent.body);
    const fromBody = classifyPaOnboardingEmailLinks(hrefs);
    if (!onboardingFormUrl && fromBody.onboardingFormUrl) onboardingFormUrl = fromBody.onboardingFormUrl;
    if (!relianceLetterUrl && fromBody.relianceLetterUrl) relianceLetterUrl = fromBody.relianceLetterUrl;
    if (onboardingFormUrl && relianceLetterUrl) break;
  }

  const onboardingRequest = await findLatestOnboardingRequestForPaPortal(client, {
    paClientId,
    lead,
    email,
  });

  const brochureIdSet = new Set();
  if (latestSent?.onboardingFormId) brochureIdSet.add(latestSent.onboardingFormId);
  if (latestSent?.relianceLetterId) brochureIdSet.add(latestSent.relianceLetterId);
  for (const sent of sentRows) {
    if (sent.onboardingFormId) brochureIdSet.add(sent.onboardingFormId);
    if (sent.relianceLetterId) brochureIdSet.add(sent.relianceLetterId);
  }

  let onboardingFolderFiles = [];
  if (!onboardingFormUrl || !relianceLetterUrl) {
    onboardingFolderFiles = await brochureFileRepo.listByFolder(client, ONBOARDING_BROCHURE_FOLDER);
    for (const f of onboardingFolderFiles) {
      if (f.id) brochureIdSet.add(f.id);
    }
  }

  const brochureById = new Map();
  if (brochureIdSet.size > 0) {
    const brochures = await brochureFileRepo.findByIds(client, [...brochureIdSet]);
    for (const b of brochures) {
      brochureById.set(normalizeId(b.id), b);
    }
  }

  if (!onboardingFormUrl) {
    const onboardingFormId = latestSent?.onboardingFormId ?? null;
    const onboardingForm = onboardingFormId
      ? brochureById.get(normalizeId(onboardingFormId))
      : pickOnboardingApplicationBrochure(onboardingFolderFiles);
    if (onboardingRequest?.token && onboardingForm?.fileUrl) {
      onboardingFormUrl = tokenizedApplicationUrl(onboardingForm, onboardingRequest.token);
    }
  }

  if (!relianceLetterUrl) {
    const relianceIncluded =
      lead &&
      (await resolveRelianceLetterIncludedForLead(client, lead, latestSent));
    if (relianceIncluded) {
      const relianceLetterId = latestSent?.relianceLetterId ?? null;
      const relianceLetter = relianceLetterId
        ? brochureById.get(normalizeId(relianceLetterId))
        : pickRelianceLetterBrochure(onboardingFolderFiles);
      if (relianceLetter?.fileUrl) {
        relianceLetterUrl = relianceLetter.fileUrl;
      }
    }
  }

  return {
    onboardingFormUrl,
    relianceLetterUrl,
    latestSent,
    onboardingRequest,
  };
}

async function ensurePaClientPortalDocumentsFromLeadHistory(
  client,
  { paClientId, leadId, lead: leadRow, linkedOnboardingCount, email }
) {
  const pid = requireId(paClientId, 'pa_client_id');
  const lid = requireId(leadId, 'lead_id');

  let lead = leadRow;
  if (!lead) {
    lead = await leadRepo.findByIdWithEnquiryAndClient(client, lid);
  }

  const latestOnboardingRequest = await findLatestOnboardingRequestForPaPortal(client, {
    paClientId: pid,
    lead,
    email,
  });
  const latestOnboardingSubmission = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(
    client,
    lid
  );
  const sentRows = await sentRelianceLetterRepo.listByLeadIdCandidates(
    client,
    buildLeadIdCandidates(lead)
  );
  const latestSentReliance = sentRows.length ? sentRows[0] : null;

  const hasSubmittedOnboarding =
    Number(linkedOnboardingCount) > 0 || Boolean(latestOnboardingSubmission);

  const existingOnboarding = await paClientDocumentRepo.findByPaClientAndType(
    client,
    pid,
    'onboarding_form'
  );

  const preservedReviewStatuses = new Set(['approved', 'rejected', 'under_review']);
  const existingStatus = existingOnboarding?.status ?? null;

  const onboardingFields = {
    orderFormRequestId:
      latestOnboardingRequest?.id ??
      latestOnboardingSubmission?.orderFormRequestId ??
      existingOnboarding?.orderFormRequestId ??
      null,
    orderFormSubmissionId: latestOnboardingSubmission?.id ?? null,
    sentRelianceLetterId: latestSentReliance?.id ?? existingOnboarding?.sentRelianceLetterId ?? null,
  };

  if (existingStatus && preservedReviewStatuses.has(existingStatus)) {
    onboardingFields.status = existingStatus;
  } else if (hasSubmittedOnboarding) {
    onboardingFields.status = 'submitted';
    onboardingFields.submittedAt =
      latestOnboardingSubmission?.createdAt ?? existingOnboarding?.submittedAt ?? new Date();
  } else if (!existingOnboarding) {
    onboardingFields.status = 'pending';
  } else if (existingStatus === 'pending') {
    onboardingFields.status = 'pending';
  } else {
    onboardingFields.status = existingStatus;
  }

  await paClientDocumentRepo.upsertForPaClient(client, pid, 'onboarding_form', onboardingFields);

  await upsertRelianceLetterPaClientDocument(client, pid, {
    lead,
    latestSentReliance,
  });
}

function buildEmailForSend({
  lead,
  onboardingForm,
  relianceLetter,
  token,
  subjectOverride,
  bodyOverride,
}) {
  const tokenizedUrl = tokenizedApplicationUrl(onboardingForm, token);
  const hasRelianceLetter = Boolean(relianceLetter?.fileUrl);
  const subject =
    subjectOverride && String(subjectOverride).trim()
      ? String(subjectOverride).trim()
      : buildPaOnboardingEmailSubject({ hasRelianceLetter });

  const body =
    bodyOverride && String(bodyOverride).trim()
      ? mergePaOnboardingDocumentLinksIntoBody(String(bodyOverride).trim(), {
          onboardingForm,
          relianceLetter,
          tokenizedApplicationUrl: tokenizedUrl,
        })
      : buildPaOnboardingEmailHtml({
          lead,
          onboardingForm,
          relianceLetter,
          tokenizedApplicationUrl: tokenizedUrl,
        });

  return { subject, body, tokenizedApplicationUrl: tokenizedUrl };
}

function buildPreviewPayload({ lead, onboardingForm, relianceLetter, previewToken = PREVIEW_TOKEN }) {
  const tokenizedUrl = tokenizedApplicationUrl(onboardingForm, previewToken);
  const preview = buildPaOnboardingEmailPreview({
    lead,
    onboardingForm,
    relianceLetter,
    tokenizedApplicationUrl: tokenizedUrl,
  });

  return {
    ...preview,
    to: lead.email || null,
    onboarding_form: onboardingForm
      ? {
          id: onboardingForm.id,
          file_name: onboardingForm.fileName,
          file_url: onboardingForm.fileUrl,
          tokenized_url: tokenizedUrl,
        }
      : null,
    reliance_letter: relianceLetter
      ? {
          id: relianceLetter.id,
          file_name: relianceLetter.fileName,
          file_url: relianceLetter.fileUrl,
        }
      : null,
    preview_token_note:
      'Application form link uses a preview token. A unique token is generated when the email is sent.',
  };
}

/**
 * Resolve PA portal document links matching the PA onboarding email (tokenised form + reliance PDF).
 * Only fills links when pa_client_documents.file_url is empty (uploaded files keep their URL).
 */
async function enrichPaClientDocumentsWithEmailLinks(client, documents, options = {}) {
  if (!Array.isArray(documents) || documents.length === 0) return documents;

  const needsOnboardingLink = documents.some(
    (d) => d.documentType === 'onboarding_form' && !String(d.fileUrl || '').trim()
  );
  const needsRelianceLink = documents.some(
    (d) => d.documentType === 'reliance_letter' && !String(d.fileUrl || '').trim()
  );
  if (!needsOnboardingLink && !needsRelianceLink) return documents;

  const links = await resolvePaPortalDocumentEmailLinks(client, options);

  return documents.map((doc) => {
    if (String(doc.fileUrl || '').trim()) return doc;

    let portalLinkUrl = null;
    if (doc.documentType === 'onboarding_form' && links.onboardingFormUrl) {
      portalLinkUrl = links.onboardingFormUrl;
    }
    if (doc.documentType === 'reliance_letter' && links.relianceLetterUrl) {
      portalLinkUrl = links.relianceLetterUrl;
    }

    if (!portalLinkUrl) return doc;
    return { ...doc, portalLinkUrl };
  });
}

module.exports = {
  ONBOARDING_BROCHURE_FOLDER,
  PREVIEW_TOKEN,
  generateOnboardingToken,
  resolveOnboardingBrochureFiles,
  tokenizedApplicationUrl,
  createOnboardingFormTokenRequest,
  syncPaClientDocumentsAfterOnboardingSend,
  ensurePaClientPortalDocumentsFromLeadHistory,
  upsertRelianceLetterPaClientDocument,
  resolveRelianceLetterIncludedForLead,
  leadIndicatesRelianceLetterIncluded,
  buildEmailForSend,
  buildPreviewPayload,
  enrichPaClientDocumentsWithEmailLinks,
  resolvePaPortalDocumentEmailLinks,
};
