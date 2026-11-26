const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const TABLE = 'public.order_service_stages';

function toRow(row) {
  if (!row) return null;
  return {
    id: row.id == null ? null : normalizeId(row.id),
    orderServiceId: row.order_service_id == null ? null : normalizeId(row.order_service_id),
    stageTemplateId: row.stage_template_id == null ? null : normalizeId(row.stage_template_id),
    stageKey: row.stage_key,
    stageName: row.stage_name,
    sequenceNo: row.sequence_no,
    status: row.status,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    completedBy: row.completed_by ?? null,
    expectedDurationHours: row.expected_duration_hours ?? null,
    actualDurationHours: row.actual_duration_hours ?? null,
    createdAt: row.created_at,
    isShown: row.is_shown === undefined ? true : row.is_shown === true,
  };
}

async function bulkCreateFromTemplateSteps(client, orderServiceId, steps) {
  const created = [];
  for (const step of steps) {
    const status = step.sequenceNo === 1 ? 'active' : 'pending';
    const startedAt = step.sequenceNo === 1 ? new Date() : null;
    const res = await client.query(
      `INSERT INTO ${TABLE}
        (order_service_id, stage_template_id, stage_key, stage_name, sequence_no, status, started_at, expected_duration_hours, is_shown)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, COALESCE($9, true))
       RETURNING *`,
      [
        normalizeId(orderServiceId),
        step.id != null ? normalizeId(step.id) : null,
        step.stageKey,
        step.stageName,
        step.sequenceNo,
        status,
        startedAt,
        step.expectedDurationHours ?? null,
        step.isShown === undefined ? true : step.isShown === true,
      ]
    );
    created.push(toRow(res.rows[0]));
  }
  return created;
}

