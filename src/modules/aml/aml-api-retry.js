/**
 * Retry AML HQ calls on transient failures (5xx, 429, network blips).
 */
function isRetryableError(err) {
  if (!err) return false;
  const status = err.statusCode || err.status || err.response?.status;
  if (status === 429) return true;
  if (status >= 500 && status < 600) return true;
  const code = err.code || err.cause?.code;
  if (['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code)) return true;
  const msg = String(err.message || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('network')) return true;
  return false;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * @param {() => Promise<T>} fn
 * @param {{ retries?: number, baseDelayMs?: number, label?: string }} [opts]
 * @returns {Promise<T>}
 */
async function withAmlRetry(fn, opts = {}) {
  const retries = opts.retries ?? 4;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  let lastErr;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const last = attempt === retries - 1;
      if (!isRetryableError(err) || last) {
        if (opts.label) err.amlOperationLabel = opts.label;
        throw err;
      }
      const delay = baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 200);
      await sleep(Math.min(delay, 8000));
    }
  }
  throw lastErr;
}

module.exports = {
  withAmlRetry,
  isRetryableError,
};
