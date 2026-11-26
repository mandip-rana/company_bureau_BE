const { pool } = require('../../config/database');
const { normalizeId, requireId } = require('../../shared/utils/id.util');
const paClientRepo = require('../../database/repositories/pa-client.repository');
const leadRepo = require('../../database/repositories/lead.repository');
const paClientDocumentRepo = require('../../database/repositories/pa-client-document.repository');
const paManagedClientRepo = require('../../database/repositories/pa-managed-client.repository');
const paActivityLogRepo = require('../../database/repositories/pa-activity-log.repository');
const paNotificationRepo = require('../../database/repositories/pa-notification.repository');
const clientDocumentRepo = require('../../database/repositories/client-document.repository');
const orderFormSubmissionRepo = require('../../database/repositories/order-form-submission.repository');
const formationCompanyDataRepo = require('../../database/repositories/formation-company-data.repository');
const { uploadFileToSpaces, UPLOAD_FOLDER_CLIENT_DOCUMENT } = require('../uploads/upload.service');
const {
  DEFAULT_TITLE,
  resolveRelianceLetterDocumentTypeId,
  fileKeyFromUrl,
} = require('./pa-portal-reliance-document.helper');
const orderService = require('../orders/order.service');
const clientDocumentService = require('../documents/client-document.service');
const clientContactService = require('../contacts/client-contact.service');
const recurringServiceRepo = require('../../database/repositories/recurring-service.repository');
const { parseRecurringServicesListQuery } = require('../recurring-services/recurring-services.query');
const { mapPaClientPublic } = require('./pa-portal-auth.service');
const { mapManagedClientToCrmClientView } = require('./pa-managed-client-crm-view.mapper');
const paRelianceOnboarding = require('../pa-clients/pa-reliance-onboarding.service');
const { mapRelianceLetterStatusLabel } = require('../pa-clients/pa-reliance-letter-status.helper');

const PA_CLIENT_DOCUMENT_NAMES = {
  onboarding_form: 'New Client Application Form',
  reliance_letter: 'Letter of Reliance',
};

function mapDocument(doc) {
  if (!doc) return null;
  const documentType = doc.documentType;
  const fallbackName = String(documentType || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
  const documentName = PA_CLIENT_DOCUMENT_NAMES[documentType] ?? (fallbackName || null);
  return {
    id: doc.id,
    documentType,
    documentName,
    status: doc.status,
    statusLabel: mapRelianceLetterStatusLabel(doc.status),
    fileUrl: doc.fileUrl ?? doc.portalLinkUrl ?? null,
    fileName: doc.fileName,
    submittedAt: doc.submittedAt,
    reviewedAt: doc.reviewedAt,
    reviewRemarks: doc.reviewRemarks,
  };
}

function mapManagedClient(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientCode: row.clientCode ?? null,
    displayName: row.displayName,
    companyName: row.companyName ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    status: row.status ?? 'active',
    orderCount: row.orderCount ?? 0,
    createdAt: row.createdAt,
  };
}

async function assertOrderOwnedByPa(client, orderId, paClientId) {
  const oid = requireId(orderId, 'order_id');
  const pid = requireId(paClientId, 'pa_client_id');
  const res = await client.query(
    `SELECT id FROM orders WHERE id = $1::uuid AND pa_client_id = $2::uuid LIMIT 1`,
    [oid, pid]
  );
  if (!res.rows.length) {
    const err = new Error('Order not found');
    err.statusCode = 404;
    throw err;
  }
}

async function resolvePaPortalLeadContext(client, paRow) {
  let leadId = paRow?.leadId ?? null;
  if (!leadId && paRow?.email) {
    leadId = await leadRepo.findLeadIdByDedupeEmail(client, paRow.emailNormalized || paRow.email);
  }
  return {
    leadId,
    email: paRow?.email ?? null,
  };
}

async function getProfile(paClientId) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const row = await paClientRepo.findById(client, pid);
    if (!row) {
      const err = new Error('PA client not found');
      err.statusCode = 404;
      throw err;
    }
    const { leadId, email } = await resolvePaPortalLeadContext(client, row);
    if (leadId) {
      await paRelianceOnboarding.ensurePaClientPortalDocumentsFromLeadHistory(client, {
        paClientId: pid,
        leadId,
        email,
      });
    }
    const documents = await paClientDocumentRepo.listByPaClientId(client, pid);
    const documentsWithLinks = await paRelianceOnboarding.enrichPaClientDocumentsWithEmailLinks(
      client,
      documents,
      { paClientId: pid, leadId, email }
    );
    return {
      ...mapPaClientPublic(row),
      documents: documentsWithLinks.map(mapDocument),
    };
  } finally {
    client.release();
  }
}

