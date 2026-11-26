/**
 * Generates unique task codes. Format: TKXXXXXX (e.g. TK000001, TK000002).
 * Pass client when inside a transaction.
 */

const { pool } = require('../../config/database');

const PREFIX = 'TK';
const LENGTH = 6;

async function generateTaskCode(client = null) {
  const db = client || pool;
  const res = await db.query(
    `SELECT COALESCE(MAX(
      CASE WHEN task_code ~ $1 THEN
        NULLIF(REGEXP_REPLACE(task_code, '^TK', ''), '')::int
      END
    ), 0) + 1 AS next
     FROM tasks
     WHERE task_code ~ $1`,
    [`^${PREFIX}[0-9]+$`]
  );
  const next = res.rows[0]?.next ?? 1;
  const seq = String(next).padStart(LENGTH, '0');
  return `${PREFIX}${seq}`;
}

module.exports = { generateTaskCode };
