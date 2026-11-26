const crypto = require('crypto');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Trim and stringify an entity id (UUID). Returns null for empty input.
 * @param {unknown} value
 * @returns {string|null}
 */
function normalizeId(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  return s || null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidId(value) {
  const s = normalizeId(value);
  return s != null && UUID_REGEX.test(s);
}

/**
 * Deduplicated list of valid UUID strings.
 * @param {unknown} values
 * @returns {string[]}
 */
function normalizeIds(values) {
  if (!Array.isArray(values)) return [];
  const out = [];
  const seen = new Set();
  for (const v of values) {
    const s = normalizeId(v);
    if (!s || !isValidId(s) || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/**
 * Parse role/entity id lists from body or query (array, JSON array string, comma-separated).
 * @param {unknown} value
 * @returns {string[]}
 */
function normalizeIdsFromInput(value) {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return normalizeIds(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        return Array.isArray(arr) ? normalizeIds(arr) : [];
      } catch (_) {
        return [];
      }
    }
    return normalizeIds(
      trimmed
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    );
  }
  const single = parseOptionalId(value);
  return single ? [single] : [];
}

/**
 * @param {unknown} value
 * @param {string} [label]
 * @returns {string}
 */
function requireId(value, label = 'id') {
  const s = normalizeId(value);
  if (!s || !isValidId(s)) {
    const err = new Error(`Invalid ${label}`);
    err.statusCode = 400;
    throw err;
  }
  return s;
}

/**
 * @param {unknown} value
 * @returns {string|null}
 */
function parseOptionalId(value) {
  if (value == null || value === '') return null;
  const s = normalizeId(value);
  if (!s || !isValidId(s)) return null;
  return s;
}

/** Alias for route/query/body params. */
const parseRouteId = requireId;

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameId(a, b) {
  const sa = normalizeId(a);
  const sb = normalizeId(b);
  if (!sa || !sb) return false;
  return sa === sb;
}

/**
 * Stable Map/Set key for entity ids.
 * @param {unknown} value
 * @returns {string|null}
 */
function idKey(value) {
  const s = normalizeId(value);
  if (!s || !isValidId(s)) return null;
  return s;
}

/**
 * Positive int32 for pg_advisory_xact_lock from a UUID (or any string id).
 * @param {unknown} value
 * @returns {number}
 */
function advisoryLockKeyFromId(value) {
  const s = normalizeId(value) || '';
  const buf = crypto.createHash('sha256').update(s).digest();
  return Math.abs(buf.readInt32BE(0)) % 2147483647;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isPresentId(value) {
  return isValidId(value);
}

/**
 * AML HQ API numeric identifiers (client id, party id, session id, assessment id).
 * Not CRM entity UUIDs — use this instead of normalizeId / isValidId for external AML HQ ids.
 * @param {unknown} value
 * @returns {number|null}
 */
function normalizeAmlHqNumericId(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function sameAmlHqNumericId(a, b) {
  const na = normalizeAmlHqNumericId(a);
  const nb = normalizeAmlHqNumericId(b);
  return na != null && nb != null && na === nb;
}

/** Pagination / counts — not entity UUIDs. */
function parsePositiveInt(value, fallback = 1) {
  const n = parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return n;
}

/**
 * outlook_mailboxes.id may be UUID (migrated) or legacy SERIAL integer.
 * @param {unknown} value
 * @returns {string|number}
 */
function parseMailboxIdParam(value) {
  if (value == null || String(value).trim() === '') return null;
  const raw = String(value).trim();
  if (isValidId(raw)) return requireId(raw, 'mailbox_id');
  const n = parseInt(raw, 10);
  if (!Number.isNaN(n) && n > 0) return n;
  const err = new Error('Invalid mailbox_id');
  err.statusCode = 400;
  throw err;
}

const ORDER_CODE_PREFIX = 'ORD-';

/**
 * Format a sequential order display number as ORD-{n} (not derived from UUID primary key).
 * @param {unknown} orderNumber
 * @returns {string|null}
 */
function formatOrderCode(orderNumber) {
  if (orderNumber == null || orderNumber === '') return null;
  const raw = String(orderNumber).trim();
  const n = /^\d+$/.test(raw) ? Number(raw) : Number(String(raw).replace(/^ORD-/i, ''));
  if (!Number.isFinite(n) || n < 1) return null;
  return `${ORDER_CODE_PREFIX}${Math.floor(n)}`;
}

module.exports = {
  normalizeId,
  isValidId,
  isPresentId,
  normalizeIds,
  normalizeIdsFromInput,
  requireId,
  parseOptionalId,
  parseRouteId,
  parsePositiveInt,
  parseMailboxIdParam,
  sameId,
  idKey,
  advisoryLockKeyFromId,
  formatOrderCode,
  normalizeAmlHqNumericId,
  sameAmlHqNumericId,
};