async function getOverview(paClientId) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const paRow = await paClientRepo.findById(client, pid);
    const { leadId, email } = await resolvePaPortalLeadContext(client, paRow);
    if (leadId) {
      await paRelianceOnboarding.ensurePaClientPortalDocumentsFromLeadHistory(client, {
        paClientId: pid,
        leadId,
        email,
      });
    }
    const [managedCount, ordersRes, activeOrdersRes, recurringServicesRes, unreadNotifications] =
      await Promise.all([
        paManagedClientRepo.countByPaClientId(client, pid),
        client.query(`SELECT COUNT(*)::int AS c FROM orders WHERE pa_client_id = $1::uuid`, [pid]),
        client.query(
          `SELECT COUNT(*)::int AS c FROM orders
         WHERE pa_client_id = $1::uuid AND status NOT IN ('completed', 'cancelled')`,
          [pid]
        ),
        client.query(
          `SELECT COUNT(*)::int AS c
           FROM recurring_services rs
           INNER JOIN orders o ON o.id = rs.order_id
           WHERE o.pa_client_id = $1::uuid`,
          [pid]
        ),
        paNotificationRepo.countUnread(client, pid),
      ]);
    const documents = await paClientDocumentRepo.listByPaClientId(client, pid);
    const documentsWithLinks = await paRelianceOnboarding.enrichPaClientDocumentsWithEmailLinks(
      client,
      documents,
      { paClientId: pid, leadId, email }
    );
    return {
      totalManagedClients: managedCount,
      totalOrders: ordersRes.rows[0]?.c ?? 0,
      activeOrders: activeOrdersRes.rows[0]?.c ?? 0,
      totalDocuments: documents.length,
      totalRecurringServices: recurringServicesRes.rows[0]?.c ?? 0,
      unreadNotifications,
      documents: documentsWithLinks.map(mapDocument),
    };
  } finally {
    client.release();
  }
}

async function listManagedClients(paClientId, { page = 1, limit = 50 } = {}) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    const items = await paManagedClientRepo.listByPaClientId(client, pid, {
      limit: safeLimit,
      offset,
    });
    const total = await paManagedClientRepo.countByPaClientId(client, pid);
    return {
      items: items.map(mapManagedClient),
      meta: { total, page: safePage, limit: safeLimit },
    };
  } finally {
    client.release();
  }
}

async function getManagedClientDetail(paClientId, managedClientId) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const mid = requireId(managedClientId, 'managed_client_id');
    const mc = await paManagedClientRepo.findByIdForPaClient(client, mid, pid);
    if (!mc) {
      const err = new Error('Managed client not found');
      err.statusCode = 404;
      throw err;
    }

    let submission = null;
    if (mc.orderFormSubmissionId) {
      submission = await orderFormSubmissionRepo.findById(client, mc.orderFormSubmissionId);
    }
    if (!submission) {
      submission = await orderFormSubmissionRepo.findLatestByManagedClientId(client, mid);
    }

    const metaJson =
      (mc.metaJson && typeof mc.metaJson === 'object' ? mc.metaJson : null) ||
      (submission?.metaJson && typeof submission.metaJson === 'object'
        ? submission.metaJson
        : null);

    let formation = null;
    const leadId = submission?.leadId ?? null;
    if (leadId) {
      formation = await formationCompanyDataRepo.findLatestByLead(client, leadId);
    }

    const ordersRes = await client.query(
      `SELECT COUNT(*)::int AS c FROM orders o
       WHERE o.managed_client_id = $1::uuid AND o.pa_client_id = $2::uuid`,
      [mid, pid]
    );
    const orderCount = ordersRes.rows[0]?.c ?? 0;

    return mapManagedClientToCrmClientView({ ...mc, orderCount }, metaJson, formation);
  } finally {
    client.release();
  }
}

