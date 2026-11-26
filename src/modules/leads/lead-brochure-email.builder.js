/**
 * HTML email preview for sending brochure (and optional order form) links to leads.
 */

const {
  resolveLeadSalutationName,
  buildOrderFormsHtmlBlock,
} = require('./lead-order-form-email.builder');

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

function buildBrochuresHtmlBlock(brochures) {
  const items = Array.isArray(brochures) ? brochures.filter((b) => b && b.fileUrl) : [];
  if (items.length === 0) {
    return `<p>Please find our service brochure, which provides detailed information about our company services, including the available options, process overview, and key requirements.</p>`;
  }
  if (items.length === 1) {
    const brochure = items[0];
    const label = escapeHtml(brochure.fileName || 'Service Brochure');
    const href = escapeAttr(brochure.fileUrl);
    return `<p>Please find the brochure below, which provides detailed information about our company services, including the available options, process overview, and key requirements.</p>
<p><a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a></p>`;
  }
  const listItems = items
    .map((brochure) => {
      const label = escapeHtml(brochure.fileName || 'Service Brochure');
      const href = escapeAttr(brochure.fileUrl);
      return `<li><a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a></li>`;
    })
    .join('');
  return `<p>Please find the brochures below, which provide detailed information about our company services, including the available options, process overview, and key requirements.</p>
<ul style="margin: 12px 0; padding-left: 20px;">${listItems}</ul>`;
}

function buildClosingParagraph({ hasBrochures, hasOrderForms }) {
  if (hasBrochures && hasOrderForms) {
    return `<p>Should you have any questions while reviewing the brochure or completing the order form(s), or if you wish to discuss the next steps, please feel free to get in touch. We would be happy to assist you.</p>`;
  }
  if (hasOrderForms) {
    return `<p>If you have any questions or require any assistance while completing the form, please feel free to get in touch. We will be happy to assist you.</p>`;
  }
  return `<p>Should you have any questions or wish to discuss the next steps, please feel free to get in touch. We would be happy to assist you.</p>`;
}

function buildLeadBrochureEmailSubject({ hasOrderForms }) {
  if (hasOrderForms) {
    return 'Brochure & Order Form – Company Bureau';
  }
  return 'Service Brochure – Company Bureau';
}

/**
 * @param {object} params
 * @param {object} params.lead
 * @param {Array<{ id, fileName, fileUrl }>} params.brochures
 * @param {Array<{ id, name, link }>} [params.orderForms]
 * @returns {{ subject: string, message: string, message_body: string, lead_name: string }}
 */
function buildLeadBrochureEmailPreview({ lead, brochures = [], orderForms = [] }) {
  const leadName = resolveLeadSalutationName(lead);
  const hasBrochures = Array.isArray(brochures) && brochures.some((b) => b && b.fileUrl);
  const hasOrderForms = Array.isArray(orderForms) && orderForms.some((f) => f && f.link);

  const brochureBlock = buildBrochuresHtmlBlock(brochures);
  const orderFormBlock = hasOrderForms ? buildOrderFormsHtmlBlock(orderForms) : '';
  const closingBlock = buildClosingParagraph({ hasBrochures, hasOrderForms });

  const message = `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
<p>Dear ${escapeHtml(leadName)},</p>
<p>Thank you for your interest in our services.</p>
${brochureBlock}
${orderFormBlock}
${closingBlock}
<p>Kind regards,<br>
Company Bureau – Formation Team</p>
</body>
</html>`;

  return {
    subject: buildLeadBrochureEmailSubject({ hasOrderForms }),
    message,
    message_body: message,
    lead_name: leadName,
  };
}

module.exports = {
  buildLeadBrochureEmailPreview,
  buildLeadBrochureEmailSubject,
};
