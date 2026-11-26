const emailParserService = require('../../leads/services/email-parser.service');
const emailBodySnapshot = require('./email-body-snapshot.service');
const outlookEmailConfig = require('../../../config/outlook-email.config');
const emailBodyResolver = require('./email-body-resolver.service');

function getRowTextForDetection(row) {
  if (outlookEmailConfig.isMetadataOnlyStorage()) {
    const preview = row.bodyPreview || row.body_preview || '';
    return `${row.subject || ''} ${preview}`.trim();
  }
  const snap = emailBodySnapshot.getDisplayTextFromRow(row);
  return `${row.subject || ''} ${snap}`.trim();
}

function rowHasPersistedBodyContent(row) {
  if (!row) return false;
  if (row.parsedLeadSnapshot && typeof row.parsedLeadSnapshot === 'object') return true;
  if (row.bodySnapshot || row.body_snapshot) return true;
  if (row.body) return true;
  return false;
}

async function resolveRowBodyText(row, userId = null) {
  const local = emailBodySnapshot.getDisplayTextFromRow(row) || (row.body && String(row.body)) || '';
  if (!outlookEmailConfig.isMetadataOnlyStorage() && local) return local;
  if (rowHasPersistedBodyContent(row) && local) return local;
  const graphText = await emailBodyResolver.fetchFullBodyTextForRow(row, userId);
  return graphText || local || '';
}

function isSystemEmailSubjectOrBody(row) {
  const combined = getRowTextForDetection(row).toLowerCase();
  const sub = (row.subject && String(row.subject).trim().toLowerCase()) || '';
  return (
    sub.includes('lead') ||
    sub.includes('new enquiry') ||
    combined.includes('contact form') ||
    sub.includes('company formation')
  );
}

function parseLeadFieldsFromRow(row) {
  if (row.parsedLeadSnapshot && typeof row.parsedLeadSnapshot === 'object') {
    return { ...row.parsedLeadSnapshot };
  }
  const text =
    emailBodySnapshot.getDisplayTextFromRow(row) || (row.body && String(row.body)) || '';
  return emailParserService.parseEmailBody(text);
}

async function parseLeadFieldsFromRowAsync(row, userId = null) {
  if (row.parsedLeadSnapshot && typeof row.parsedLeadSnapshot === 'object') {
    return { ...row.parsedLeadSnapshot };
  }
  const text = await resolveRowBodyText(row, userId);
  return emailParserService.parseEmailBody(text);
}

function noteTextFromRow(row) {
  const raw = emailBodySnapshot.getDisplayTextFromRow(row) || row.body || '';
  if (!raw) return '';
  return typeof raw === 'string' && raw.trim().startsWith('<')
    ? emailParserService.htmlToPlainText(raw)
    : String(raw)
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function noteTextFromRowAsync(row, userId = null) {
  const raw = await resolveRowBodyText(row, userId);
  if (!raw) return '';
  return typeof raw === 'string' && raw.trim().startsWith('<')
    ? emailParserService.htmlToPlainText(raw)
    : String(raw)
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

module.exports = {
  getRowTextForDetection,
  isSystemEmailSubjectOrBody,
  parseLeadFieldsFromRow,
  parseLeadFieldsFromRowAsync,
  noteTextFromRow,
  noteTextFromRowAsync,
  resolveRowBodyText,
};
