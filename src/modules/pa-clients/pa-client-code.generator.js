const { pool } = require('../../config/database');

const PREFIX = 'PA';
const LENGTH = 6;

async function generatePaClientCode(client = null) {
  const db = client || pool;
  const res = await db.query(
    `SELECT COALESCE(MAX(
      CASE WHEN pa_code ~ $1 THEN
        NULLIF(REGEXP_REPLACE(pa_code, '^PA', ''), '')::int
      END
    ), 0) + 1 AS next
     FROM pa_clients
     WHERE pa_code ~ $1`,
    [`^${PREFIX}[0-9]+$`]
  );
  const next = res.rows[0]?.next ?? 1;
  return `${PREFIX}${String(next).padStart(LENGTH, '0')}`;
}

module.exports = { generatePaClientCode };
