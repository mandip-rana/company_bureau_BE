/**
 * GDPR: mask a small set of client PII fields in structured log output only.
 * Does not alter API responses, DB writes, or application data.
 */

/** Reserved log envelope keys — not scanned for PII masking (message/msg/stack still sanitized). */
const RESERVED_META_KEYS = new Set([
  'level',
  'message',
  'msg',
  'timestamp',
  'time',
  'service',
  'label',
  'stack',
  'splat',
  'pid',
  'hostname',
  'name',
  'v',
  'environment',
  'module',
  'requestId',
  'correlationId',
  'actorType',
  'actorId',
  'userId',
  'durationMs',
]);

const WINSTON_META_KEYS = RESERVED_META_KEYS;

/** Normalized key → mask kind: `email` | `id` | `redact` */
const SENSITIVE_KEY_MASK = new Map(
  [
    // Email
    ['email', 'email'],
    ['clientemail', 'email'],
    ['contactemail', 'email'],
    ['mailboxemail', 'email'],
    ['mailbox', 'email'],
    ['senderemail', 'email'],
    ['recipientemail', 'email'],
    ['replyto', 'email'],
    // PPSN
    ['ppsn', 'id'],
    ['pps', 'id'],
    ['ppsnumber', 'id'],
    // IPN
    ['ipn', 'id'],
    ['ipnnumber', 'id'],
    // Company registration / CRO number
    ['companyno', 'id'],
    ['companynumber', 'id'],
    ['companyregistrationnumber', 'id'],
    ['registrationnumber', 'id'],
    ['regnumber', 'id'],
    ['cronumber', 'id'],
    // Phone (client contact)
    ['phone', 'id'],
    ['phonenumber', 'id'],
    ['clientphone', 'id'],
    // Credentials — never partial-mask
    ['password', 'redact'],
    ['passwordhash', 'redact'],
    ['refreshtoken', 'redact'],
    ['accesstoken', 'redact'],
    ['authorization', 'redact'],
    ['secret', 'redact'],
    ['cookie', 'redact'],
    ['cookies', 'redact'],
    ['jwt', 'redact'],
    ['token', 'redact'],
    ['apikey', 'redact'],
    ['clientsecret', 'redact'],
    ['client_secret', 'redact'],
    ['creditcard', 'redact'],
    ['cardnumber', 'redact'],
    ['bankdetails', 'redact'],
    ['bankaccount', 'redact'],
  ].map(([k, v]) => [k, v])
);

const EMAIL_IN_TEXT_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

function normalizeLogKey(key) {
  return String(key || '')
    .replace(/[_-]/g, '')
    .toLowerCase();
}

function maskKindForKey(key) {
  return SENSITIVE_KEY_MASK.get(normalizeLogKey(key)) || null;
}

/**
 * REG767666 → RE******66 (first 2 + asterisks + last 2).
 */
function maskIdentifier(value) {
  const s = value == null ? '' : String(value).trim();
  if (!s) return s;
  if (s.length <= 4) return '*'.repeat(s.length);
  const head = s.slice(0, 2);
  const tail = s.slice(-2);
  const stars = '*'.repeat(Math.max(s.length - 4, 1));
  return `${head}${stars}${tail}`;
}

function maskEmail(value) {
  const s = value == null ? '' : String(value).trim();
  if (!s) return s;
  const at = s.indexOf('@');
  if (at <= 0) return maskIdentifier(s);
  const local = s.slice(0, at);
  const domain = s.slice(at);
  if (local.length <= 2) return `**${domain}`;
  const stars = '*'.repeat(Math.max(local.length - 2, 2));
  return `${local.slice(0, 2)}${stars}${domain}`;
}

function maskScalar(value, kind) {
  if (value == null) return value;
  if (kind === 'redact') return '[REDACTED]';
  if (kind === 'email') return maskEmail(value);
  return maskIdentifier(value);
}

function sanitizeLogString(str) {
  if (typeof str !== 'string' || !str) return str;
  return str.replace(EMAIL_IN_TEXT_RE, (email) => maskEmail(email));
}

function sanitizeLogValue(value, keyHint = null) {
  const kind = keyHint ? maskKindForKey(keyHint) : null;

  if (value == null) return value;

  if (kind) {
    if (Array.isArray(value)) {
      return value.map((item) => maskScalar(item, kind));
    }
    if (typeof value === 'object') {
      return sanitizeLogObject(value);
    }
    return maskScalar(value, kind);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item));
  }

  if (typeof value === 'object') {
    return sanitizeLogObject(value);
  }

  return value;
}

function sanitizeLogObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj;
  if (Buffer.isBuffer(obj)) return '[Buffer]';

  const out = Array.isArray(obj) ? [] : {};
  for (const [key, val] of Object.entries(obj)) {
    if (Array.isArray(out)) {
      out.push(sanitizeLogValue(val, key));
    } else {
      out[key] = sanitizeLogValue(val, key);
    }
  }
  return out;
}

/**
 * Sanitize a Winston log info object (mutates copy).
 * @param {object} info
 * @returns {object}
 */
function sanitizeLogInfo(info) {
  if (!info || typeof info !== 'object') return info;

  const out = { ...info };

  for (const key of Object.keys(out)) {
    if (RESERVED_META_KEYS.has(key)) {
      if ((key === 'message' || key === 'msg') && typeof out[key] === 'string') {
        out[key] = sanitizeLogString(out[key]);
      } else if (key === 'stack' && typeof out.stack === 'string') {
        out.stack = sanitizeLogString(out.stack);
      }
      continue;
    }
    out[key] = sanitizeLogValue(out[key], key);
  }

  return out;
}

function isLogRedactionEnabled() {
  const raw = process.env.LOG_REDACT;
  if (raw === undefined || raw === null || String(raw).trim() === '') return true;
  const s = String(raw).trim().toLowerCase();
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return true;
}

module.exports = {
  sanitizeLogInfo,
  sanitizeLogValue,
  sanitizeLogString,
  maskIdentifier,
  maskEmail,
  isLogRedactionEnabled,
  RESERVED_META_KEYS,
};
