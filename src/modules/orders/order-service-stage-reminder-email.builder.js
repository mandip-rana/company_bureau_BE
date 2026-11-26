function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Reminder HTML: original stage email body + current document links from DB.
 */
function buildOrderServiceStageReminderHtml({
  clientDisplayName,
  stageName,
  actionType,
  originalMessageBodyHtml,
  documents,
}) {
  const name = escapeHtml(clientDisplayName || 'Client');
  const stage = escapeHtml(stageName || 'this order stage');
  const act = escapeHtml(actionType || 'UPDATE');
  const intro = `<p style="color:#444;font-family:system-ui,sans-serif;">Hello ${name},</p>
<p style="color:#444;font-family:system-ui,sans-serif;">This is a scheduled reminder regarding <strong>${stage}</strong> (action: <strong>${act}</strong>).</p>
<hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />`;

  let docBlock = '';
  if (Array.isArray(documents) && documents.length) {
    const items = documents
      .map((d) => {
        const url = escapeHtml(d.fileUrl || '');
        const title = escapeHtml(d.title || 'Document');
        return `<li style="margin:6px 0;"><a href="${url}">${title}</a></li>`;
      })
      .join('');
    docBlock = `<div style="margin-top:20px;font-family:system-ui,sans-serif;">
  <p style="font-weight:600;color:#222;">Documents</p>
  <ul style="padding-left:18px;">${items}</ul>
</div>`;
  }

  return `${intro}<div style="font-family:system-ui,sans-serif;">${originalMessageBodyHtml || ''}</div>${docBlock}`;
}

function reminderSubjectFromOriginal(originalSubject) {
  const s = String(originalSubject || '').trim();
  return s ? `Reminder: ${s}` : 'Reminder: order update';
}

function htmlToPlainReminder(clientName, stageName, html) {
  const stripped = String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${clientName}: reminder for ${stageName || 'your stage'}. ${stripped}`.slice(0, 8000);
}

module.exports = {
  buildOrderServiceStageReminderHtml,
  reminderSubjectFromOriginal,
  htmlToPlainReminder,
};
