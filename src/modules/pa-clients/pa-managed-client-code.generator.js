const { pool } = require('../../config/database');

const PREFIX = 'MC';
const LENGTH = 6;

async function generateManagedClientCode(client = null) {
  const db = client || pool;
  const res = await db.query(
    `SELECT COALESCE(MAX(
      CASE WHEN client_code ~ $1 THEN
        NULLIF(REGEXP_REPLACE(client_code, '^MC', ''), '')::int
      END
    ), 0) + 1 AS next
     FROM pa_managed_clients
     WHERE client_code ~ $1`,
    [`^${PREFIX}[0-9]+$`]
  );
  const next = res.rows[0]?.next ?? 1;
  return `${PREFIX}${String(next).padStart(LENGTH, '0')}`;
}

module.exports = { generateManagedClientCode };
