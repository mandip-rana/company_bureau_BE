/**
 * One-time bulk migration: 3CX cdroutput + recordings -> CRM public.calls
 *
 * Usage:
 *   node scripts/migrate-3cx-calls-historical.js
 *   node scripts/migrate-3cx-calls-historical.js --limit 50
 *   node scripts/migrate-3cx-calls-historical.js --dry-run --limit 50
 *
 * Required env (see .env):
 *   TCX_DB_HOST, TCX_DB_PORT, TCX_DB_NAME, TCX_DB_USER, TCX_DB_PASSWORD
 *   DB_* also required unless --dry-run (then only 3CX env is needed)
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { Pool } = require('pg');

const BATCH_SIZE = 1000;
const isDryRun = process.argv.includes('--dry-run');

function parseLimitArg() {
  const limitIndex = process.argv.findIndex((arg) => arg === '--limit');
  if (limitIndex === -1) return null;
  const raw = process.argv[limitIndex + 1];
  const parsed = parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid --limit value "${raw}". Expected a positive integer.`);
  }
  return parsed;
}

const rowLimit = parseLimitArg();

const SQL = {
  countSource: `SELECT COUNT(*)::int AS total FROM public.cdroutput`,

  statsSource: `
    SELECT
      COUNT(*)::int AS total,
      COUNT(r.cdr_id)::int AS with_recording,
      COUNT(r.transcription)::int AS with_transcript,
      COUNT(r.summary)::int AS with_summary,
      COUNT(*) FILTER (WHERE c.source_participant_is_incoming IS TRUE)::int AS inbound,
      COUNT(*) FILTER (WHERE c.source_participant_is_incoming IS NOT TRUE)::int AS outbound
    FROM public.cdroutput c
    LEFT JOIN public.recordings r ON r.cdr_id = c.cdr_id
  `,

  fetchBatch: `
    SELECT
      c.cdr_id::text AS cx_call_id,
      c.cdr_started_at AS started_at,
      CASE
        WHEN c.cdr_started_at IS NOT NULL AND c.cdr_ended_at IS NOT NULL
        THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (c.cdr_ended_at - c.cdr_started_at))))::int
        ELSE NULL
      END AS duration_seconds,
      CASE
        WHEN c.source_participant_is_incoming IS TRUE THEN 'Inbound'
        ELSE 'Outbound'
      END AS direction,
      CASE
        WHEN c.source_participant_is_incoming IS TRUE THEN c.source_dn_number
        ELSE c.destination_dn_number
      END AS external_number,
      CASE
        WHEN c.source_participant_is_incoming IS TRUE THEN c.destination_dn_number
        ELSE c.source_dn_number
      END AS agent_extension,
      r.transcription AS transcript,
      r.summary AS call_summary,
      (r.transcription IS NOT NULL) AS is_fetch_transcription,
      'Completed' AS status
    FROM public.cdroutput c
    LEFT JOIN public.recordings r ON r.cdr_id = c.cdr_id
    WHERE ($1::uuid IS NULL OR c.cdr_id > $1::uuid)
    ORDER BY c.cdr_id
    LIMIT $2
  `,
};

function createMainPool() {
  return new Pool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

function createTcxPool() {
  return new Pool({
    host: process.env.TCX_DB_HOST,
    port: parseInt(process.env.TCX_DB_PORT || '5432', 10),
    database: process.env.TCX_DB_NAME,
    user: process.env.TCX_DB_USER,
    password: process.env.TCX_DB_PASSWORD,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

function assertEnv() {
  const tcxRequired = ['TCX_DB_HOST', 'TCX_DB_NAME', 'TCX_DB_USER', 'TCX_DB_PASSWORD'];
  const mainRequired = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
  const required = isDryRun ? tcxRequired : [...mainRequired, ...tcxRequired];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

function buildInsertQuery(rows) {
  const columns = [
    'cx_call_id',
    'external_number',
    'agent_extension',
    'direction',
    'duration_seconds',
    'transcript',
    'call_summary',
    'started_at',
    'status',
    'is_fetch_transcription',
  ];

  const params = [];
  const valueGroups = rows.map((row, rowIndex) => {
    const placeholders = columns.map((col, colIndex) => {
      params.push(row[col] ?? null);
      return `$${rowIndex * columns.length + colIndex + 1}`;
    });
    return `(${placeholders.join(', ')})`;
  });

  const sql = `
    INSERT INTO public.calls (
      cx_call_id,
      external_number,
      agent_extension,
      direction,
      duration_seconds,
      transcript,
      call_summary,
      started_at,
      status,
      is_fetch_transcription
    )
    VALUES ${valueGroups.join(', ')}
  `;

  return { sql, params };
}

function summarizeBatch(rows) {
  return rows.reduce(
    (acc, row) => {
      if (row.transcript) acc.withTranscript += 1;
      if (row.call_summary) acc.withSummary += 1;
      if (row.direction === 'Inbound') acc.inbound += 1;
      else acc.outbound += 1;
      return acc;
    },
    { withTranscript: 0, withSummary: 0, inbound: 0, outbound: 0 }
  );
}

async function insertBatch(mainPool, rows) {
  if (rows.length === 0) return 0;

  const client = await mainPool.connect();
  try {
    await client.query('BEGIN');
    const { sql, params } = buildInsertQuery(rows);
    const result = await client.query(sql, params);
    await client.query('COMMIT');
    return result.rowCount;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function migrate() {
  assertEnv();

  const mainPool = isDryRun ? null : createMainPool();
  const tcxPool = createTcxPool();

  let processed = 0;
  let inserted = 0;
  let failedBatches = 0;
  let lastCdrId = null;
  const dryRunTotals = {
    withTranscript: 0,
    withSummary: 0,
    inbound: 0,
    outbound: 0,
  };

  try {
    if (isDryRun) {
      const statsResult = await tcxPool.query(SQL.statsSource);
      const stats = statsResult.rows[0];
      console.log('[3CX Migration] DRY RUN — no rows will be inserted into CRM.');
      console.log('[3CX Migration] 3CX aggregate preview:', stats);
    }

    const countResult = await tcxPool.query(SQL.countSource);
    const sourceTotal = countResult.rows[0]?.total ?? 0;
    const total = rowLimit != null ? Math.min(rowLimit, sourceTotal) : sourceTotal;

    if (sourceTotal === 0) {
      console.log('[3CX Migration] No rows found in public.cdroutput. Nothing to migrate.');
      return;
    }

    const modeLabel = isDryRun ? 'dry run over' : 'migration of';
    const limitLabel = rowLimit != null ? ` (limited to ${total} of ${sourceTotal})` : '';
    console.log(
      `[3CX Migration] Starting ${modeLabel} ${total} call(s)${limitLabel} in batches of ${Math.min(BATCH_SIZE, total)}.`
    );

    while (processed < total) {
      const batchNumber = Math.floor(processed / BATCH_SIZE) + 1;
      const fetchSize = Math.min(BATCH_SIZE, total - processed);
      let rows;

      try {
        const fetchResult = await tcxPool.query(SQL.fetchBatch, [lastCdrId, fetchSize]);
        rows = fetchResult.rows;
      } catch (error) {
        failedBatches += 1;
        console.error(
          `[3CX Migration] Failed to fetch batch #${batchNumber} (after cdr_id=${lastCdrId ?? 'start'}): ${error.message}`
        );
        break;
      }

      if (rows.length === 0) {
        break;
      }

      if (isDryRun) {
        const batchStats = summarizeBatch(rows);
        dryRunTotals.withTranscript += batchStats.withTranscript;
        dryRunTotals.withSummary += batchStats.withSummary;
        dryRunTotals.inbound += batchStats.inbound;
        dryRunTotals.outbound += batchStats.outbound;
      } else {
        try {
          const batchInserted = await insertBatch(mainPool, rows);
          inserted += batchInserted;
        } catch (error) {
          failedBatches += 1;
          console.error(
            `[3CX Migration] Failed to insert batch #${batchNumber} (${rows.length} row(s), first cdr_id=${rows[0].cx_call_id}): ${error.message}`
          );
        }
      }

      processed += rows.length;
      lastCdrId = rows[rows.length - 1].cx_call_id;

      const progressSuffix = isDryRun
        ? `${failedBatches} failed batch(es)`
        : `${inserted} inserted, ${failedBatches} failed batch(es)`;

      console.log(
        `[3CX Migration] Processed ${Math.min(processed, total)}/${total} rows... (${progressSuffix})`
      );

      if (rows.length < fetchSize || processed >= total) {
        break;
      }
    }

    console.log('[3CX Migration] Finished.');
    if (isDryRun) {
      console.log('[3CX Migration] Dry-run summary:', {
        processed,
        would_insert: processed,
        with_transcript: dryRunTotals.withTranscript,
        with_summary: dryRunTotals.withSummary,
        inbound: dryRunTotals.inbound,
        outbound: dryRunTotals.outbound,
        failed_batches: failedBatches,
      });
    } else {
      console.log(
        `[3CX Migration] Summary: processed=${processed}, inserted=${inserted}, failed_batches=${failedBatches}`
      );
    }

    if (failedBatches > 0) {
      process.exitCode = 1;
    }
  } finally {
    const poolsToClose = [tcxPool.end()];
    if (mainPool) poolsToClose.push(mainPool.end());
    await Promise.allSettled(poolsToClose);
  }
}

migrate().catch((error) => {
  console.error('[3CX Migration] Fatal error:', error.message);
  process.exit(1);
});