async function listOrders(
  paClientId,
  { currentOnly = true, page = 1, limit = 50, managedClientId } = {}
) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const offset = (safePage - 1) * safeLimit;
    const statusClause = currentOnly
      ? `AND o.status NOT IN ('completed', 'cancelled')`
      : `AND o.status IN ('completed', 'cancelled')`;
    const managedId = managedClientId ? requireId(managedClientId, 'managed_client_id') : null;
    const managedClause = managedId ? `AND o.managed_client_id = $4::uuid` : '';
    const managedCountClause = managedId ? `AND o.managed_client_id = $2::uuid` : '';
    const listParams = managedId ? [pid, safeLimit, offset, managedId] : [pid, safeLimit, offset];
    const res = await client.query(
      `SELECT o.id, o.order_code, o.order_type, o.status, o.total_invoice, o.invoice_status,
              o.payment_status, o.created_at, o.managed_client_id,
              mc.display_name AS managed_client_name, mc.company_name AS managed_company_name
       FROM orders o
       LEFT JOIN pa_managed_clients mc ON mc.id = o.managed_client_id
       WHERE o.pa_client_id = $1::uuid ${statusClause} ${managedClause}
       ORDER BY o.created_at DESC
       LIMIT $2 OFFSET $3`,
      listParams
    );
    const countRes = await client.query(
      `SELECT COUNT(*)::int AS c FROM orders o
       WHERE o.pa_client_id = $1::uuid ${statusClause} ${managedCountClause}`,
      managedId ? [pid, managedId] : [pid]
    );
    return {
      items: res.rows.map((r) => ({
        id: normalizeId(r.id),
        orderCode: r.order_code,
        orderType: r.order_type,
        status: r.status,
        totalInvoice: r.total_invoice != null ? Number(r.total_invoice) : null,
        invoiceStatus: r.invoice_status,
        paymentStatus: r.payment_status,
        createdAt: r.created_at,
        managedClientId: r.managed_client_id != null ? normalizeId(r.managed_client_id) : null,
        managedClientName: r.managed_client_name ?? null,
        managedCompanyName: r.managed_company_name ?? null,
      })),
      meta: { total: countRes.rows[0]?.c ?? 0, page: safePage, limit: safeLimit },
    };
  } finally {
    client.release();
  }
}

async function getOrderDetail(paClientId, orderId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const oid = requireId(orderId, 'order_id');
  const client = await pool.connect();
  try {
    await assertOrderOwnedByPa(client, oid, pid);
  } finally {
    client.release();
  }
  return orderService.getById(oid);
}

async function listOrderServices(paClientId, orderId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const oid = requireId(orderId, 'order_id');
  const client = await pool.connect();
  try {
    await assertOrderOwnedByPa(client, oid, pid);
  } finally {
    client.release();
  }
  return orderService.getServices(oid);
}

async function getOrderServiceStages(paClientId, orderId, serviceId) {
  const pid = requireId(paClientId, 'pa_client_id');
  const oid = requireId(orderId, 'order_id');
  const sid = requireId(serviceId, 'service_id');
  const client = await pool.connect();
  try {
    await assertOrderOwnedByPa(client, oid, pid);
    const svcRes = await client.query(
      `SELECT id FROM order_services WHERE id = $1::uuid AND order_id = $2::uuid LIMIT 1`,
      [sid, oid]
    );
    if (!svcRes.rows.length) {
      const err = new Error('Service not found');
      err.statusCode = 404;
      throw err;
    }
  } finally {
    client.release();
  }
  return orderService.getServiceStages(sid);
}

async function listRecurringServices(paClientId, query = {}) {
  const client = await pool.connect();
  try {
    const pid = requireId(paClientId, 'pa_client_id');
    const parsed = parseRecurringServicesListQuery(query || {});
    const limit = parsed.limit > 0 ? parsed.limit : 20;
    const page = parsed.page;
    const result = await recurringServiceRepo.listEnriched(client, {
      ...parsed,
      paClientId: pid,
      limit,
      page,
    });
    const totalPages = limit > 0 ? Math.max(1, Math.ceil(result.total / limit)) : 1;
    return {
      items: result.items,
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages,
    };
  } finally {
    client.release();
  }
}

async function listDocuments(paClientId, pagination = {}, options = {}) {
  return clientDocumentService.listClientDocumentsForPaPortal(paClientId, pagination, options);
}

async function createDocument(paClientId, { body, uploaded, clientId } = {}) {
  return clientDocumentService.createClientDocumentForPaPortal(paClientId, {
    body,
    uploaded,
    clientId,
  });
}

async function searchDocuments(paClientId, searchTerm, pagination = {}, options = {}) {
  return clientDocumentService.searchClientDocumentsForPaPortal(
    paClientId,
    searchTerm,
    pagination,
    options
  );
}

async function listContacts(paClientId, pagination = {}, options = {}) {
  return clientContactService.listClientContactsForPaPortal(paClientId, pagination, options);
}

async function createContact(paClientId, { body, clientId } = {}) {
  return clientContactService.createClientContactForPaPortal(paClientId, { body, clientId });
}

async function searchContacts(paClientId, searchTerm, pagination = {}, options = {}) {
  return clientContactService.searchClientContactsForPaPortal(
    paClientId,
    searchTerm,
    pagination,
    options
  );
}

async function getContact(paClientId, contactId, options = {}) {
  return clientContactService.getClientContactForPaPortal(paClientId, contactId, options);
}

async function updateContact(paClientId, contactId, { body, clientId } = {}) {
  return clientContactService.updateClientContactForPaPortal(paClientId, contactId, {
    body,
    clientId,
  });
}

