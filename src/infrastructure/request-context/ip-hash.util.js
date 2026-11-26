const crypto = require('crypto');

function hashForLogs(value) {
  const raw = value != null ? String(value).trim() : '';
  if (!raw) return null;
  const salt = process.env.LOG_HASH_SALT || 'company-bureau-log-salt';
  return crypto.createHash('sha256').update(`${salt}:${raw}`).digest('hex').slice(0, 32);
}

module.exports = {
  hashForLogs,
};
