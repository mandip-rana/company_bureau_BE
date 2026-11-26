/**
 * BullMQ / ioredis connection options.
 * Prefer REDIS_URL (e.g. redis://:password@host:6379); else REDIS_HOST + REDIS_PORT (+ optional REDIS_PASSWORD).
 */
function normalizeRedisUrl(raw) {
  if (raw == null || typeof raw !== 'string') return '';
  let u = raw.trim();
  if (
    (u.startsWith('"') && u.endsWith('"')) ||
    (u.startsWith("'") && u.endsWith("'"))
  ) {
    u = u.slice(1, -1).trim();
  }
  // Trailing comma/semicolon often copied from .env or secret managers
  u = u.replace(/[,;]+$/, '').trim();
  return u;
}

function buildUrlFromHostEnv() {
  const host = (process.env.REDIS_HOST || '').trim();
  if (!host) return '';
  const port = parseInt(process.env.REDIS_PORT || '6379', 10);
  const password = (process.env.REDIS_PASSWORD || '').trim();
  if (password) {
    const user = (process.env.REDIS_USERNAME || '').trim();
    const auth =
      user !== ''
        ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}`
        : `:${encodeURIComponent(password)}`;
    return `redis://${auth}@${host}:${port}`;
  }
  return `redis://${host}:${port}`;
}

function getBullmqConnection() {
  const url = normalizeRedisUrl(process.env.REDIS_URL || '');
  if (url) {
    return {
      url,
      maxRetriesPerRequest: null,
    };
  }
  const composed = buildUrlFromHostEnv();
  if (composed) {
    return {
      url: composed,
      maxRetriesPerRequest: null,
    };
  }
  return {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    maxRetriesPerRequest: null,
  };
}

/** For logs only — never includes password. */
function getRedisConnectionLogHint() {
  const url = normalizeRedisUrl(process.env.REDIS_URL || '');
  if (url) {
    try {
      const u = new URL(url);
      return { via: 'REDIS_URL', host: u.hostname, port: u.port || '6379' };
    } catch {
      return { via: 'REDIS_URL', host: '(unparseable URL)' };
    }
  }
  const host = (process.env.REDIS_HOST || '').trim();
  if (host) {
    return {
      via: 'REDIS_HOST',
      host,
      port: String(parseInt(process.env.REDIS_PORT || '6379', 10)),
    };
  }
  return { via: 'default', host: '127.0.0.1', port: '6379' };
}

module.exports = { getBullmqConnection, getRedisConnectionLogHint };
