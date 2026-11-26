/**
 * Build Outlook-like message body for display: file attachment strip + inline cid images.
 * Original Graph body is unchanged; bodyDisplay is for CRM rendering.
 */

const outlookService = require('../../../integrations/outlook/outlook.service');
const logger = require('../../../infrastructure/logger/logger');

const INLINE_EMBED_MAX_BYTES = 2 * 1024 * 1024;

function extractBodyHtml(message) {
  if (!message) return '';
  const body = message.body;
  if (typeof body === 'string') return body;
  if (body && typeof body.content === 'string') return body.content;
  return '';
}

function attachmentDownloadPath(mailboxId, messageId, attachmentId) {
  return `/api/v1/outlook-mail/mailboxes/${mailboxId}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/download`;
}

function normalizeContentId(contentId) {
  if (!contentId) return '';
  return String(contentId).replace(/^<|>$/g, '').trim();
}

function replaceCidReferences(html, contentId, replacement) {
  if (!html || !contentId || !replacement) return html;
  const cid = normalizeContentId(contentId);
  const escaped = cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html
    .replace(new RegExp(`cid:${escaped}`, 'gi'), replacement)
    .replace(new RegExp(`cid:&lt;${escaped}&gt;`, 'gi'), replacement)
    .replace(new RegExp(`cid:<${escaped}>`, 'gi'), replacement);
}

function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFileAttachmentsHtml(fileAttachments, mailboxId, messageId) {
  if (!Array.isArray(fileAttachments) || fileAttachments.length === 0) return '';
  const items = fileAttachments
    .map((att) => {
      const href = attachmentDownloadPath(mailboxId, messageId, att.id);
      const name = escapeHtml(att.name || 'Attachment');
      const size = formatFileSize(att.size);
      const type = escapeHtml(att.contentType || 'application/octet-stream');
      return (
        `<a href="${href}" data-attachment-id="${escapeHtml(att.id)}" ` +
        `data-content-type="${type}" ` +
        `style="display:flex;align-items:center;gap:10px;padding:10px 12px;margin-bottom:8px;` +
        `border:1px solid #e1e1e1;border-radius:8px;text-decoration:none;color:inherit;max-width:420px">` +
        `<span style="font-size:18px">📎</span>` +
        `<span style="flex:1;min-width:0">` +
        `<span style="display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name}</span>` +
        (size ? `<span style="display:block;font-size:12px;color:#666">${size}</span>` : '') +
        `</span></a>`
      );
    })
    .join('');
  return `<div class="cb-email-file-attachments" data-outlook-file-attachments="true" style="margin:0 0 16px">${items}</div>`;
}

async function readStreamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function fetchInlineImageDataUrl(access, mailboxEmail, messageId, attachment) {
  if (!attachment?.id) return null;
  if (!(attachment.contentType || '').toLowerCase().startsWith('image/')) return null;
  if (attachment.size != null && attachment.size > INLINE_EMBED_MAX_BYTES) return null;

  const { stream, contentType } = await outlookService.getAttachmentContentWithToken(
    access.accessToken,
    mailboxEmail,
    messageId,
    attachment.id
  );
  const buf = await readStreamToBuffer(stream);
  if (buf.length > INLINE_EMBED_MAX_BYTES) return null;
  const mime = attachment.contentType || contentType || 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

/**
 * @param {object} message - Graph message shape from getMessageWithToken
 * @param {Array} attachments - from getMessageAttachmentsWithToken
 * @param {{ accessToken: string, mailboxEmail: string }} access
 * @param {string} mailboxId - CRM mailbox uuid
 * @param {string} messageId - Graph message id
 */
async function buildMessageDisplay(message, attachments, access, mailboxId, messageId) {
  const list = Array.isArray(attachments) ? attachments : [];
  const fileAttachments = list.filter((a) => !a.isInline);
  const inlineAttachments = list.filter((a) => a.isInline);

  let html = extractBodyHtml(message);

  for (const att of inlineAttachments) {
    if (!att.contentId) continue;
    let replacement = attachmentDownloadPath(mailboxId, messageId, att.id);
    try {
      const dataUrl = await fetchInlineImageDataUrl(
        access,
        access.mailboxEmail,
        messageId,
        att
      );
      if (dataUrl) replacement = dataUrl;
    } catch (err) {
      logger.debug('inline image embed failed, using download path', { error: err.message });
    }
    html = replaceCidReferences(html, att.contentId, replacement);
  }

  const fileBlock = buildFileAttachmentsHtml(fileAttachments, mailboxId, messageId);
  const displayHtml = fileBlock + html;

  return {
    fileAttachments,
    inlineAttachments,
    bodyDisplay: {
      contentType: 'html',
      content: displayHtml,
    },
  };
}

module.exports = {
  buildMessageDisplay,
  attachmentDownloadPath,
  extractBodyHtml,
};
