/**
 * HTML email for PA Mark As PA Client — reliance letter (optional) + tokenised application form.
 */

const { resolveLeadSalutationName } = require('./lead-order-form-email.builder');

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

function buildPaOnboardingEmailSubject({ hasRelianceLetter = false } = {}) {
  if (hasRelianceLetter) {
    return 'Action Required: Please Sign the Reliance Letter';
  }
  return 'Company Bureau — New Client Application';
}

function buildPaOnboardingDocumentsParagraph({
  onboardingForm,
  relianceLetter,
  tokenizedApplicationUrl,
}) {
  const links = [];
  if (tokenizedApplicationUrl && onboardingForm) {
    const label = escapeHtml(onboardingForm.fileName || 'New Client Application Form');
    links.push(
      `<a href="${escapeAttr(tokenizedApplicationUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
  }
  if (relianceLetter?.fileUrl) {
    const label = escapeHtml(relianceLetter.fileName || 'Letter of Reliance');
    links.push(
      `<a href="${escapeAttr(relianceLetter.fileUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
  }
  if (!links.length) return '';
  const joined =
    links.length === 1 ? links[0] : `${links.slice(0, -1).join(', ')} and ${links[links.length - 1]}`;
  return `<p>Please find the following documents for your reference: ${joined}.</p>`;
}

/**
 * Default PA onboarding marketing copy (Mark As PA Client).
 */
function buildPaOnboardingEmailHtml({
  lead,
  onboardingForm,
  relianceLetter,
  tokenizedApplicationUrl,
}) {
  const leadName = resolveLeadSalutationName(lead);
  const documentsBlock = buildPaOnboardingDocumentsParagraph({
    onboardingForm,
    relianceLetter,
    tokenizedApplicationUrl,
  });

  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
<div>
<p>Dear ${escapeHtml(leadName)},</p>
<p>Thank you for your interest in Company Bureau.</p>
<p>Company Bureau (<a href="https://www.companyformations.ie" target="_blank" rel="noopener noreferrer">www.companyformations.ie</a>) has been providing Company Formation and Company Secretarial services to Ireland&rsquo;s Legal &amp; Accounting Professionals since 1997. Our strong commitment to customer service combined with competitive pricing has made us a leading company in Ireland in this area.</p>
<p>Should you need to form a limited company for your clients, Company Bureau would be delighted to assist you.</p>
<p>Our formation service includes:</p>
<ul>
<li>Company registration number in 2&ndash;4 working days (guaranteed) &ndash; one of the fastest services in Ireland</li>
<li>Free expert Company Secretarial advice</li>
<li>Full corporate package including company seal, first board minutes, share certificates, and completed register</li>
<li>30 days credit on professional services</li>
<li>Online ordering facility via our Professional Advisor Portal</li>
</ul>
<p>We offer preferential rates on all services, with formation packages ranging from &euro;185 (Digital Package) to &euro;249 (Physical Package including company seal and RBO filing).</p>
${documentsBlock}
<p>In addition, we provide a comprehensive range of Company Secretarial services at competitive rates, including Voluntary Strike-Offs (&euro;299 + VAT), Share Transfers, Company Restorations, District Court Applications, and Amendments to the Constitution.</p>
<p>If you would like a quotation, to check company name availability, or to discuss next steps, please feel free to contact us at (01) 6461625 or via email at <a href="mailto:gary@companybureau.ie">gary@companybureau.ie</a> / <a href="mailto:glen@companybureau.ie">glen@companybureau.ie</a>.</p>
<p>Kind regards,<br>Company Bureau</p>
</div>
</body>
</html>`;
}

function replaceOnboardingApplicationLinksInBody(body, { onboardingForm, tokenizedApplicationUrl }) {
  let out = String(body || '');
  if (!out.trim() || !tokenizedApplicationUrl || !onboardingForm?.fileUrl) return out;

  const baseUrl = String(onboardingForm.fileUrl).trim().split('?')[0];
  const escapedBase = baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokenizedAttr = escapeAttr(tokenizedApplicationUrl);

  // Replace preview / stale token links from email editor with the live tokenised URL.
  out = out.replace(
    new RegExp(`href="[^"]*${escapedBase}[^"]*"`, 'gi'),
    `href="${tokenizedAttr}"`
  );
  out = out.replace(/preview-token-not-valid-for-submit/gi, () => {
    const tokenMatch = tokenizedApplicationUrl.match(/[?&]token=([^&]+)/i);
    return tokenMatch ? decodeURIComponent(tokenMatch[1]) : 'preview-token-not-valid-for-submit';
  });

  return out;
}

function mergePaOnboardingDocumentLinksIntoBody(
  body,
  { onboardingForm, relianceLetter, tokenizedApplicationUrl }
) {
  const trimmedBase = replaceOnboardingApplicationLinksInBody(body, {
    onboardingForm,
    tokenizedApplicationUrl,
  });
  const trimmed = String(trimmedBase || '').trim();

  const documentsBlock = buildPaOnboardingDocumentsParagraph({
    onboardingForm,
    relianceLetter,
    tokenizedApplicationUrl,
  });
  if (!documentsBlock) return trimmed;

  if (!trimmed) {
    return documentsBlock;
  }

  if (
    tokenizedApplicationUrl &&
    trimmed.includes(tokenizedApplicationUrl) &&
  trimmed.includes('Please find the following documents')
  ) {
    return trimmed;
  }

  const kindRegardsMatch = trimmed.match(/<p>\s*Kind regards/i) || trimmed.match(/Kind regards/i);
  if (kindRegardsMatch && kindRegardsMatch.index != null) {
    return `${trimmed.slice(0, kindRegardsMatch.index)}${documentsBlock}${trimmed.slice(kindRegardsMatch.index)}`;
  }

  return `${trimmed}\n${documentsBlock}`;
}

function buildPaOnboardingEmailPreview({
  lead,
  onboardingForm,
  relianceLetter,
  tokenizedApplicationUrl,
}) {
  const hasRelianceLetter = Boolean(relianceLetter?.fileUrl);
  const message = buildPaOnboardingEmailHtml({
    lead,
    onboardingForm,
    relianceLetter,
    tokenizedApplicationUrl,
  });
  return {
    subject: buildPaOnboardingEmailSubject({ hasRelianceLetter }),
    message,
    message_body: message,
    lead_name: resolveLeadSalutationName(lead),
    has_reliance_letter: hasRelianceLetter,
  };
}

module.exports = {
  buildPaOnboardingEmailSubject,
  buildPaOnboardingDocumentsParagraph,
  buildPaOnboardingEmailHtml,
  mergePaOnboardingDocumentLinksIntoBody,
  buildPaOnboardingEmailPreview,
};
