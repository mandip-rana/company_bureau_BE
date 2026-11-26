const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const CAMPAIGNS = 'email_campaigns';
const LOGS = 'email_campaign_logs';
const PROCESS_LOCKS = 'email_campaign_process_locks';

/** Columns for log RETURNING / SELECT (keep in sync with mapLog). */
const LOG_ROW =
  'id, campaign_id, group_entity_id, entity_id, email, status, retry_count, error_message, error_code, sent_at, open_status, open_at, created_at, updated_at';

/** Columns for SELECT / RETURNING (keep in sync with mapCampaign). */
const CAMPAIGN_ROW =
  'id, campaign_code, campaign_name, group_id, template_id, template_snapshot, mailbox_id, status, schedule_at, started_at, completed_at, created_by_user_id, created_at, updated_at, last_error';
const CAMPAIGN_ROW_C = `c.id, c.campaign_code, c.campaign_name, c.group_id, c.template_id, c.template_snapshot, c.mailbox_id, c.status, c.schedule_at, c.started_at, c.completed_at, c.created_by_user_id, c.created_at, c.updated_at, c.last_error`;

/** Loose but practical email pattern for SQL-side validation (aligned with app isValidEmail). */
const EMAIL_OK_SQL = `TRIM(ge.email) ~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'`;

function mapCampaign(row) {
  if (!row) return null;
  let templateSnapshot = row.template_snapshot;
  if (templateSnapshot != null && typeof templateSnapshot === 'string') {
    try {
      templateSnapshot = JSON.parse(templateSnapshot);
    } catch {
      templateSnapshot = null;
    }
  }
  return {
    id: row.id,
    campaignCode: row.campaign_code ?? null,
    campaignName: row.campaign_name ?? null,
    groupId: row.group_id,
    templateId: row.template_id,
    templateSnapshot: templateSnapshot && typeof templateSnapshot === 'object' ? templateSnapshot : null,
    mailboxId: row.mailbox_id,
    status: row.status,
    scheduleAt: row.schedule_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastError: row.last_error,
  };
}

