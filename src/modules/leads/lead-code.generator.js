/**
 * Generates unique lead codes. Format: LDXXXXXX (e.g. LD000001).
 * Pass client when inside a transaction so the same connection is used.
 */

const { pool } = require('../../config/database');

const PREFIX = 'LD';
const LENGTH = 6;

async function generateLeadCode(client = null) {
  const db = client || pool;
  const res = await db.query(
    `SELECT COALESCE(MAX(
      CASE WHEN lead_code ~ $1 THEN
        NULLIF(REGEXP_REPLACE(lead_code, '^LD', ''), '')::int
      END
    ), 0) + 1 AS next
     FROM leads
     WHERE lead_code ~ $1`,
    [`^${PREFIX}[0-9]+$`]
  );
  const next = res.rows[0]?.next ?? 1;
  const seq = String(next).padStart(LENGTH, '0');
  return `${PREFIX}${seq}`;
}

module.exports = { generateLeadCode };
