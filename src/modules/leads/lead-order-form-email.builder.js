/**
 * HTML email preview for sending order form links to leads.
 */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

function resolveLeadSalutationName(lead) {
  if (!lead || typeof lead !== 'object') return 'there';
  const first = String(lead.firstName || lead.first_name || '').trim();
  if (first) return first;
  const full = [lead.firstName || lead.first_name, lead.lastName || lead.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (full) return full;
  const company = String(lead.companyName || lead.company_name || '').trim();
  if (company) return company;
  return 'there';
}

function buildOrderFormsHtmlBlock(orderForms) {
  const forms = Array.isArray(orderForms) ? orderForms.filter((f) => f && f.link) : [];
  if (forms.length === 0) {
    return `<p>Please find the Order Form for our company services. Kindly review the document and complete the required details so that we can proceed with the next steps.</p>`;
  }
  if (forms.length === 1) {
    const form = forms[0];
    const label = escapeHtml(form.name || 'Order Form');
    const href = escapeAttr(form.link);
    return `<p>Please find the Order Form for our company services below. Kindly review the document and complete the required details so that we can proceed with the next steps.</p>
<p><a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a></p>`;
  }
  const items = forms
    .map((form) => {
      const label = escapeHtml(form.name || 'Order Form');
      const href = escapeAttr(form.link);
      return `<li><a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a></li>`;
    })
    .join('');
  return `<p>Please find the Order Forms for our company services below. Kindly review each document and complete the required details so that we can proceed with the next steps.</p>
<ul style="margin: 12px 0; padding-left: 20px;">${items}</ul>`;
}

function buildLeadOrderFormEmailSubject() {
  return 'Order Form – Company Bureau';
}

/**
 * @param {object} params
 * @param {object} params.lead
 * @param {Array<{ id, name, link }>} params.orderForms
 * @returns {{ subject: string, message: string, message_body: string, lead_name: string }}
 */
function buildLeadOrderFormEmailPreview({ lead, orderForms = [] }) {
  const leadName = resolveLeadSalutationName(lead);
  const orderFormsBlock = buildOrderFormsHtmlBlock(orderForms);

  const message = `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
<p>Dear ${escapeHtml(leadName)},</p>
<p>Thank you for your interest in our services.</p>
${orderFormsBlock}
<p>If you have any questions or require any assistance while completing the form, please feel free to get in touch. We will be happy to assist you.</p>
<p>Kind regards,<br>
Company Bureau – Formation Team</p>
</body>
</html>`;

  return {
    subject: buildLeadOrderFormEmailSubject(),
    message,
    message_body: message,
    lead_name: leadName,
  };
}

module.exports = {
  buildLeadOrderFormEmailPreview,
  buildLeadOrderFormEmailSubject,
  buildOrderFormsHtmlBlock,
  resolveLeadSalutationName,
};
