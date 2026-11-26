const crypto = require('crypto');

const PREFIX = 'aml:v1:';
const ALGO = 'aes-256-gcm';
const IV_LEN = 16;
const AUTH_TAG_LEN = 16;
const KEY_LEN = 32;

function parseKeyMaterial() {
  const k = process.env.AML_TOKEN_ENCRYPTION_KEY;
  if (!k || !String(k).trim()) return null;
  const s = String(k).trim();
  let buf;
  if (/^[0-9a-fA-F]{64}$/.test(s)) {
    buf = Buffer.from(s, 'hex');
  } else {
    buf = Buffer.from(s, 'base64');
  }
  if (buf.length !== KEY_LEN) {
    throw new Error(
      'AML_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 44-char base64)'
    );
  }
  return buf;
}

function isProduction() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function plaintextAllowed() {
  return String(process.env.AML_ALLOW_PLAINTEXT_TOKENS || '').toLowerCase() === 'true';
}

/**
 * @returns {string|null} Human-readable reason AML tokens cannot be stored in this environment, or null if OK.
 */
function getAmlTokenStorageBlocker() {
  if (plaintextAllowed()) return null;
  if (!isProduction()) return null;
  try {
    const key = parseKeyMaterial();
    if (key) return null;
  } catch (e) {
    return e?.message || String(e);
  }
  return 'AML_TOKEN_ENCRYPTION_KEY is required in production for AML token storage (or set AML_ALLOW_PLAINTEXT_TOKENS=true)';
}

function amlConfigurationError(message, code = 'AML_TOKEN_STORAGE_REQUIRED') {
  const e = new Error(message);
  e.statusCode = 422;
  e.code = code;
  return e;
}

/**
 * Encrypt a secret for DB storage. Returns null for null/empty input.
 * @param {string|null|undefined} plain
 * @returns {string|null}
 */
function seal(plain) {
  if (plain == null || plain === '') return null;
  const str = String(plain);
  let key;
  try {
    key = parseKeyMaterial();
  } catch (e) {
    if (isProduction() && !plaintextAllowed()) {
      if (!e.statusCode) e.statusCode = 422;
      if (!e.code) e.code = 'AML_TOKEN_STORAGE_INVALID';
      throw e;
    }
    loggerOnce(
      'aml_token_key_invalid',
      'AML_TOKEN_ENCRYPTION_KEY invalid; AML tokens stored as plaintext (fix key or use AML_ALLOW_PLAINTEXT_TOKENS=true)'
    );
    return str;
  }
  if (!key) {
    if (isProduction() && !plaintextAllowed()) {
      throw amlConfigurationError(
        'AML_TOKEN_ENCRYPTION_KEY is required in production for AML token storage (or set AML_ALLOW_PLAINTEXT_TOKENS=true)',
        'AML_TOKEN_STORAGE_REQUIRED'
      );
    }
    return str;
  }
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv, { authTagLength: AUTH_TAG_LEN });
  const enc = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, enc]).toString('base64');
}

const _once = new Set();
function loggerOnce(key, msg) {
  if (_once.has(key)) return;
  _once.add(key);
  try {
    const logger = require('../../infrastructure/logger/logger');
    logger.warn(msg);
  } catch {
    /* logger unavailable during early bootstrap */
  }
}

/**
 * Decrypt vault string; pass-through legacy plaintext (no prefix).
 * @param {string|null|undefined} stored
 * @returns {string|null}
 */
function unseal(stored) {
  if (stored == null || stored === '') return null;
  const s = String(stored);
  if (!s.startsWith(PREFIX)) {
    return s;
  }
  const key = parseKeyMaterial();
  if (!key) {
    throw amlConfigurationError(
      'AML_TOKEN_ENCRYPTION_KEY is required to decrypt sealed AML tokens',
      'AML_TOKEN_STORAGE_REQUIRED'
    );
  }
  const raw = Buffer.from(s.slice(PREFIX.length), 'base64');
  if (raw.length < IV_LEN + AUTH_TAG_LEN + 1) {
    throw new Error('Invalid sealed token payload');
  }
  const iv = raw.subarray(0, IV_LEN);
  const tag = raw.subarray(IV_LEN, IV_LEN + AUTH_TAG_LEN);
  const enc = raw.subarray(IV_LEN + AUTH_TAG_LEN);
  const decipher = crypto.createDecipheriv(ALGO, key, iv, { authTagLength: AUTH_TAG_LEN });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/**
 * Unseal or return legacy plaintext; never throws (returns null on decrypt failure for sealed values).
 * @param {string|null|undefined} stored
 * @returns {string|null}
 */
function tryUnseal(stored) {
  if (stored == null || stored === '') return null;
  const s = String(stored);
  if (!s.startsWith(PREFIX)) return s;
  try {
    return unseal(s);
  } catch {
    return null;
  }
}

function hasActiveEncryption() {
  try {
    return parseKeyMaterial() != null;
  } catch {
    return false;
  }
}

module.exports = {
  PREFIX,
  seal,
  unseal,
  tryUnseal,
  parseKeyMaterial,
  isProduction,
  plaintextAllowed,
  hasActiveEncryption,
  getAmlTokenStorageBlocker,
};