async function deleteContact(paClientId, contactId, options = {}) {
  return clientContactService.deleteClientContactForPaPortal(paClientId, contactId, options);
}

async function uploadRelianceLetter(paClientId, { fileUrl, fileName, uploadedFile }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pid = requireId(paClientId, 'pa_client_id');
    const doc = await paClientDocumentRepo.findByPaClientAndType(client, pid, 'reliance_letter');
    if (!doc) {
      const err = new Error('No reliance letter was sent for this PA account');
      err.statusCode = 404;
      throw err;
    }
    const documentId = doc.id;

    let finalUrl = fileUrl != null ? String(fileUrl).trim() : '';
    let fileKey = null;
    let mimeType = null;
    let sizeBytes = null;
    let originalName = fileName != null ? String(fileName).trim() : null;

    if (uploadedFile?.buffer) {
      const uploaded = await uploadFileToSpaces({
        buffer: uploadedFile.buffer,
        originalName: uploadedFile.originalname || originalName || 'signed-reliance-letter.pdf',
        mimeType: uploadedFile.mimetype,
        folder: UPLOAD_FOLDER_CLIENT_DOCUMENT,
      });
      finalUrl = uploaded.url;
      fileKey = uploaded.key;
      mimeType = uploadedFile.mimetype || null;
      sizeBytes = uploadedFile.size ?? uploadedFile.buffer.length;
      originalName = uploadedFile.originalname || originalName || 'signed-reliance-letter.pdf';
    }

    if (!finalUrl) {
      const err = new Error(
        'A file is required (multipart field file or attachment) or provide file_url'
      );
      err.statusCode = 400;
      throw err;
    }

    if (!fileKey) {
      fileKey = fileKeyFromUrl(finalUrl);
    }
    if (!originalName) {
      originalName = 'signed-reliance-letter.pdf';
    }

    const paClient = await paClientRepo.findById(client, pid);
    if (!paClient?.clientId) {
      const err = new Error('PA client is not linked to a CRM client record');
      err.statusCode = 400;
      throw err;
    }

    const documentTypeId = await resolveRelianceLetterDocumentTypeId();
    let crmClientDocumentId = doc.crmClientDocumentId ?? null;

    if (crmClientDocumentId) {
      const updatedCrmDoc = await clientDocumentRepo.updateFileWithClient(
        client,
        paClient.clientId,
        crmClientDocumentId,
        {
          fileNameOriginal: originalName,
          fileKey,
          fileUrl: finalUrl,
          mimeType,
          fileSizeBytes: sizeBytes,
        }
      );
      if (!updatedCrmDoc) {
        crmClientDocumentId = null;
      }
    }

    if (!crmClientDocumentId) {
      const created = await clientDocumentRepo.createWithClient(client, {
        clientId: paClient.clientId,
        title: DEFAULT_TITLE,
        documentTypeId,
        fileNameOriginal: originalName,
        fileKey,
        fileUrl: finalUrl,
        mimeType,
        fileSizeBytes: sizeBytes,
        uploadedByUserId: null,
      });
      crmClientDocumentId = created?.id ?? null;
    }

    const updated = await paClientDocumentRepo.updateUpload(client, documentId, {
      fileUrl: finalUrl,
      fileName: originalName,
      crmClientDocumentId,
    });

    await paActivityLogRepo.create(client, {
      paClientId: pid,
      action: 'reliance_letter_uploaded',
      newValue: documentId,
      performedByPaClientId: pid,
      metadataJson: { crmClientDocumentId },
    });
    await paNotificationRepo.create(client, {
      paClientId: pid,
      title: 'Reliance letter uploaded',
      message: 'Your signed reliance letter is under review.',
      type: 'reliance_uploaded',
      referenceType: 'document',
      referenceId: documentId,
    });

    await client.query('COMMIT');

    const {
      schedulePaClientDocumentReviewTask,
    } = require('../pa-clients/pa-client-document-review-task.service');
    schedulePaClientDocumentReviewTask(
      'reliance_letter',
      {
        paClientId: pid,
        crmClientId: paClient.clientId,
        leadId: paClient.leadId ?? null,
        paClientDocumentId: documentId,
        performedByUserId: null,
      },
      'PA-reliance-upload'
    );

    return {
      ...mapDocument(updated),
      crmClientDocumentId,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getProfile,
  getOverview,
  listManagedClients,
  getManagedClientDetail,
  listOrders,
  getOrderDetail,
  listOrderServices,
  getOrderServiceStages,
  listRecurringServices,
  listDocuments,
  createDocument,
  searchDocuments,
  listContacts,
  createContact,
  searchContacts,
  getContact,
  updateContact,
  deleteContact,
  uploadRelianceLetter,
};
