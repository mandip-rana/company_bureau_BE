/**
 * Generates unique client codes. Format: CLXXXXXX (e.g. CL000001).
 * Pass client when inside a transaction so the same connection is used.
 */

const { pool } = require('../../config/database');

const PREFIX = 'CL';
const LENGTH = 6;

async function generateClientCode(client = null) {
  const db = client || pool;
  const res = await db.query(
    `SELECT COALESCE(MAX(
      CASE WHEN client_code ~ $1 THEN
        NULLIF(REGEXP_REPLACE(client_code, '^CL', ''), '')::int
      END
    ), 0) + 1 AS next
     FROM clients
     WHERE client_code ~ $1`,
    [`^${PREFIX}[0-9]+$`]
  );
  const next = res.rows[0]?.next ?? 1;
  const seq = String(next).padStart(LENGTH, '0');
  return `${PREFIX}${seq}`;
}

module.exports = { generateClientCode };
