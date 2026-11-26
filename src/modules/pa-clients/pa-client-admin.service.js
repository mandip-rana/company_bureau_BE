const { pool } = require('../../config/database');
const { requireId } = require('../../shared/utils/id.util');
const { normalizeEmailForClientDedupe } = require('../clients/client-aml-identity.helper');
const { generateClientCode } = require('../leads/client-code.generator');
const { generatePaClientCode } = require('./pa-client-code.generator');
const { generateTemporaryPassword } = require('../pa-portal/pa-portal-auth.service');
const passwordService = require('../auth/password.service');
const leadRepo = require('../../database/repositories/lead.repository');
const enquiryRepo = require('../../database/repositories/enquiry.repository');
const clientRepo = require('../../database/repositories/client.repository');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');
const paNotificationRepo = require('../../database/repositories/pa-notification.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const sentRelianceLetterRepo = require('../../database/repositories/sent-reliance-letter.repository');
const leadActivityService = require('../leads/services/lead-activity.service');
const paOnboardingProfile = require('./pa-onboarding-profile.service');
const paRelianceOnboarding = require('./pa-reliance-onboarding.service');
const { mapRelianceLetterStatusLabel } = require('./pa-reliance-letter-status.helper');
const {
  mapPaOnboardingToApiProfile,
} = require('./pa-onboarding-client.mapper');
const { sendMail } = require('../../infrastructure/email/ses.service');
const logger = require('../../infrastructure/logger/logger');

function resolvePaPortalLoginUrl() {
  const frontendUrl = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (frontendUrl) {
    return `${frontendUrl}/pa-login`;
  }
  return String(process.env.PA_PORTAL_URL).trim();
}

function buildWelcomeEmailHtml({ contactName, email, tempPassword, portalUrl }) {
  const name = contactName || 'there';
  const loginUrl = portalUrl || resolvePaPortalLoginUrl();
  return `<!DOCTYPE html>
<html><body style="font-family:system-ui,sans-serif;line-height:1.55;color:#111827;">
<p>Dear ${name},</p>
<p>Welcome to Company Bureau. Your PA Client portal account has been created.</p>
<p><strong>Login email:</strong> ${email}<br/>
<strong>Temporary password:</strong> ${tempPassword}</p>
<p>Please sign in and change your password after your first login:</p>
<p><a href="${loginUrl}">${loginUrl}</a></p>
<p>Kind regards,<br/>Company Bureau</p>
</body></html>`;
}

async function ensureCrmClientForPaLead(client, lead, amlIdentity) {
  let clientRow = null;
  if (lead.enquiryId != null) {
    clientRow = await clientRepo.findByEnquiryId(client, lead.enquiryId);
  }
  if (!clientRow && lead.email) {
    clientRow = await clientRepo.findByEmailNormalized(client, lead.email);
  }
  if (!clientRow) {
    const clientCode = await generateClientCode(client);
    clientRow = await clientRepo.create(client, {
      clientCode,
      enquiryId: lead.enquiryId ?? null,
      primaryContactName:
        [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim() ||
        lead.companyName ||
        'PA Client',
      companyName: lead.companyName || lead.company_name || 'PA Client',
      email: lead.email,
      phone: lead.phone ?? null,
      clientType: amlIdentity?.clientType || 'PA Client',
      isRelianceLetter: amlIdentity?.isRelianceLetter === true,
      clientAmlIdentityLocked: true,
    });
  }
  return clientRow;
}

async function linkPreLoginOnboardingSubmissions(client, paClientId, { emailNormalized, leadId }) {
  let linked = 0;
  const paClientUuid = requireId(paClientId, 'pa_client_id');

  if (leadId) {
    const byLead = await client.query(
      `UPDATE order_form_submissions ofs
       SET pa_client_id = $1::uuid
       FROM order_form_requests ofr
       WHERE ofs.order_form_request_id = ofr.id
         AND ofr.request_type = 'onboarding_form'
         AND ofs.pa_client_id IS NULL
         AND ofs.lead_id = $2::uuid
       RETURNING ofs.id`,
      [paClientUuid, requireId(leadId, 'lead_id')]
    );
    linked += byLead.rowCount ?? 0;
  }

  if (emailNormalized) {
    const byEmail = await client.query(
      `UPDATE order_form_submissions ofs
       SET pa_client_id = $1::uuid
       FROM order_form_requests ofr
       WHERE ofs.order_form_request_id = ofr.id
         AND ofr.request_type = 'onboarding_form'
         AND ofs.pa_client_id IS NULL
         AND (
           LOWER(TRIM(COALESCE(ofs.meta_json->>'email', ''))) = $2
           OR LOWER(TRIM(COALESCE(ofs.meta_json #>> '{practice_details,email}', ''))) = $2
         )
       RETURNING ofs.id`,
      [paClientUuid, emailNormalized]
    );
    linked += byEmail.rowCount ?? 0;
  }

  return linked;
}

async function sendPaClientLogin(leadId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lead = await leadRepo.findByIdWithEnquiryAndClient(client, leadId);
    if (!lead) {
      const err = new Error('Lead not found');
      err.statusCode = 404;
      throw err;
    }
    const email = String(lead.email || '').trim();
    if (!email) {
      const err = new Error('Lead has no email address');
      err.statusCode = 400;
      throw err;
    }

    const existing = await paClientRepo.findByLeadId(client, leadId);
    if (existing) {
      const err = new Error('PA client login already sent for this lead');
      err.statusCode = 409;
      throw err;
    }

    let isRelianceLetter = lead.isRelianceLetter === true;
    if (!isRelianceLetter && lead.enquiryId != null) {
      const enquiry = await enquiryRepo.findById(client, lead.enquiryId);
      isRelianceLetter = enquiry?.isRelianceLetter === true;
    }

    const amlIdentity = {
      clientType: 'PA Client',
      isRelianceLetter,
    };
    let crmClient = await ensureCrmClientForPaLead(client, lead, amlIdentity);
    crmClient =
      (await clientRepo.updateClientAmlIdentity(client, crmClient.id, amlIdentity)) ?? crmClient;

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await passwordService.hash(tempPassword);
    const paCode = await generatePaClientCode(client);
    const contactName = [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim() || null;
    const firmName = lead.companyName || lead.company_name || contactName || 'PA Client';

    const paClient = await paClientRepo.create(client, {
      paCode,
      leadId,
      clientId: crmClient.id,
      firmName,
      contactName,
      email,
      phone: lead.phone ?? null,
      passwordHash,
      mustChangePassword: true,
      loginSentAt: new Date(),
      createdByUserId: userId,
    });

    const emailKey = normalizeEmailForClientDedupe(email);
    const linkedSubmissions = await linkPreLoginOnboardingSubmissions(client, paClient.id, {
      emailNormalized: emailKey,
      leadId,
    });

    await paRelianceOnboarding.ensurePaClientPortalDocumentsFromLeadHistory(client, {
      paClientId: paClient.id,
      leadId,
      lead: { ...lead, isRelianceLetter },
      linkedOnboardingCount: linkedSubmissions,
    });

    const sentRows = await sentRelianceLetterRepo.listByLeadId(client, leadId);
    const latestSentReliance = sentRows.length ? sentRows[0] : null;
    await paRelianceOnboarding.upsertRelianceLetterPaClientDocument(client, paClient.id, {
      lead: { ...lead, isRelianceLetter },
      latestSentReliance,
      sentRelianceLetterId: latestSentReliance?.id ?? null,
    });

    await paOnboardingProfile.applyFromLeadOnboarding(client, {
      leadId,
      crmClientId: crmClient.id,
      paClientId: paClient.id,
    });

    const hasOnboardingReceived =
      linkedSubmissions > 0 ||
      Boolean(await orderFormSubmissionRepo.findLatestOnboardingByLeadId(client, leadId));

    if (lead.enquiryId != null) {
      await enquiryRepo.updateStatusAndLeadType(client, lead.enquiryId, 'Converted', 'PA Client', {
        isRelianceLetter: amlIdentity.isRelianceLetter,
      });
    }
    await leadRepo.update(client, leadId, {
      status: 'Converted',
      lead_status: 'Converted',
      convertedToClient: true,
      client_id: crmClient.id,
    });

    await leadActivityService.logLeadActivity(
      leadId,
      {
        activityType: 'stage_update',
        title: hasOnboardingReceived ? 'PA client login sent' : 'PA client converted',
        description: hasOnboardingReceived
          ? 'Portal credentials emailed; lead converted to client'
          : 'Portal login sent; lead converted to client',
        performedBy: userId ?? null,
        activityTag: 'EXTERNAL',
        newValue: 'Converted',
      },
      client
    );

    await client.query('COMMIT');

    const mailResult = await sendMail({
      to: email,
      subject: 'Welcome to Company Bureau — PA Client Portal',
      html: buildWelcomeEmailHtml({
        contactName,
        email,
        tempPassword,
      }),
      text: `Welcome to Company Bureau.\n\nEmail: ${email}\nTemporary password: ${tempPassword}\n\nPlease sign in and change your password.`,
    });

    return {
      paClientId: paClient.id,
      paCode: paClient.paCode,
      crmClientId: crmClient.id,
      emailSent: mailResult?.skipped !== true,
      linkedOnboardingSubmissions: linkedSubmissions,
      temporaryPassword: process.env.NODE_ENV !== 'production' ? tempPassword : undefined,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('sendPaClientLogin failed', { leadId, error: e.message });
    throw e;
  } finally {
    client.release();
  }
}

async function listPaDocumentsForCrmClient(crmClientId) {
  const client = await pool.connect();
  try {
    const cid = requireId(crmClientId, 'client_id');
    const crmClient = await clientRepo.findById(client, cid);
    if (!crmClient) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClient = await paClientRepo.findByClientId(client, cid);
    if (!paClient) {
      return { paClientId: null, documents: [] };
    }
    const docs = await paClientDocumentRepo.listByPaClientId(client, paClient.id);
    return {
      paClientId: paClient.id,
      documents: docs,
    };
  } finally {
    client.release();
  }
}

function mapPaRelianceLetterForCrm(doc, paClientId) {
  if (!doc) return null;
  const status = doc.status;
  return {
    id: doc.id,
    paClientId: paClientId ?? doc.paClientId ?? null,
    documentType: doc.documentType,
    documentName: 'Letter of Reliance',
    status,
    statusLabel: mapRelianceLetterStatusLabel(status),
    fileUrl: doc.fileUrl ?? null,
    fileName: doc.fileName ?? null,
    isUploaded: Boolean(doc.fileUrl && String(doc.fileUrl).trim()),
    submittedAt: doc.submittedAt ?? null,
    reviewedAt: doc.reviewedAt ?? null,
    reviewedByUserId: doc.reviewedByUserId ?? null,
    reviewRemarks: doc.reviewRemarks ?? null,
    crmClientDocumentId: doc.crmClientDocumentId ?? null,
    canReview: status === 'under_review' || status === 'submitted',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt ?? null,
  };
}

async function resolveOnboardingSubmissionForPaClient(client, paClient, doc) {
  if (doc?.orderFormSubmissionId) {
    const byId = await orderFormSubmissionRepo.findById(client, doc.orderFormSubmissionId);
    if (byId) return byId;
  }
  if (paClient?.leadId) {
    const byLead = await orderFormSubmissionRepo.findLatestOnboardingByLeadId(client, paClient.leadId);
    if (byLead) return byLead;
  }
  if (paClient?.id) {
    return await orderFormSubmissionRepo.findLatestOnboardingByPaClientId(client, paClient.id);
  }
  return null;
}

function mapPaOnboardingFormForCrm(doc, paClientId, submission) {
  if (!doc) return null;
  const status = doc.status;
  const metaJson =
    submission?.metaJson && typeof submission.metaJson === 'object' ? submission.metaJson : null;
  const paOnboardingProfile = metaJson ? mapPaOnboardingToApiProfile(metaJson) : null;

  return {
    id: doc.id,
    paClientId: paClientId ?? doc.paClientId ?? null,
    documentType: doc.documentType,
    documentName: 'New Client Application Form',
    status,
    statusLabel: mapRelianceLetterStatusLabel(status),
    fileUrl: doc.fileUrl ?? null,
    fileName: doc.fileName ?? null,
    isSubmitted: Boolean(submission || doc.orderFormSubmissionId),
    submittedAt: doc.submittedAt ?? submission?.createdAt ?? null,
    reviewedAt: doc.reviewedAt ?? null,
    reviewedByUserId: doc.reviewedByUserId ?? null,
    reviewRemarks: doc.reviewRemarks ?? null,
    orderFormRequestId: doc.orderFormRequestId ?? submission?.orderFormRequestId ?? null,
    orderFormSubmissionId: doc.orderFormSubmissionId ?? submission?.id ?? null,
    crmClientDocumentId: doc.crmClientDocumentId ?? null,
    canReview: status === 'under_review' || status === 'submitted',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt ?? null,
    submission: submission
      ? {
          id: submission.id,
          leadId: submission.leadId ?? null,
          orderFormRequestId: submission.orderFormRequestId ?? null,
          formationType: submission.formationType ?? null,
          formVersion: submission.formVersion ?? null,
          submittedAt: submission.createdAt ?? null,
          meta_json: metaJson,
          ...(paOnboardingProfile ? { pa_onboarding: paOnboardingProfile } : {}),
        }
      : null,
  };
}

async function getPaRelianceLetterForCrmClient(crmClientId) {
  const client = await pool.connect();
  try {
    const cid = requireId(crmClientId, 'client_id');
    const crmClient = await clientRepo.findById(client, cid);
    if (!crmClient) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClient = await paClientRepo.findByClientId(client, cid);
    if (!paClient) {
      return { paClientId: null, relianceLetter: null };
    }
    const doc = await paClientDocumentRepo.findByPaClientAndType(
      client,
      paClient.id,
      'reliance_letter'
    );
    return {
      paClientId: paClient.id,
      relianceLetter: mapPaRelianceLetterForCrm(doc, paClient.id),
    };
  } finally {
    client.release();
  }
}

async function getPaOnboardingFormForCrmClient(crmClientId) {
  const client = await pool.connect();
  try {
    const cid = requireId(crmClientId, 'client_id');
    const crmClient = await clientRepo.findById(client, cid);
    if (!crmClient) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClient = await paClientRepo.findByClientId(client, cid);
    if (!paClient) {
      return { paClientId: null, onboardingForm: null };
    }
    const doc = await paClientDocumentRepo.findByPaClientAndType(
      client,
      paClient.id,
      'onboarding_form'
    );
    const submission = await resolveOnboardingSubmissionForPaClient(client, paClient, doc);
    return {
      paClientId: paClient.id,
      onboardingForm: mapPaOnboardingFormForCrm(doc, paClient.id, submission),
    };
  } finally {
    client.release();
  }
}

async function reviewPaPortalDocument(
  crmClientId,
  documentType,
  { decision, remarks },
  userId,
  options = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cid = requireId(crmClientId, 'client_id');
    const crmClient = await clientRepo.findById(client, cid);
    if (!crmClient) {
      const err = new Error('Client not found');
      err.statusCode = 404;
      throw err;
    }
    const paClient = await paClientRepo.findByClientId(client, cid);
    if (!paClient) {
      const err = new Error('This client is not linked to a PA portal account');
      err.statusCode = 404;
      throw err;
    }
    const doc = await paClientDocumentRepo.findByPaClientAndType(client, paClient.id, documentType);
    if (!doc) {
      const err = new Error(
        documentType === 'onboarding_form'
          ? 'No onboarding form document for this PA client'
          : 'No reliance letter document for this PA client'
      );
      err.statusCode = 404;
      throw err;
    }
    const documentId = doc.id;
    const d = String(decision || '').trim().toLowerCase();
    if (!['approved', 'rejected'].includes(d)) {
      const err = new Error('decision must be approved or rejected');
      err.statusCode = 400;
      throw err;
    }
    if (doc.status !== 'under_review' && doc.status !== 'submitted') {
      const err = new Error('Document is not ready for review');
      err.statusCode = 400;
      throw err;
    }
    const updated = await paClientDocumentRepo.updateReview(client, documentId, {
      status: d,
      reviewedByUserId: userId,
      reviewRemarks: remarks ?? null,
    });
    if (options.onApproved && d === 'approved') {
      await options.onApproved(client, cid, { paClient, doc, crmClient });
    }
    await paActivityLogRepo.create(client, {
      paClientId: paClient.id,
      action: 'document_reviewed',
      oldValue: doc.status,
      newValue: d,
      performedByUserId: userId,
      metadataJson: { documentId, documentType: doc.documentType },
    });
    const notificationMessage =
      documentType === 'reliance_letter'
        ? `Your reliance letter has been ${d}.`
        : documentType === 'onboarding_form'
          ? `Your New Client Application Form has been ${d}.`
          : `Your document has been ${d}.`;
    await paNotificationRepo.create(client, {
      paClientId: paClient.id,
      title: d === 'approved' ? 'Document approved' : 'Document rejected',
      message: notificationMessage,
      type: `document_${d}`,
      referenceType: 'document',
      referenceId: documentId,
    });
    await client.query('COMMIT');
    return { updated, paClient };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function reviewPaRelianceLetter(crmClientId, { decision, remarks }, userId) {
  const { updated, paClient } = await reviewPaPortalDocument(
    crmClientId,
    'reliance_letter',
    { decision, remarks },
    userId,
    {
      onApproved: async (client, cid) => {
        await clientRepo.updateClientAmlIdentity(client, cid, {
          clientType: 'PA Client',
          isRelianceLetter: true,
        });
      },
    }
  );
  return mapPaRelianceLetterForCrm(updated, paClient.id);
}

async function reviewPaOnboardingForm(crmClientId, { decision, remarks }, userId) {
  const { updated, paClient } = await reviewPaPortalDocument(
    crmClientId,
    'onboarding_form',
    { decision, remarks },
    userId
  );
  const client = await pool.connect();
  try {
    const submission = await resolveOnboardingSubmissionForPaClient(client, paClient, updated);
    return mapPaOnboardingFormForCrm(updated, paClient.id, submission);
  } finally {
    client.release();
  }
}

module.exports = {
  sendPaClientLogin,
  listPaDocumentsForCrmClient,
  getPaRelianceLetterForCrmClient,
  getPaOnboardingFormForCrmClient,
  reviewPaRelianceLetter,
  reviewPaOnboardingForm,
};