function mapLog(row) {
  if (!row) return null;
  return {
    id: row.id,
    campaignId: row.campaign_id,
    groupEntityId: row.group_entity_id,
    entityId: row.entity_id,
    email: row.email,
    status: row.status,
    retryCount: row.retry_count,
    errorMessage: row.error_message,
    errorCode: row.error_code ?? null,
    sentAt: row.sent_at,
    openStatus: row.open_status === true,
    openAt: row.open_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createCampaignDraft(client, { groupId, createdByUserId, campaignName }) {
  const trimmedName = campaignName != null ? String(campaignName).trim() : '';
  const res = await client.query(
    `WITH draft AS (
       SELECT 'CMP' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)) AS code
     )
     INSERT INTO ${CAMPAIGNS} (group_id, created_by_user_id, campaign_code, campaign_name, status)
     SELECT $1,
            $2,
            d.code,
            COALESCE(NULLIF($3, ''), d.code),
            'DRAFT'
     FROM draft d
     RETURNING ${CAMPAIGN_ROW}`,
    [groupId, createdByUserId, trimmedName || null]
  );
  const row = res.rows[0];
  const idText = String(row.id);
  if (!idText.includes('-')) {
    const legacyCode = `CMP${idText.padStart(6, '0')}`;
    const legacyName = trimmedName || legacyCode;
    const upd = await client.query(
      `UPDATE ${CAMPAIGNS}
       SET campaign_code = $2,
           campaign_name = $3
       WHERE id = $1
       RETURNING ${CAMPAIGN_ROW}`,
      [row.id, legacyCode, legacyName]
    );
    return mapCampaign(upd.rows[0]);
  }
  return mapCampaign(row);
}

async function getCampaignById(clientOrPool, { id, userId }) {
  const res = await clientOrPool.query(
    `SELECT ${CAMPAIGN_ROW}
     FROM ${CAMPAIGNS}
     WHERE id = $1 AND created_by_user_id = $2`,
    [id, userId]
  );
  return mapCampaign(res.rows[0]);
}

async function getCampaignByIdForJob(clientOrPool, campaignId) {
  const res = await clientOrPool.query(
    `SELECT ${CAMPAIGN_ROW}
     FROM ${CAMPAIGNS}
     WHERE id = $1`,
    [campaignId]
  );
  return mapCampaign(res.rows[0]);
}

async function updateCampaignSendConfig(
  client,
  { campaignId, templateId, mailboxId, scheduleAt, status, lastError, templateSnapshot }
) {
  const sets = [];
  const params = [];
  let i = 1;
  if (templateId !== undefined) {
    sets.push(`template_id = $${i++}`);
    params.push(templateId);
  }
  if (mailboxId !== undefined) {
    sets.push(`mailbox_id = $${i++}`);
    params.push(mailboxId);
  }
  if (scheduleAt !== undefined) {
    sets.push(`schedule_at = $${i++}`);
    params.push(scheduleAt);
  }
  if (status !== undefined) {
    sets.push(`status = $${i++}`);
    params.push(status);
  }
  if (lastError !== undefined) {
    sets.push(`last_error = $${i++}`);
    params.push(lastError);
  }
  if (templateSnapshot !== undefined) {
    sets.push(`template_snapshot = $${i++}::jsonb`);
    params.push(templateSnapshot == null ? null : JSON.stringify(templateSnapshot));
  }
  sets.push('updated_at = CURRENT_TIMESTAMP');
  params.push(campaignId);
  const res = await client.query(
    `UPDATE ${CAMPAIGNS} SET ${sets.join(', ')} WHERE id = $${i} RETURNING ${CAMPAIGN_ROW}`,
    params
  );
  return mapCampaign(res.rows[0]);
}

async function markCampaignProcessing(client, { campaignId, startedAt }) {
  const res = await client.query(
    `UPDATE ${CAMPAIGNS}
     SET status = 'PROCESSING',
         started_at = COALESCE(started_at, $2),
         updated_at = CURRENT_TIMESTAMP,
         last_error = NULL
     WHERE id = $1 AND status IN ('DRAFT', 'SCHEDULED')
     RETURNING ${CAMPAIGN_ROW}`,
    [campaignId, startedAt || new Date()]
  );
  return mapCampaign(res.rows[0]);
}

async function markCampaignFinal(client, { campaignId, status, lastError }) {
  await client.query(`DELETE FROM ${PROCESS_LOCKS} WHERE campaign_id = $1`, [campaignId]);
  const res = await client.query(
    `UPDATE ${CAMPAIGNS}
     SET status = $2,
         completed_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP,
         last_error = $3
     WHERE id = $1 AND status = 'PROCESSING'
     RETURNING ${CAMPAIGN_ROW}`,
    [campaignId, status, lastError ?? null]
  );
  return mapCampaign(res.rows[0]);
}

async function markCampaignFailedProcessing(client, { campaignId, lastError }) {
  await client.query(`DELETE FROM ${PROCESS_LOCKS} WHERE campaign_id = $1`, [campaignId]);
  const res = await client.query(
    `UPDATE ${CAMPAIGNS}
     SET status = 'FAILED',
         completed_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP,
         last_error = $2
     WHERE id = $1 AND status = 'PROCESSING'
     RETURNING ${CAMPAIGN_ROW}`,
    [campaignId, lastError ? String(lastError).slice(0, 2000) : null]
  );
  return mapCampaign(res.rows[0]);
}

async function claimScheduledCampaigns(client, { limit = 20 }) {
  const res = await client.query(
    `UPDATE ${CAMPAIGNS} c
     SET status = 'PROCESSING',
         started_at = COALESCE(c.started_at, CURRENT_TIMESTAMP),
         updated_at = CURRENT_TIMESTAMP
     FROM (
       SELECT id FROM ${CAMPAIGNS}
       WHERE status = 'SCHEDULED'
         AND schedule_at IS NOT NULL
         AND schedule_at <= CURRENT_TIMESTAMP
         AND mailbox_id IS NOT NULL
         AND (template_id IS NOT NULL OR template_snapshot IS NOT NULL)
       ORDER BY schedule_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     ) sub
     WHERE c.id = sub.id
     RETURNING ${CAMPAIGN_ROW_C}`,
    [limit]
  );
  return res.rows.map(mapCampaign);
}

async function insertLogRows(client, { campaignId, groupId }) {
  const res = await client.query(
    `INSERT INTO ${LOGS} (campaign_id, group_entity_id, entity_id, email, status, error_message, error_code)
     SELECT $1,
            ge.id,
            ge.entity_id,
            LOWER(TRIM(ge.email)),
            CASE
              WHEN ge.email IS NULL OR TRIM(ge.email) = '' THEN 'SKIPPED'
              WHEN NOT (${EMAIL_OK_SQL}) THEN 'SKIPPED'
              ELSE 'PENDING'
            END,
            CASE
              WHEN ge.email IS NULL OR TRIM(ge.email) = '' THEN 'Missing email'
              WHEN NOT (${EMAIL_OK_SQL}) THEN 'Invalid email format'
              ELSE NULL
            END,
            CASE
              WHEN ge.email IS NULL OR TRIM(ge.email) = '' THEN 'MISSING_EMAIL'
              WHEN NOT (${EMAIL_OK_SQL}) THEN 'INVALID_EMAIL'
              ELSE NULL
            END
     FROM email_campaign_group_entities ge
     WHERE ge.group_id = $2
       AND NOT EXISTS (
         SELECT 1
         FROM ${LOGS} l
         WHERE l.campaign_id = $1
           AND l.group_entity_id = ge.id
       )
     RETURNING ${LOG_ROW}`,
    [campaignId, groupId]
  );
  return res.rows.map(mapLog);
}

async function listPendingLogIds(clientOrPool, campaignId, limit = 500, offset = 0) {
  const res = await clientOrPool.query(
    `SELECT id FROM ${LOGS}
     WHERE campaign_id = $1 AND status = 'PENDING'
     ORDER BY id ASC
     LIMIT $2 OFFSET $3`,
    [campaignId, limit, offset]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

async function deleteStaleProcessLocks(client, staleMinutes = 30) {
  await client.query(
    `DELETE FROM ${PROCESS_LOCKS} WHERE locked_at < NOW() - ($1::int || ' minutes')::interval`,
    [Math.max(1, Number(staleMinutes) || 30)]
  );
}

async function tryAcquireProcessLock(client, campaignId) {
  const lockKey = advisoryLockKeyFromId(campaignId);
  const lockRes = await client.query(
    'SELECT pg_try_advisory_xact_lock($1::bigint) AS acquired',
    [lockKey]
  );
  if (!lockRes.rows[0]?.acquired) {
    return false;
  }
  const exists = await client.query(
    `SELECT 1 FROM ${PROCESS_LOCKS} WHERE campaign_id = $1 LIMIT 1`,
    [campaignId]
  );
  if (exists.rowCount > 0) {
    return false;
  }
  await client.query(`INSERT INTO ${PROCESS_LOCKS} (campaign_id) VALUES ($1)`, [campaignId]);
  return true;
}

async function releaseProcessLock(client, campaignId) {
  await client.query(`DELETE FROM ${PROCESS_LOCKS} WHERE campaign_id = $1`, [campaignId]);
}

async function reclaimStaleSendingLogs(clientOrPool, campaignId, staleSeconds = 900) {
  const sec = Math.max(60, Number(staleSeconds) || 900);
  const res = await clientOrPool.query(
    `UPDATE ${LOGS}
     SET status = 'PENDING', updated_at = CURRENT_TIMESTAMP
     WHERE campaign_id = $1
       AND status = 'SENDING'
       AND updated_at < NOW() - ($2::int || ' seconds')::interval
     RETURNING id`,
    [campaignId, sec]
  );
  return res.rowCount;
}

async function reclaimStaleSendingLogById(client, logId, staleSeconds = 900) {
  const sec = Math.max(60, Number(staleSeconds) || 900);
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'PENDING', updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND status = 'SENDING'
       AND updated_at < NOW() - ($2::int || ' seconds')::interval
     RETURNING id`,
    [logId, sec]
  );
  return res.rowCount > 0;
}

/**
 * Idempotent send start: only one worker moves PENDING -> SENDING when under max DB retries.
 * @param maxRetriesExclusive - skip send if retry_count >= this (default align with BullMQ attempts)
 */
async function claimLogForSending(client, logId, maxRetriesExclusive = 3) {
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'SENDING', updated_at = CURRENT_TIMESTAMP
     WHERE id = $1
       AND status = 'PENDING'
       AND COALESCE(retry_count, 0) < $2
     RETURNING ${LOG_ROW}`,
    [logId, maxRetriesExclusive]
  );
  return mapLog(res.rows[0]);
}


async function releaseLogSendingToPending(client, logId) {
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'PENDING',
         retry_count = retry_count + 1,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'SENDING'
     RETURNING ${LOG_ROW}`,
    [logId]
  );
  return mapLog(res.rows[0]);
}

async function markLogFailedFromActive(client, logId, message, errorCode = null) {
  const code = errorCode != null ? String(errorCode).slice(0, 64) : null;
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'FAILED',
         error_message = $2,
         error_code = $3,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status IN ('PENDING', 'SENDING')
     RETURNING ${LOG_ROW}`,
    [logId, message ? String(message).slice(0, 2000) : null, code]
  );
  return mapLog(res.rows[0]);
}

async function markLogSkippedFromActive(client, logId, message, errorCode = null) {
  const code = errorCode != null ? String(errorCode).slice(0, 64) : null;
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'SKIPPED',
         error_message = $2,
         error_code = COALESCE($3, error_code),
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status IN ('PENDING', 'SENDING')
     RETURNING ${LOG_ROW}`,
    [logId, message ? String(message).slice(0, 2000) : null, code]
  );
  return mapLog(res.rows[0]);
}

async function cancelCampaignForUser(client, { campaignId, userId, reason }) {
  const res = await client.query(
    `UPDATE ${CAMPAIGNS}
     SET status = 'CANCELLED',
         completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP),
         updated_at = CURRENT_TIMESTAMP,
         last_error = $3
     WHERE id = $1 AND created_by_user_id = $2 AND status IN ('DRAFT', 'SCHEDULED', 'PROCESSING')
     RETURNING ${CAMPAIGN_ROW}`,
    [campaignId, userId, reason ? String(reason).slice(0, 2000) : 'Cancelled by user']
  );
  const campaign = mapCampaign(res.rows[0]);
  if (!campaign) return null;
  await client.query(
    `UPDATE ${LOGS}
     SET status = 'SKIPPED',
         error_message = COALESCE(error_message, 'Campaign cancelled'),
         error_code = COALESCE(error_code, 'CAMPAIGN_CANCELLED'),
         updated_at = CURRENT_TIMESTAMP
     WHERE campaign_id = $1 AND status IN ('PENDING', 'SENDING')`,
    [campaignId]
  );
  await client.query(`DELETE FROM ${PROCESS_LOCKS} WHERE campaign_id = $1`, [campaignId]);
  return campaign;
}

async function getLogSendStatus(clientOrPool, logId) {
  const res = await clientOrPool.query(`SELECT status FROM ${LOGS} WHERE id = $1`, [logId]);
  return res.rows[0]?.status ?? null;
}

async function getCampaignProgress(clientOrPool, campaignId) {
  const res = await clientOrPool.query(
    `SELECT status, COUNT(*)::int AS c FROM ${LOGS} WHERE campaign_id = $1 GROUP BY status`,
    [campaignId]
  );
  const counts = {};
  for (const row of res.rows) {
    counts[row.status] = row.c;
  }
  const sent = counts.SENT || 0;
  const failed = counts.FAILED || 0;
  const skipped = counts.SKIPPED || 0;
  const pending = counts.PENDING || 0;
  const sending = counts.SENDING || 0;
  const total = sent + failed + skipped + pending + sending;
  const terminal = sent + failed + skipped;
  const inFlight = pending + sending;
  const percentComplete =
    total > 0 ? Math.min(100, Math.round((terminal / total) * 100)) : 0;
  return {
    total,
    sent,
    failed,
    skipped,
    pending,
    sending,
    inFlight,
    percentComplete,
    byStatus: counts,
  };
}

async function getLogById(clientOrPool, logId) {
  const res = await clientOrPool.query(
    `SELECT ${LOG_ROW}
     FROM ${LOGS}
     WHERE id = $1`,
    [logId]
  );
  return mapLog(res.rows[0]);
}

async function listExecutionLogsByCampaign(clientOrPool, campaignId, limit = 200) {
  const l = Math.min(1000, Math.max(1, Number(limit) || 200));
  const res = await clientOrPool.query(
    `SELECT email,
            status,
            open_status,
            open_at,
            COALESCE(sent_at, updated_at, created_at) AS event_at
     FROM ${LOGS}
     WHERE campaign_id = $1
     ORDER BY COALESCE(sent_at, updated_at, created_at) DESC, id DESC
     LIMIT $2`,
    [campaignId, l]
  );
  return res.rows.map((r) => ({
    recipientEmail: r.email ?? null,
    status: r.status,
    openStatus: r.open_status === true,
    openAt: r.open_at ?? null,
    timestamp: r.event_at ?? null,
  }));
}

/** Log row + snapshot fields for merge + send */
async function getLogWithSnapshot(clientOrPool, logId) {
  const res = await clientOrPool.query(
    `SELECT l.id, l.campaign_id, l.group_entity_id, l.entity_id, l.email, l.status, l.retry_count,
            l.error_message, l.error_code, l.sent_at, l.open_status, l.open_at, l.created_at, l.updated_at,
            ge.first_name AS ge_first_name, ge.last_name AS ge_last_name, ge.phone AS ge_phone, ge.meta AS ge_meta
     FROM ${LOGS} l
     JOIN email_campaign_group_entities ge ON ge.id = l.group_entity_id
     WHERE l.id = $1`,
    [logId]
  );
  const row = res.rows[0];
  if (!row) return null;
  const base = mapLog(row);
  return {
    ...base,
    firstName: row.ge_first_name,
    lastName: row.ge_last_name,
    phone: row.ge_phone,
    meta: row.ge_meta,
  };
}

async function incrementLogRetry(client, logId) {
  await client.query(
    `UPDATE ${LOGS} SET retry_count = retry_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [logId]
  );
}

