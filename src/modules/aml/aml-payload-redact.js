function isSensitiveKey(k) {
  return /token|password|secret|authorization|bearer|apikey|api_key|credential/i.test(String(k));
}

/**
 * Deep-clone and redact sensitive keys for webhook / audit storage.
 * @param {unknown} input
 * @returns {unknown}
 */
function redactForStorage(input) {
  if (input == null) return input;
  try {
    const clone = JSON.parse(JSON.stringify(input));
    const walk = (node) => {
      if (Array.isArray(node)) return node.map(walk);
      if (node !== null && typeof node === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(node)) {
          if (isSensitiveKey(k)) {
            out[k] = '[REDACTED]';
          } else {
            out[k] = walk(v);
          }
        }
        return out;
      }
      return node;
    };
    return walk(clone);
  } catch {
    return { _redactionError: true };
  }
}

module.exports = {
  redactForStorage,
};
