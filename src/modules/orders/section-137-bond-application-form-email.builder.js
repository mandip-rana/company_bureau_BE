const brochureFileRepo = require('../../database/repositories/brochure-file.repository');

const SECTION_137_BOND_AOS_KEY = 'section_137_bond_aos';
const APPLICATION_FORM_SENT_STAGE_KEY = 'application_form_sent_section_137_bond_aos';
const BOND_DOCS_BROCHURE_FOLDER = 'aos-documents';

const SECTION_137_BOND_APPLICATION_FORM_SENT_EMAIL_SUBJECT =
  'Non-EEA Director Bond Application – Documents for Completion';

/** Catalog keys ↔ default bundle context (bundled = with company formation). */
const SECTION_137_BOND_EMAIL_DOCUMENTS = Object.freeze([
  {
    key: 'registered_bond_form',
    queryKeys: ['registered_bond_form', 'reg_form'],
    fileName: 'BOND APPLICATION FORM (REGISTERED COMPANY).pdf',
    defaultFor: 'bundled',
    label: 'Bond Application Form (Registered Company)',
  },
  {
    key: 'non_registered_bond_form',
    queryKeys: ['non_registered_bond_form', 'non_reg_form'],
    fileName: 'BOND APPLICATION FORM (NON-REGISTERED COMPANY).pdf',
    defaultFor: 'standalone',
    label: 'Bond Application Form (Non-Registered Company)',
  },
  {
    key: 'bond_cover_letter',
    queryKeys: ['bond_cover_letter', 'cover_letter'],
    fileName: 'BOND COVER LETTER - TEMPLATE.doc',
    defaultFor: 'bundled',
    label: 'Bond Cover Letter Template',
  },
  {
    key: 'directors_letter',
    queryKeys: ['directors_letter', 'dir_letter'],
    fileName: 'DIRECTORS LETTER.docx',
    defaultFor: 'standalone',
    label: "Director's Letter",
  },
  {
    key: 'renewals_directors_letter',
    queryKeys: ['renewals_directors_letter', 'renew_dir_letter'],
    fileName: 'RENEWALS DIRECTORS LETTER.docx',
    defaultFor: 'standalone',
    label: "Renewals Director's Letter",
  },
]);

function normalizeFileName(name) {
  return String(name || '')
    .trim()
    .toLowerCase();
}

function parseBoolQuery(val, defaultValue) {
  if (val === undefined || val === null || val === '') return defaultValue;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  return defaultValue;
}

function resolveBondContext(isBundledWithFormation) {
  return isBundledWithFormation ? 'bundled' : 'standalone';
}

function defaultSelectedForContext(docDef, bondContext) {
  return docDef.defaultFor === bondContext;
}

function parseDocumentSelectionQuery(query, bondContext) {
  const q = query && typeof query === 'object' ? query : {};
  const selection = {};

  for (const doc of SECTION_137_BOND_EMAIL_DOCUMENTS) {
    let raw;
    for (const queryKey of doc.queryKeys) {
      if (q[queryKey] !== undefined && q[queryKey] !== '') {
        raw = q[queryKey];
        break;
      }
    }
    selection[doc.key] = parseBoolQuery(raw, defaultSelectedForContext(doc, bondContext));
  }

  return selection;
}

function parseDocIdsQuery(query) {
  const q = query && typeof query === 'object' ? query : {};
  const raw = q.doc_ids ?? q.docIds ?? q.brochure_ids ?? q.brochureIds;
  if (raw == null || String(raw).trim() === '') return null;
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function indexBrochureRowsByFileName(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const key = normalizeFileName(row.fileName);
    if (!key || map.has(key)) continue;
    map.set(key, row);
  }
  return map;
}

function resolveCatalogBrochure(docDef, byFileName) {
  const row = byFileName.get(normalizeFileName(docDef.fileName));
  if (!row) return null;
  return {
    id: row.id ?? null,
    fileName: row.fileName ?? docDef.fileName,
    fileUrl: row.fileUrl ?? null,
    folder: row.folder ?? BOND_DOCS_BROCHURE_FOLDER,
  };
}

function buildDocumentChecklist(docDefs, byFileName, selectionByKey) {
  return docDefs.map((docDef) => {
    const brochure = resolveCatalogBrochure(docDef, byFileName);
    const selected = selectionByKey[docDef.key] === true;
    return {
      key: docDef.key,
      label: docDef.label,
      file_name: docDef.fileName,
      bundle_type: docDef.defaultFor,
      suggested: defaultSelectedForContext(docDef, docDef.defaultFor),
      selected,
      available: Boolean(brochure?.fileUrl),
      brochure_id: brochure?.id ?? null,
      file_url: brochure?.fileUrl ?? null,
    };
  });
}