/** Idempotent: only SENDING -> SENT (after successful Graph send). */
async function markLogSent(client, logId) {
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'SENT', sent_at = CURRENT_TIMESTAMP, error_message = NULL, error_code = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = 'SENDING'
     RETURNING ${LOG_ROW}`,
    [logId]
  );
  return mapLog(res.rows[0]);
}

/**
 * First genuine open: set open_status true and open_at once. Only for SENT rows; validates campaign + group + email.
 */
async function markLogOpenedIfSent(clientOrPool, { logId, campaignId, groupId, email }) {
  const res = await clientOrPool.query(
    `UPDATE ${LOGS} l
     SET open_status = TRUE,
         open_at = COALESCE(l.open_at, CURRENT_TIMESTAMP),
         updated_at = CURRENT_TIMESTAMP
     FROM ${CAMPAIGNS} c
     WHERE l.id = $1
       AND l.campaign_id = $2
       AND c.id = l.campaign_id
       AND c.group_id = $3
       AND LOWER(TRIM(l.email)) = LOWER(TRIM($4::text))
       AND l.status = 'SENT'
       AND (NOT COALESCE(l.open_status, FALSE) OR l.open_at IS NULL)
     RETURNING l.id`,
    [logId, campaignId, groupId, email]
  );
  return res.rowCount > 0;
}

async function markLogFailed(client, logId, message, errorCode = null) {
  return markLogFailedFromActive(client, logId, message, errorCode);
}

async function countLogsByStatus(clientOrPool, campaignId) {
  const res = await clientOrPool.query(
    `SELECT status, COUNT(*)::int AS c FROM ${LOGS} WHERE campaign_id = $1 GROUP BY status`,
    [campaignId]
  );
  const out = {};
  for (const row of res.rows) {
    out[row.status] = row.c;
  }
  return out;
}

async function resetFailedLogsToPending(client, campaignId) {
  const res = await client.query(
    `UPDATE ${LOGS}
     SET status = 'PENDING',
         error_message = NULL,
         error_code = NULL,
         retry_count = 0,
         updated_at = CURRENT_TIMESTAMP
     WHERE campaign_id = $1 AND status = 'FAILED'
     RETURNING id`,
    [campaignId]
  );
  return res.rows.map((r) => normalizeId(r.id));
}

/**
 * Re-open a terminal campaign so failed-recipient retries can run (PROCESSING, clear completion).
 */
async function markCampaignReopenForRetry(client, { campaignId, userId }) {
  const res = await client.query(
    `UPDATE ${CAMPAIGNS}
     SET status = 'PROCESSING',
         completed_at = NULL,
         last_error = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND created_by_user_id = $2 AND status IN ('PARTIAL', 'FAILED')
     RETURNING ${CAMPAIGN_ROW}`,
    [campaignId, userId]
  );
  return mapCampaign(res.rows[0]);
}

async function listCampaignsByUser(clientOrPool, { userId, limit, offset }) {
  const res = await clientOrPool.query(
    `SELECT ${CAMPAIGN_ROW}
     FROM ${CAMPAIGNS}
     WHERE created_by_user_id = $1
     ORDER BY id DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${CAMPAIGNS} WHERE created_by_user_id = $1`,
    [userId]
  );
  return { rows: res.rows.map(mapCampaign), total: countRes.rows[0]?.total ?? 0 };
}

async function listCampaignsByGroup(clientOrPool, { userId, groupId, limit, offset }) {
  const res = await clientOrPool.query(
    `SELECT ${CAMPAIGN_ROW}
     FROM ${CAMPAIGNS}
     WHERE created_by_user_id = $1 AND group_id = $2
     ORDER BY id DESC
     LIMIT $3 OFFSET $4`,
    [userId, groupId, limit, offset]
  );
  const countRes = await clientOrPool.query(
    `SELECT COUNT(*)::int AS total FROM ${CAMPAIGNS} WHERE created_by_user_id = $1 AND group_id = $2`,
    [userId, groupId]
  );
  return { rows: res.rows.map(mapCampaign), total: countRes.rows[0]?.total ?? 0 };
}

module.exports = {
  createCampaignDraft,
  getCampaignById,
  getCampaignByIdForJob,
  updateCampaignSendConfig,
  markCampaignProcessing,
  markCampaignFinal,
  markCampaignFailedProcessing,
  claimScheduledCampaigns,
  insertLogRows,
  listPendingLogIds,
  deleteStaleProcessLocks,
  tryAcquireProcessLock,
  releaseProcessLock,
  reclaimStaleSendingLogs,
  reclaimStaleSendingLogById,
  claimLogForSending,
  releaseLogSendingToPending,
  markLogFailedFromActive,
  markLogSkippedFromActive,
  cancelCampaignForUser,
  getLogSendStatus,
  getCampaignProgress,
  listExecutionLogsByCampaign,
  getLogById,
  getLogWithSnapshot,
  incrementLogRetry,
  markLogSent,
  markLogFailed,
  countLogsByStatus,
  listCampaignsByUser,
  listCampaignsByGroup,
  resetFailedLogsToPending,
  markCampaignReopenForRetry,
  markLogOpenedIfSent,
};
