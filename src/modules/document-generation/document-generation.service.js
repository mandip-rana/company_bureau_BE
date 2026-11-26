const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const orderRepo = require('../../database/repositories/order.repository');
const orderServiceRepo = require('../../database/repositories/order-service.repository');
const clientRepo = require('../../database/repositories/client.repository');
const documentTemplateRepo = require('../../database/repositories/document-template.repository');
const generatedDocumentRepo = require('../../database/repositories/generated-document.repository');
const orderFormRevisionHistoryRepo = require('../../database/repositories/order-form-revision-history.repository');
const {
  buildDocumentTemplateContext,
  renderTemplateHtml,
} = require('./template-handlebars-context');
const htmlToPdfService = require('./html-to-pdf.service');
const { uploadFileToSpaces, UPLOAD_FOLDER_GENERATED_DOCUMENT } = require('../uploads/upload.service');

function toApiTemplate(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    document_type: row.documentType,
    html_content: row.htmlContent,
    variables_json: row.variablesJson,
    is_active: row.isActive === true,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

function toPreviewTemplateApi(row, compiledHtml) {
  const base = toApiTemplate(row);
  if (!base) return null;
  return {
    ...base,
    html_content: compiledHtml,
  };
}

function parseRevisionMetaSnapshot(revision) {
  if (!revision?.metaJsonSnapshot) return null;
  const raw = revision.metaJsonSnapshot;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') return raw;
  return null;
}

function mapOrderContext(order) {
  if (!order) return null;
  return {
    id: order.id,
    order_code: order.orderCode,
    client_id: order.clientId,
    lead_id: order.leadId,
    order_type: order.orderType,
    company_type: order.companyType,
    engagement_type: order.engagementType,
    company_object: order.companyObject,
    stage: order.stage,
    status: order.status,
    ordered_on: order.orderedOn,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
  };
}

function mapServiceContext(service) {
  if (!service) return null;
  return {
    id: service.id,
    order_id: service.orderId,
    service_key: service.serviceKey,
    service_name: service.serviceName,
    service_type: service.serviceType,
    status: service.status,
    company_no: service.companyNo,
    date_of_incorporation: service.dateOfIncorporation,
    created_at: service.createdAt,
    updated_at: service.updatedAt,
  };
}

function mapClientContext(client) {
  if (!client) return null;
  return {
    id: client.id,
    client_code: client.clientCode,
    company_name: client.companyName,
    email: client.email,
    phone: client.phone,
    primary_contact_name: client.primaryContactName,
    contact_name: client.contactName,
  };
}

function mapGeneratedDocumentApi(row) {
  if (!row) return null;
  return {
    id: row.id,
    order_id: row.orderId,
    service_id: row.serviceId,
    template_id: row.templateId,
    document_type: row.documentType,
    html_content: row.htmlContent,
    pdf_url: row.pdfUrl,
    status: row.status,
    version: row.version,
    created_by: row.createdBy,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

async function listActiveTemplates() {
  const rows = await documentTemplateRepo.listActive();
  return rows.map(toApiTemplate);
}

function normalizeVariablesJson(raw) {
  if (raw === undefined || raw === null || raw === '') return [];
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      const err = new Error('variables_json must be valid JSON');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
  }
  if (typeof raw === 'object') return raw;
  const err = new Error('variables_json must be a JSON object or array');
  err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
  throw err;
}

/**
 * Create a document template (active by default).
 * Body: name, document_type (or documentType), html_content (or htmlContent),
 * optional variables_json / variablesJson, optional is_active / isActive.
 */
async function createTemplate(body) {
  const b = body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const documentType = String(b.document_type ?? b.documentType ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  const htmlContent =
    typeof b.html_content === 'string'
      ? b.html_content
      : typeof b.htmlContent === 'string'
        ? b.htmlContent
        : '';

  if (!name) {
    const err = new Error('name is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!documentType) {
    const err = new Error('document_type is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!String(htmlContent).trim()) {
    const err = new Error('html_content is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const variablesJson = normalizeVariablesJson(b.variables_json ?? b.variablesJson);
  const isActiveRaw = b.is_active ?? b.isActive;
  const isActive =
    isActiveRaw === undefined || isActiveRaw === null
      ? true
      : isActiveRaw === true || isActiveRaw === 'true' || isActiveRaw === 1 || isActiveRaw === '1';

  const row = await documentTemplateRepo.create({
    name,
    documentType,
    htmlContent: String(htmlContent),
    variablesJson,
    isActive,
  });

  return toApiTemplate(row);
}

async function previewDocumentsForOrderService(orderId, serviceId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  if (!oid || Number.isNaN(oid) || !sid || Number.isNaN(sid)) {
    const err = new Error('Invalid order_id or service_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const order = await orderRepo.findById(db, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const service = await orderServiceRepo.findById(db, sid);
    if (!service) {
      const err = new Error('Order service not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (normalizeId(service.orderId) !== oid) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (service.isActive === false) {
      const err = new Error('Order service is not active');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }

    let client = null;
    if (order.clientId) {
      client = await clientRepo.findById(db, order.clientId);
    }

    const revision = await orderFormRevisionHistoryRepo.findLatestByOrderId(db, oid);
    const meta = parseRevisionMetaSnapshot(revision);
    const handlebarsContext = buildDocumentTemplateContext(order, service, client, meta);

    const templates = await documentTemplateRepo.listActive();
    const templatesWithHtml = templates.map((t) => {
      const compiled = renderTemplateHtml(t.htmlContent, handlebarsContext);
      return toPreviewTemplateApi(t, compiled);
    });

    return {
      order: mapOrderContext(order),
      service: mapServiceContext(service),
      client: mapClientContext(client),
      templates: templatesWithHtml,
    };
  } finally {
    db.release();
  }
}

async function saveGeneratedDocument(payload, userId) {
  const orderId = normalizeId(payload.order_id);
  const serviceId = normalizeId(payload.service_id);
  const templateId = normalizeId(payload.template_id);
  const htmlContent = typeof payload.html_content === 'string' ? payload.html_content : '';

  if (!orderId || !isValidId(orderId) || !serviceId || !isValidId(serviceId) || !templateId || !isValidId(templateId)) {
    const err = new Error('order_id, service_id, and template_id are required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  if (!htmlContent.trim()) {
    const err = new Error('html_content is required');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const order = await orderRepo.findById(db, orderId);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const service = await orderServiceRepo.findById(db, serviceId);
    if (!service || normalizeId(service.orderId) !== orderId) {
      const err = new Error('Order service not found for this order');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
  } finally {
    db.release();
  }

  const template = await documentTemplateRepo.findById(templateId);
  if (!template || !template.isActive) {
    const err = new Error('Template not found or inactive');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const created = await generatedDocumentRepo.insertDraft({
    orderId,
    serviceId,
    templateId,
    documentType: template.documentType,
    htmlContent: htmlContent.trim(),
    createdByUserId: userId ?? null,
  });

  return mapGeneratedDocumentApi(created);
}

/** Loaded + mapped for order_id + service_id (no auth/order validation). Callers must scope-check first. */
async function fetchGeneratedDocumentsForOrderService(orderId, serviceId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const rows = await generatedDocumentRepo.findByOrderIdAndServiceId(oid, sid);
  return rows.map(mapGeneratedDocumentApi);
}

function fileNameForGeneratedRow(row, templateNameById) {
  const tid = row.templateId != null ? Number(row.templateId) : null;
  if (tid != null && !Number.isNaN(tid)) {
    const name = templateNameById.get(tid);
    if (name != null && String(name).trim() !== '') {
      return String(name).trim();
    }
  }
  if (row.documentType) {
    return String(row.documentType).replace(/_/g, ' ');
  }
  return tid != null && !Number.isNaN(tid) ? `Template ${tid}` : 'Generated document';
}

/**
 * Final generated rows only, with `file_name` from document_templates.name (by template_id).
 * Used by GET /documents/orders/.../services/... and GET /orders/.../services/.../documents.
 */
async function fetchGeneratedFinalDocumentsForOrderServiceWithFileNames(orderId, serviceId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  const rows = await generatedDocumentRepo.findFinalsByOrderIdAndServiceId(oid, sid);
  const templateIds = [
    ...new Set(
      rows
        .map((r) => (r.templateId != null ? Number(r.templateId) : null))
        .filter((id) => id != null && !Number.isNaN(id) && id > 0)
    ),
  ];
  const templateNameById = await documentTemplateRepo.findNamesByIds(templateIds);
  return rows.map((row) => ({
    ...mapGeneratedDocumentApi(row),
    file_name: fileNameForGeneratedRow(row, templateNameById),
  }));
}

async function listGeneratedDocumentsForOrderService(orderId, serviceId) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);
  if (!oid || Number.isNaN(oid) || !sid || Number.isNaN(sid)) {
    const err = new Error('Invalid order_id or service_id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const db = await pool.connect();
  try {
    const order = await orderRepo.findById(db, oid);
    if (!order) {
      const err = new Error('Order not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    const service = await orderServiceRepo.findById(db, sid);
    if (!service) {
      const err = new Error('Order service not found');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
    if (normalizeId(service.orderId) !== oid) {
      const err = new Error('Service does not belong to this order');
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    if (service.isActive === false) {
      const err = new Error('Order service is not active');
      err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
      throw err;
    }
  } finally {
    db.release();
  }

  return fetchGeneratedFinalDocumentsForOrderServiceWithFileNames(oid, sid);
}

async function generatePdfForGeneratedDocument(documentId, _userId) {
  const id = normalizeId(documentId);
  if (!id || Number.isNaN(id)) {
    const err = new Error('Invalid document id');
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const row = await generatedDocumentRepo.findById(id);
  if (!row) {
    const err = new Error('Generated document not found');
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const pdfBuffer = await htmlToPdfService.renderHtmlToPdfBuffer(row.htmlContent);
  const { url } = await uploadFileToSpaces({
    buffer: pdfBuffer,
    originalName: `generated-order-${row.orderId}-service-${row.serviceId}-v${row.version}.pdf`,
    mimeType: 'application/pdf',
    folder: UPLOAD_FOLDER_GENERATED_DOCUMENT,
  });

  const updated = await generatedDocumentRepo.updatePdfUrlAndStatus(id, url, 'final');
  return mapGeneratedDocumentApi(updated);
}

module.exports = {
  listActiveTemplates,
  createTemplate,
  previewDocumentsForOrderService,
  saveGeneratedDocument,
  fetchGeneratedDocumentsForOrderService,
  fetchGeneratedFinalDocumentsForOrderServiceWithFileNames,
  listGeneratedDocumentsForOrderService,
  generatePdfForGeneratedDocument,
};