function applyDocIdsSelection(checklist, docIds) {
  if (!Array.isArray(docIds) || docIds.length === 0) return checklist;
  const idSet = new Set(docIds.map((id) => String(id).trim().toLowerCase()));
  return checklist.map((row) => ({
    ...row,
    selected: row.brochure_id != null && idSet.has(String(row.brochure_id).trim().toLowerCase()),
  }));
}

function selectedAttachments(checklist) {
  return checklist
    .filter((row) => row.selected && row.file_url)
    .map((row) => ({
      key: row.key,
      label: row.label,
      file_name: row.file_name,
      file_url: row.file_url,
      brochure_id: row.brochure_id,
    }));
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildSection137BondApplicationFormSentEmailBody(clientName, attachments) {
  const name = clientName != null && String(clientName).trim() ? String(clientName).trim() : 'Client';
  const docs = Array.isArray(attachments) ? attachments : [];

  const docLinesText = docs.length
    ? docs.map((d) => `- ${d.file_name || d.label || 'Document'}`).join('\n')
    : '- (No documents selected)';

  const docLinesHtml = docs.length
    ? `<ul>${docs
        .map((d) => {
          const label = d.file_name || d.label || 'Document';
          const url = d.file_url ? String(d.file_url).trim() : '';
          const item = url
            ? `<a href="${escapeHtmlAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtmlAttr(label)}</a>`
            : escapeHtmlAttr(label);
          return `<li>${item}</li>`;
        })
        .join('')}</ul>`
    : '<p><em>(No documents selected)</em></p>';

  const text = `Dear ${name},

Please find attached the Non-EEA Director Bond application documents required to proceed with your Section 137 Revenue Bond application.

${docLinesText}

Kindly complete, sign, and return all required documents along with any supporting information requested in the application pack.

Once we receive the completed documentation, we will review the application and proceed with submission to Aviva for processing.

If you have any questions or require assistance completing the documents, please let us know.

Kind regards,
Company Bureau - COSEC Team`;

  const html = `Dear ${escapeHtmlAttr(name)},<br><br>
Please find attached the Non-EEA Director Bond application documents required to proceed with your Section 137 Revenue Bond application.<br><br>
${docLinesHtml}
<br>
Kindly complete, sign, and return all required documents along with any supporting information requested in the application pack.<br><br>
Once we receive the completed documentation, we will review the application and proceed with submission to Aviva for processing.<br><br>
If you have any questions or require assistance completing the documents, please let us know.<br><br>
Kind regards,<br>
Company Bureau - COSEC Team`;

  return { text, html };
}

function checklistToFlagMap(checklist, bondContext) {
  const suggested = {};
  const active = {};
  for (const row of checklist) {
    suggested[row.key] = row.bundle_type === bondContext;
    active[row.key] = row.selected === true;
  }
  return { suggested, active };
}

async function loadBondDocsBrochureIndex(dbClient) {
  const rows = await brochureFileRepo.listByFolder(dbClient, BOND_DOCS_BROCHURE_FOLDER);
  return indexBrochureRowsByFileName(rows);
}

function composeSection137BondApplicationFormSentEmailPackage({
  clientName,
  isBundledWithFormation,
  query = {},
  brochureByFileName = new Map(),
}) {
  const bondContext = resolveBondContext(isBundledWithFormation);
  let selectionByKey = parseDocumentSelectionQuery(query, bondContext);

  let checklist = buildDocumentChecklist(
    SECTION_137_BOND_EMAIL_DOCUMENTS,
    brochureByFileName,
    selectionByKey
  );

  const docIds = parseDocIdsQuery(query);
  if (docIds) {
    checklist = applyDocIdsSelection(checklist, docIds);
    selectionByKey = Object.fromEntries(checklist.map((row) => [row.key, row.selected]));
  }

  const attachments = selectedAttachments(checklist);
  const { text, html } = buildSection137BondApplicationFormSentEmailBody(clientName, attachments);
  const flags = checklistToFlagMap(checklist, bondContext);

  return {
    subject: SECTION_137_BOND_APPLICATION_FORM_SENT_EMAIL_SUBJECT,
    message: text,
    message_body: html,
    message_text: text,
    bond_context: bondContext,
    is_bundled_with_formation: isBundledWithFormation,
    document_checklist: checklist,
    attachments,
    flags,
    query_hint:
      'Toggle documents via query keys: reg_form, non_reg_form, cover_letter, dir_letter, renew_dir_letter (true/false). Or pass doc_ids as comma-separated brochure UUIDs.',
  };
}

module.exports = {
  SECTION_137_BOND_AOS_KEY,
  APPLICATION_FORM_SENT_STAGE_KEY,
  BOND_DOCS_BROCHURE_FOLDER,
  SECTION_137_BOND_APPLICATION_FORM_SENT_EMAIL_SUBJECT,
  SECTION_137_BOND_EMAIL_DOCUMENTS,
  loadBondDocsBrochureIndex,
  composeSection137BondApplicationFormSentEmailPackage,
  buildSection137BondApplicationFormSentEmailBody,
};
