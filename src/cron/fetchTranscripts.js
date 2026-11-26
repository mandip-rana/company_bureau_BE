const cron = require('node-cron');
const { pool: mainPool, query: mainQuery } = require('../config/database');
const { query: tcxQuery } = require('../config/database-3cx');
const logger = require('../infrastructure/logger/logger');

const CRON_SCHEDULE = '*/15 * * * *';

const SQL = {
  pendingCalls: `
    SELECT cx_call_id
    FROM public.calls
    WHERE status = 'Completed'
      AND is_fetch_transcription = false
      AND cx_call_id IS NOT NULL
  `,
  recordings: `
    SELECT cdr_id, transcription, summary
    FROM public.recordings
    WHERE cdr_id = ANY($1::uuid[])
      AND (transcription IS NOT NULL OR summary IS NOT NULL)
  `,
  updateCall: `
    UPDATE public.calls
    SET transcript = $1,
        call_summary = $2,
        is_fetch_transcription = true
    WHERE cx_call_id = $3
  `,
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function normalizeCxCallIds(rows) {
  return rows
    .map((row) => (row.cx_call_id != null ? String(row.cx_call_id).trim() : ''))
    .filter(Boolean);
}

function is3cxDbConfigured() {
  return Boolean(
    process.env.TCX_DB_HOST &&
      process.env.TCX_DB_NAME &&
      process.env.TCX_DB_USER &&
      process.env.TCX_DB_PASSWORD
  );
}

async function syncTranscriptionsFrom3cxDb() {
  let mainClient;
  const summary = { pending: 0, fetched: 0, updated: 0, skippedInvalidUuid: 0 };

  try {
    if (!is3cxDbConfigured()) {
      logger.info('[3CX Transcript Sync] 3CX database not configured. Skipping run.');
      return summary;
    }

    const pendingResult = await mainQuery(SQL.pendingCalls);
    const cxCallIds = normalizeCxCallIds(pendingResult.rows);
    summary.pending = cxCallIds.length;

    if (cxCallIds.length === 0) {
      logger.info('[3CX Transcript Sync] No pending completed calls. Nothing to sync.');
      return summary;
    }

    const uuidIds = cxCallIds.filter(isValidUuid);
    summary.skippedInvalidUuid = cxCallIds.length - uuidIds.length;

    if (uuidIds.length === 0) {
      logger.info('[3CX Transcript Sync] Pending calls found but none have valid UUID cx_call_id values', {
        pending: cxCallIds.length,
      });
      return summary;
    }

    logger.info('[3CX Transcript Sync] Querying 3CX DB for recordings', {
      queryCount: uuidIds.length,
      skippedInvalidUuid: summary.skippedInvalidUuid,
    });

    const recordingsResult = await tcxQuery(SQL.recordings, [uuidIds]);
    summary.fetched = recordingsResult.rows.length;

    if (recordingsResult.rows.length === 0) {
      logger.info('[3CX Transcript Sync] No matching recordings with transcript/summary in 3CX DB.');
      return summary;
    }

    mainClient = await mainPool.connect();

    try {
      await mainClient.query('BEGIN');

      for (const recording of recordingsResult.rows) {
        const cdrId = String(recording.cdr_id);
        const updateResult = await mainClient.query(SQL.updateCall, [
          recording.transcription ?? null,
          recording.summary ?? null,
          cdrId,
        ]);
        summary.updated += updateResult.rowCount;
      }

      await mainClient.query('COMMIT');
      logger.info('[3CX Transcript Sync] Updated calls in Main DB', {
        updated: summary.updated,
        fetched: summary.fetched,
      });
    } catch (txError) {
      await mainClient.query('ROLLBACK');
      throw txError;
    }

    return summary;
  } catch (error) {
    logger.error('3CX transcript sync cron failed', {
      message: error.message,
      stack: error.stack,
    });
    throw error;
  } finally {
    if (mainClient) {
      mainClient.release();
    }
  }
}

const fetchTranscriptsCron = cron.schedule(
  CRON_SCHEDULE,
  () => {
    syncTranscriptionsFrom3cxDb().catch(() => {});
  },
  { scheduled: false, timezone: 'UTC' }
);

module.exports = fetchTranscriptsCron;
module.exports.syncTranscriptionsFrom3cxDb = syncTranscriptionsFrom3cxDb;
