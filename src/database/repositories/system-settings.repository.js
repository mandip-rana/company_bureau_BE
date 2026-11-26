const { query } = require('../index');

const TABLE = 'system_settings';

async function get(key) {
  const res = await query(
    `SELECT key, value, updated_at FROM ${TABLE} WHERE key = $1`,
    [key]
  );
  const row = res.rows[0];
  return row ? row.value : null;
}

async function set(key, value) {
  const existing = await query(`SELECT key FROM ${TABLE} WHERE key = $1`, [key]);
  if (existing.rows[0]) {
    await query(
      `UPDATE ${TABLE} SET value = $2, updated_at = CURRENT_TIMESTAMP WHERE key = $1`,
      [key, value]
    );
    return;
  }
  await query(
    `INSERT INTO ${TABLE} (key, value, updated_at) VALUES ($1, $2, CURRENT_TIMESTAMP)`,
    [key, value]
  );
}

/**
 * Acquire lock: set value to '1' only if current value is '0' or lock is stale (older than expirySeconds).
 * Stale lock recovery: if a previous run crashed without releasing, the next run can acquire after expiry.
 */
async function acquireLock(key, expirySeconds = 300) {
  const res = await query(
    `UPDATE ${TABLE} SET value = '1', updated_at = CURRENT_TIMESTAMP
     WHERE key = $1
       AND (value = '0' OR value IS NULL OR (value = '1' AND updated_at < NOW() - ($2::int || ' seconds')::interval))
     RETURNING key`,
    [key, expirySeconds]
  );
  return res.rowCount > 0;
}

async function releaseLock(key) {
  await query(
    `UPDATE ${TABLE} SET value = '0', updated_at = CURRENT_TIMESTAMP WHERE key = $1`,
    [key]
  );
}

module.exports = { get, set, acquireLock, releaseLock };
