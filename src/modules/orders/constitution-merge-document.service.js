const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const fetch = require('node-fetch');
const { PDFDocument } = require('pdf-lib');
const mammoth = require('mammoth');
const { pool } = require('../../config/database');
const constants = require('../../shared/constants');
const brochureFileRepo = require('../../database/repositories/brochure-file.repository');
const orderServiceDocumentRepo = require('../../database/repositories/order-service-document.repository');
const htmlToPdfService = require('../document-generation/html-to-pdf.service');

/** Must match uploads used for A1 + Subs (same document_type as order-service documents list). */
const A1_SUBS_DOCUMENT_TYPE = 'A1 & Subs Documents';

const A4_W = 595.28;
const A4_H = 841.89;

function sortA1SubsRows(rows) {
  return [...rows].sort((a, b) => {
    const rank = (row) => {
      const t = String(row.title || '').toLowerCase();
      const subsOnly = t.includes('subs') && !t.includes('a1');
      const a1ish = t.includes('a1') && !subsOnly;
      if (a1ish) return 0;
      if (subsOnly || t.includes('subs')) return 1;
      return 2;
    };
    const d = rank(a) - rank(b);
    if (d !== 0) return d;
    const ta = new Date(a.createdAt || 0).getTime();
    const tb = new Date(b.createdAt || 0).getTime();
    return ta - tb;
  });
}

async function fetchUrlBuffer(url) {
  const res = await fetch(String(url), { redirect: 'follow' });
  if (!res.ok) {
    const err = new Error(`Failed to download file (${res.status})`);
    err.statusCode = constants.HTTP_STATUS.BAD_GATEWAY;
    throw err;
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

async function appendPdfBytes(mergedDoc, pdfBytes) {
  const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pages = await mergedDoc.copyPages(src, src.getPageIndices());
  pages.forEach((p) => mergedDoc.addPage(p));
}

async function appendImagePage(mergedDoc, buffer, mimeType) {
  const mt = String(mimeType || '').toLowerCase();
  let image;
  if (mt.includes('png') || (buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50)) {
    image = await mergedDoc.embedPng(buffer);
  } else if (mt.includes('jpeg') || mt.includes('jpg')) {
    image = await mergedDoc.embedJpg(buffer);
  } else {
    const err = new Error(`Unsupported image type for merge: ${mimeType || 'unknown'}`);
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }
  const page = mergedDoc.addPage([A4_W, A4_H]);
  const scaled = image.scaleToFit(A4_W - 72, A4_H - 72);
  page.drawImage(image, {
    x: (A4_W - scaled.width) / 2,
    y: (A4_H - scaled.height) / 2,
    width: scaled.width,
    height: scaled.height,
  });
}

async function appendDocxAsPdfPages(mergedDoc, buffer) {
  const result = await mammoth.convertToHtml({ buffer });
  const html = result.value && String(result.value).trim() ? result.value : '<p></p>';
  const pdfBuf = await htmlToPdfService.renderHtmlToPdfBuffer(html);
  await appendPdfBytes(mergedDoc, pdfBuf);
}

async function appendRemoteFileToMerged(mergedDoc, fileUrl, mimeType, fileNameOriginal) {
  const buf = await fetchUrlBuffer(fileUrl);
  const name = String(fileNameOriginal || '').toLowerCase();
  const mt = String(mimeType || '').toLowerCase();

  if (mt.includes('pdf') || name.endsWith('.pdf')) {
    await appendPdfBytes(mergedDoc, buf);
    return;
  }
  if (
    name.endsWith('.docx') ||
    mt.includes('wordprocessingml') ||
    mt.includes('officedocument.wordprocessingml')
  ) {
    await appendDocxAsPdfPages(mergedDoc, buf);
    return;
  }
  if (mt.startsWith('image/') || /\.(png|jpe?g|jpeg)$/i.test(name)) {
    await appendImagePage(mergedDoc, buf, mt || (name.endsWith('.png') ? 'image/png' : 'image/jpeg'));
    return;
  }

  const err = new Error(
    `Unsupported file type for constitution merge (${fileNameOriginal || 'file'}). Use PDF, PNG, JPEG, or DOCX.`
  );
  err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
  throw err;
}

async function findLtdBrochureFile() {
  const db = await pool.connect();
  try {
    const rows = await brochureFileRepo.listByFolder(db, 'order_service_documents');
    const match = rows.find((r) => /^ltd/i.test(String(r.fileName || '').trim()));
    return match || null;
  } finally {
    db.release();
  }
}

/**
 * Build one PDF: ordered A1 & Subs uploads for this order line item (any stage), then LTD template from brochure_files.
 * @returns {Promise<Buffer>}
 */
async function buildMergedPdfBuffer({ orderId, serviceId }) {
  const oid = normalizeId(orderId);
  const sid = normalizeId(serviceId);

  const sourceRows = await orderServiceDocumentRepo.listByOrderAndServiceAndDocumentType(
    oid,
    sid,
    A1_SUBS_DOCUMENT_TYPE
  );
  if (!sourceRows.length) {
    const err = new Error(
      `No documents with document_type "${A1_SUBS_DOCUMENT_TYPE}" found for this order service. Upload A1 and Subs files first.`
    );
    err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
    throw err;
  }

  const ordered = sortA1SubsRows(sourceRows);
  const ltd = await findLtdBrochureFile();
  if (!ltd?.fileUrl) {
    const err = new Error(
      'LTD template not found. Upload a brochure file whose name starts with "LTD" (e.g. LTD - STANDARD.docx) to folder order_service_documents via POST /uploads/order_service_documents.'
    );
    err.statusCode = constants.HTTP_STATUS.NOT_FOUND;
    throw err;
  }

  const merged = await PDFDocument.create();

  for (const row of ordered) {
    if (!row.fileUrl) {
      const err = new Error(`Order service document ${row.id} has no file_url`);
      err.statusCode = constants.HTTP_STATUS.BAD_REQUEST;
      throw err;
    }
    await appendRemoteFileToMerged(merged, row.fileUrl, row.mimeType, row.fileNameOriginal);
  }

  await appendRemoteFileToMerged(merged, ltd.fileUrl, null, ltd.fileName);

  const bytes = await merged.save();
  const out = Buffer.from(bytes);
  if (!out.length) {
    const err = new Error('Merged PDF is empty');
    err.statusCode = constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    throw err;
  }
  return out;
}

module.exports = {
  A1_SUBS_DOCUMENT_TYPE,
  buildMergedPdfBuffer,
};
