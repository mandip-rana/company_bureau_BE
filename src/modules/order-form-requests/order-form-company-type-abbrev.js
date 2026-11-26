/**
 * Derive a short company-type code (e.g. LTD, DAC, CLG) from Gravity / CRM dropdown labels.
 * Full label stays in `company_type`; use `company_type_abbrev` for UI copy and AML hints.
 */

function strPick(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return String(raw.company_type || raw.label || '').trim();
  }
  return String(raw).trim();
}

/**
 * @param {unknown} raw - string label or `{ company_type, label }`
 * @returns {string|null} e.g. "LTD", "DAC", "CLG"
 */
function extractCompanyTypeAbbrevFromLabel(raw) {
  const s0 = strPick(raw);
  if (!s0) return null;
  const beforePipe = s0.includes('|') ? s0.split('|')[0].trim() : s0;
  if (!beforePipe) return null;
  const paren = beforePipe.match(/\(\s*([A-Za-z]{2,10})\s*\)/);
  if (paren) return String(paren[1]).toUpperCase();
  const fb = beforePipe.match(/\b(LTD|LLP|PLC|DAC|CLG|UG)\b/i);
  if (fb) return fb[1].toUpperCase();
  return null;
}

module.exports = {
  extractCompanyTypeAbbrevFromLabel,
};
