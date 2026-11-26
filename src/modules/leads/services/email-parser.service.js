/**
 * Parses email body text to extract enquiry fields.
 * Form source: "companyformation.ie-contact us" -> "contact us", "companyformation.ie-company check" -> "company check", else "unknown".
 * Handles HTML bodies: block elements become newlines so structured format (company, name, email, phone, source) is detected.
 */

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_REGEX = /\b(\+?\d[\d\s-]{7,15})\b/;

/**
 * Convert HTML to plain text with block elements as newlines so <p>...</p> and <div>...</div> become separate lines.
 */
function htmlToPlainText(html) {
  if (!html || typeof html !== 'string') return '';
  let text = html
    .replace(/<\s*\/p\s*>/gi, '\n')
    .replace(/<\s*\/div\s*>/gi, '\n')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/li\s*>/gi, '\n')
    .replace(/<\s*\/tr\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .replace(/\s*\n/g, '\n')
    .replace(/\n+/g, '\n')
    .trim();
}

function extractEmail(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(EMAIL_REGEX);
  return match ? match[0].trim() : null;
}

function extractPhone(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(PHONE_REGEX);
  return match ? match[1].replace(/\s+/g, ' ').trim() : null;
}

function deriveFormSource(text) {
  if (!text || typeof text !== 'string') return 'Contact Us';
  const lower = text.toLowerCase().replace(/\s*-\s*/g, '-');
  if (lower.includes('companyformation.ie-contact') || lower.includes('contact us'))
    return 'Contact Us';
  if (lower.includes('companyformation.ie-company') || lower.includes('company check'))
    return 'Company Check';
  if (lower.includes('companyformation.ie-newsletter') || lower.includes('newsletter'))
    return 'News letter';

  return 'Contact Us';
}

/**
 * Parse lead email body: first non-empty line = company, second = full name, then email/phone/source from body.
 * Optional fields (email, phone, source) may be missing; trim all; do not break.
 */
function parseStructuredLeadBody(text) {
  const blocks = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const companyName = (blocks[0] || 'TBD').trim().slice(0, 255);
  const fullName = (blocks[1] || '').trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || null;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ').trim() : null;
  const email = extractEmail(text);
  const phone = extractPhone(text);
  const formSource = deriveFormSource(text);
  return {
    companyName: companyName || 'TBD',
    firstName,
    lastName,
    email: email || null,
    phone: phone || null,
    source: 'Email',
    formSource,
  };
}

/**
 * Extract company name, lead name (split to first/last), email, phone, form_source from body.
 * Body can be HTML (e.g. <p>company</p><p>name</p>...); converted to plain text with newlines first.
 * Body format: first non-empty line = company_name, second = full_name; email/phone via regex; optional source.
 * Fallback to heuristic parse when structured format not applicable.
 */
function parseEmailBody(body) {
  const raw = typeof body === 'string' ? body : body && body.content ? body.content : '';
  const text = raw.trim().startsWith('<')
    ? htmlToPlainText(raw)
    : raw.replace(/<[^>]+>/g, ' ').trim();
  const blocks = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (blocks.length >= 2) {
    return parseStructuredLeadBody(text);
  }

  const textNormalized = text.replace(/\s+/g, ' ').trim();
  const email = extractEmail(textNormalized);
  const phone = extractPhone(textNormalized);
  const formSource = deriveFormSource(textNormalized);
  let companyName = 'TBD';
  let leadName = '';
  const lines = textNormalized
    .split(/\n|\.|:/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.includes('company') && !lower.startsWith('http') && line.length < 200) {
      const withoutLabel = line
        .replace(/^(company|company name|business name)\s*:?\s*/i, '')
        .trim();
      if (withoutLabel && withoutLabel.length > 0 && withoutLabel.length < 255) {
        companyName = withoutLabel;
        break;
      }
    }
  }
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (
      (lower.includes('name') || lower.includes('contact')) &&
      line.length < 150 &&
      !line.includes('@')
    ) {
      const withoutLabel = line.replace(/^(name|contact|full name|your name)\s*:?\s*/i, '').trim();
      if (withoutLabel && withoutLabel.length > 0) {
        leadName = withoutLabel;
        break;
      }
    }
  }
  if (!leadName && email) {
    const beforeAt = email.split('@')[0];
    if (beforeAt) leadName = beforeAt.replace(/[._]/g, ' ');
  }
  const nameParts = (leadName || ' ').trim().split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || null;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : nameParts[0] ? null : null;

  return {
    companyName,
    firstName: firstName || null,
    lastName: lastName || null,
    email,
    phone: phone || null,
    source: 'Email',
    formSource,
  };
}

module.exports = { parseEmailBody, htmlToPlainText, extractEmail, extractPhone, deriveFormSource };