async function findById(client, stageId) {
  const res = await client.query(`SELECT * FROM ${TABLE} WHERE id = $1`, [stageId]);
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Runtime stage row only if it belongs to an order owned by the given client. */
async function findByIdForClient(client, stageId, clientId) {
  const res = await client.query(
    `SELECT oss.*
     FROM ${TABLE} oss
     INNER JOIN order_services os ON os.id = oss.order_service_id
     INNER JOIN orders o ON o.id = os.order_id
     WHERE oss.id = $1 AND o.client_id = $2`,
    [stageId, clientId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findActiveByOrderServiceId(client, orderServiceId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND status = 'active'
     ORDER BY sequence_no ASC
     LIMIT 1`,
    [orderServiceId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findNextPendingByOrderServiceId(client, orderServiceId, currentSequenceNo) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND status = 'pending' AND sequence_no > $2
     ORDER BY sequence_no ASC
     LIMIT 1`,
    [orderServiceId, currentSequenceNo]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function findPendingByStageKey(client, orderServiceId, stageKey) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND stage_key = $2 AND status = 'pending'
     ORDER BY sequence_no ASC, id ASC
     LIMIT 1`,
    [orderServiceId, stageKey]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

/** Any status — first row for this service + stage_key (workflow template key). */
async function findByOrderServiceIdAndStageKey(client, orderServiceId, stageKey) {
  const key = String(stageKey || '').trim();
  if (!key) return null;
  const exact = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND stage_key = $2
     ORDER BY sequence_no ASC, id ASC
     LIMIT 1`,
    [orderServiceId, key]
  );
  if (exact.rows[0]) return toRow(exact.rows[0]);
  const ci = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND LOWER(TRIM(stage_key)) = LOWER($2)
     ORDER BY sequence_no ASC, id ASC
     LIMIT 1`,
    [orderServiceId, key]
  );
  return ci.rows[0] ? toRow(ci.rows[0]) : null;
}

/** Stages whose stage_key starts with prefix (e.g. job_completed). */
async function listByOrderServiceIdAndStageKeyPrefix(client, orderServiceId, keyPrefix) {
  const prefix = String(keyPrefix || '').trim();
  if (!prefix) return [];
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND LOWER(TRIM(stage_key)) LIKE LOWER($2) || '%'
     ORDER BY sequence_no ASC, id ASC`,
    [orderServiceId, prefix]
  );
  return res.rows.map(toRow);
}

async function findLastCompletedByStageKey(client, orderServiceId, stageKey) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1 AND stage_key = $2 AND status = 'completed'
     ORDER BY completed_at DESC NULLS LAST, id DESC
     LIMIT 1`,
    [orderServiceId, stageKey]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markCompleted(client, stageId, completedBy) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'completed',
         completed_at = NOW(),
         completed_by = $2,
         actual_duration_hours =
           CASE
             WHEN started_at IS NULL THEN NULL
             ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)) / 3600.0)::INT)
           END
     WHERE id = $1
     RETURNING *`,
    [stageId, completedBy ?? null]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markActive(client, stageId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'active',
         started_at = COALESCE(started_at, NOW())
     WHERE id = $1
     RETURNING *`,
    [stageId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markSkipped(client, stageId, completedBy) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'skipped',
         completed_at = NOW(),
         completed_by = $2,
         actual_duration_hours =
           CASE
             WHEN started_at IS NULL THEN NULL
             ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)) / 3600.0)::INT)
           END
     WHERE id = $1
     RETURNING *`,
    [stageId, completedBy ?? null]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function markPending(client, stageId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'pending',
         started_at = NULL,
         completed_at = NULL,
         completed_by = NULL,
         actual_duration_hours = NULL
     WHERE id = $1
     RETURNING *`,
    [stageId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function reopenCompletedToActive(client, stageId) {
  const res = await client.query(
    `UPDATE ${TABLE}
     SET status = 'active',
         started_at = NOW(),
         completed_at = NULL,
         completed_by = NULL,
         actual_duration_hours = NULL
     WHERE id = $1
     RETURNING *`,
    [stageId]
  );
  return res.rows[0] ? toRow(res.rows[0]) : null;
}

async function listByOrderServiceId(client, orderServiceId) {
  const res = await client.query(
    `SELECT * FROM ${TABLE}
     WHERE order_service_id = $1
     ORDER BY sequence_no ASC, id ASC`,
    [orderServiceId]
  );
  return res.rows.map(toRow);
}

/**
 * Ensures at most one active stage per order service (excludes keepStageId from demotion).
 * @param {object} [options]
 * @param {'completed'|'pending'} [options.demoteActiveTo='completed'] — reopen flows use `pending`.
 * @param {number|null} [options.completedBy] — when demoting to completed, sets `completed_by`.
 */
async function demoteOtherActiveStages(client, orderServiceId, keepStageId, options = {}) {
  const mode = options.demoteActiveTo === 'pending' ? 'pending' : 'completed';
  const completedBy = options.completedBy ?? null;
  if (mode === 'pending') {
    await client.query(
      `UPDATE ${TABLE}
       SET status = 'pending',
           started_at = NULL,
           completed_at = NULL,
           completed_by = NULL,
           actual_duration_hours = NULL
       WHERE order_service_id = $1 AND status = 'active' AND id <> $2`,
      [orderServiceId, keepStageId]
    );
  } else {
    await client.query(
      `UPDATE ${TABLE}
       SET status = 'completed',
           completed_at = COALESCE(completed_at, NOW()),
           completed_by = COALESCE(completed_by, $3),
           actual_duration_hours =
             CASE
               WHEN started_at IS NULL THEN NULL
               ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)) / 3600.0)::INT)
             END
       WHERE order_service_id = $1 AND status = 'active' AND id <> $2`,
      [orderServiceId, keepStageId, completedBy]
    );
  }
}

/** Marks every `pending` stage with sequence strictly below `beforeSequenceExclusive` as completed. */
async function completePendingStagesBeforeSequence(client, orderServiceId, beforeSequenceExclusive, completedBy) {
  await client.query(
    `UPDATE ${TABLE}
     SET status = 'completed',
         completed_at = NOW(),
         completed_by = $3,
         actual_duration_hours =
           CASE
             WHEN started_at IS NULL THEN NULL
             ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (NOW() - started_at)) / 3600.0)::INT)
           END
     WHERE order_service_id = $1
       AND sequence_no < $2
       AND status = 'pending'`,
    [orderServiceId, beforeSequenceExclusive, completedBy ?? null]
  );
}

/** Sets `is_shown` true for all matching stage_key rows on this order service (idempotent). */
async function setIsShownTrueForStageKeys(client, orderServiceId, stageKeys) {
  await setIsShownForStageKeys(client, orderServiceId, stageKeys, true);
}

/** Sets `is_shown` false for all matching stage_key rows on this order service (idempotent). */
async function setIsShownFalseForStageKeys(client, orderServiceId, stageKeys) {
  await setIsShownForStageKeys(client, orderServiceId, stageKeys, false);
}

async function setIsShownForStageKeys(client, orderServiceId, stageKeys, isShown) {
  if (!stageKeys?.length) return;
  const keys = stageKeys.map((k) => String(k).trim()).filter(Boolean);
  if (!keys.length) return;
  await client.query(
    `UPDATE ${TABLE}
     SET is_shown = $3
     WHERE order_service_id = $1 AND stage_key = ANY($2::text[])`,
    [orderServiceId, keys, isShown === true]
  );
}

module.exports = {
  toRow,
  bulkCreateFromTemplateSteps,
  findById,
  findByIdForClient,
  findActiveByOrderServiceId,
  findNextPendingByOrderServiceId,
  findPendingByStageKey,
  findByOrderServiceIdAndStageKey,
  listByOrderServiceIdAndStageKeyPrefix,
  findLastCompletedByStageKey,
  markCompleted,
  markActive,
  markSkipped,
  markPending,
  reopenCompletedToActive,
  listByOrderServiceId,
  demoteOtherActiveStages,
  completePendingStagesBeforeSequence,
  setIsShownTrueForStageKeys,
  setIsShownFalseForStageKeys,
  setIsShownForStageKeys,
};
