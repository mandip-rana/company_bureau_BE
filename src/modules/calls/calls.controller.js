const { normalizeId, normalizeIds, parseOptionalId, parseRouteId, requireId, idKey, isValidId, isPresentId, sameId, advisoryLockKeyFromId } = require('../../shared/utils/id.util.js');
const { query } = require('../../database');
const constants = require('../../shared/constants');
const logger = require('../../infrastructure/logger/logger');

function handleResponse(res, status, message, data = null) {
  res.status(status).json({ status, message, data });
}

function normalizeStr(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}

function parseOptionalBoolean(value) {
  if (value == null || value === '') return null;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  return null;
}

function applyTextPresenceFilter(whereClauses, column, hasValue) {
  const expression = `NULLIF(TRIM(c.${column}), '')`;
  if (hasValue === true) {
    whereClauses.push(`${expression} IS NOT NULL`);
  } else if (hasValue === false) {
    whereClauses.push(`${expression} IS NULL`);
  }
}

function buildCallListFilters(query, baseWhereClauses = [], baseParams = []) {
  const whereClauses = [...baseWhereClauses];
  const params = [...baseParams];

  const unassignedOnly = String(query.unassigned || '').toLowerCase() === 'true';
  const direction = normalizeStr(query.direction);
  const agent = normalizeStr(query.agent);
  const search = normalizeStr(query.search);
  const hasTranscript = parseOptionalBoolean(query.has_transcript);
  const hasSummary = parseOptionalBoolean(query.has_summary);

  if (unassignedOnly) whereClauses.push('c.client_id IS NULL');
  if (direction && direction !== 'all') {
    params.push(direction);
    whereClauses.push(`c.direction ILIKE $${params.length}`);
  }
  if (agent && agent !== 'All agents') {
    params.push(agent);
    whereClauses.push(`c.agent_extension ILIKE $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    const searchParam = `$${params.length}`;
    whereClauses.push(`(
      c.external_number ILIKE ${searchParam} OR
      c.agent_extension ILIKE ${searchParam} OR
      c.transcript ILIKE ${searchParam} OR
      c.call_summary ILIKE ${searchParam} OR
      cl.company_name ILIKE ${searchParam} OR
      cl.contact_name ILIKE ${searchParam} OR
      cl.primary_contact_name ILIKE ${searchParam}
    )`);
  }

  applyTextPresenceFilter(whereClauses, 'transcript', hasTranscript);
  applyTextPresenceFilter(whereClauses, 'call_summary', hasSummary);

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  return { whereSql, params };
}

/**
 * 3CX webhook. Matches incoming ExternalNumber to clients.phone (CRM column name).
 */
async function webhook(req, res) {
  let logStatus = 'SUCCESS';
  let logError = null;
  const payload = req.body && typeof req.body === 'object' ? req.body : {};

  try {
    // --- 1. The Time Fallback ---
    // 3CX sometimes sends an empty string for StartTime. 
    // If it's missing or unparseable, fallback to the exact current time.
    let startedAt = null;
    let rawStartTime = String(payload.StartTime || '').trim();
    if (!rawStartTime) {
      startedAt = new Date().toISOString();
      rawStartTime = startedAt; // Use generated time for ID fallback below
    } else {
      const d = new Date(rawStartTime);
      startedAt = !Number.isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
      if (Number.isNaN(d.getTime())) rawStartTime = startedAt;
    }

    // Safely extract core values
    const agentExtension = normalizeStr(payload.AgentExtension);
    const externalNumber = normalizeStr(payload.ExternalNumber);
    const direction = normalizeStr(payload.Direction ?? payload.CallDirection);
    const callStatus = normalizeStr(payload.CallStatus) || 'Completed';

    // --- 2. The Composite ID ---
    // Strictly concatenating AgentExtension_ExternalNumber_StartTime to uniquely identify the call
    const ext = agentExtension || 'unknown';
    const extNum = externalNumber || 'unknown';
    const cxCallId = `${ext}_${extNum}_${rawStartTime}`;

    // --- 3. Duration Parsing ---
    // Handle both strict integers and string formats like "MM:SS" / "HH:MM:SS"
    let durationSeconds = null;
    if (payload.DurationSeconds != null && payload.DurationSeconds !== '') {
      const durStr = String(payload.DurationSeconds).trim();
      if (durStr.includes(':')) {
        const parts = durStr.split(':').map(Number);
        if (parts.length === 3) {
          durationSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
        } else if (parts.length === 2) {
          durationSeconds = parts[0] * 60 + parts[1];
        }
      } else {
        durationSeconds = parseInt(durStr, 10);
      }
      if (Number.isNaN(durationSeconds)) durationSeconds = null;
    }

    // Identify if this external number belongs to an existing client in the CRM
    let clientId = null;
    let status = 'Unassigned';
    if (externalNumber) {
      const clientRes = await query(
        `SELECT id FROM clients WHERE phone IS NOT NULL AND TRIM(phone) = $1 LIMIT 1`,
        [externalNumber]
      );
      if (clientRes.rows.length > 0) {
        clientId = clientRes.rows[0].id;
        status = 'Auto-Assigned';
      }
    }

    // --- 4. Database Insertion (Tier 1 Logging) ---
    // Parameterized query perfectly mapped to our table schema, hardcoding the AI fetch flags
    const insertRes = await query(
      `INSERT INTO calls (
        cx_call_id, external_number, agent_extension, direction,
        duration_seconds, status, started_at, client_id,
        call_status, is_fetch_transcription, transcript, call_summary
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (cx_call_id) DO NOTHING
      RETURNING id`,
      [
        cxCallId,
        externalNumber,
        agentExtension,
        direction,
        Number.isFinite(durationSeconds) ? durationSeconds : null,
        status,
        startedAt,
        clientId,
        callStatus,
        false, // MUST be hardcoded to false (Wait for Cron)
        null,  // MUST be hardcoded to null
        null   // MUST be hardcoded to null
      ]
    );

    const inserted = insertRes.rowCount > 0;
    const id = inserted ? insertRes.rows[0].id : null;

    handleResponse(res, constants.HTTP_STATUS.OK, inserted ? 'Call recorded' : 'Duplicate call ignored', {
      inserted,
      id,
      duplicate: !inserted,
    });
  } catch (err) {
    logStatus = 'ERROR';
    logError = err.message;
    logger.error('3CX webhook processing failed', { message: err.message, stack: err.stack });
    handleResponse(res, constants.HTTP_STATUS.INTERNAL_SERVER_ERROR, 'Webhook processing failed', null);
  } finally {
    // Maintain a raw log of every incoming hit (Success/Error)
    try {
      await query(
        `INSERT INTO call_logs (payload, status, error_message) VALUES ($1, $2, $3)`,
        [JSON.stringify(payload), logStatus, logError]
      );
    } catch (logErr) {
      logger.error('Failed to insert call_logs row', { message: logErr.message });
    }
  }
}

async function list(req, res) {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    const { whereSql, params } = buildCallListFilters(req.query);

    const countSql = `SELECT COUNT(*)::int AS total FROM calls c LEFT JOIN clients cl ON cl.id = c.client_id ${whereSql}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0].total;

    const sql = `
      SELECT
        c.id,
        c.cx_call_id,
        c.external_number,
        c.agent_extension,
        c.direction,
        c.duration_seconds,
        c.transcript,
        c.status,
        c.started_at,
        c.client_id,
        cl.company_name AS client_company,
        COALESCE(cl.contact_name, cl.primary_contact_name) AS client_name,
        c.call_status,
        c.call_summary
      FROM calls c
      LEFT JOIN clients cl ON cl.id = c.client_id
      ${whereSql}
      ORDER BY c.started_at DESC NULLS LAST, c.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const queryParams = [...params, limit, offset];
    const result = await query(sql, queryParams);
    handleResponse(res, constants.HTTP_STATUS.OK, 'Calls retrieved successfully', { rows: result.rows, total, page, limit });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function listByClientId(req, res) {
  try {
    const clientId = parseRouteId(req.params.clientId, 'clientId');
    if (!clientId || !isValidId(clientId)) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client id', null);
    }

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const offset = (page - 1) * limit;

    const { whereSql, params } = buildCallListFilters(req.query, ['c.client_id = $1'], [clientId]);

    const countSql = `SELECT COUNT(*)::int AS total FROM calls c LEFT JOIN clients cl ON cl.id = c.client_id ${whereSql}`;
    const countResult = await query(countSql, params);
    const total = countResult.rows[0].total;

    const sql = `
      SELECT
        c.id,
        c.cx_call_id,
        c.external_number,
        c.agent_extension,
        c.direction,
        c.duration_seconds,
        c.transcript,
        c.status,
        c.started_at,
        c.client_id,
        cl.company_name AS client_company,
        COALESCE(cl.contact_name, cl.primary_contact_name) AS client_name,
        c.call_status,
        c.call_summary
      FROM calls c
      LEFT JOIN clients cl ON cl.id = c.client_id
      ${whereSql}
      ORDER BY c.started_at DESC NULLS LAST, c.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const queryParams = [...params, limit, offset];
    const result = await query(sql, queryParams);

    handleResponse(res, constants.HTTP_STATUS.OK, 'Calls retrieved successfully', { rows: result.rows, total, page, limit });
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function assignClient(req, res) {
  try {
    const id = parseRouteId(req.params.id, 'id');

    const raw = req.body?.client_id;
    if (raw === undefined) {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'client_id is required', null);
    }

    // Explicit null or empty string clears the client link (unassign).
    const unassign =
      raw === null || (typeof raw === 'string' && raw.trim() === '');
    if (unassign) {
      const result = await query(
        `UPDATE calls
         SET client_id = NULL, status = 'Unassigned'
         WHERE id = $1
         RETURNING id, cx_call_id, client_id, status`,
        [id]
      );

      if (result.rowCount === 0) {
        return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Call not found', null);
      }

      handleResponse(res, constants.HTTP_STATUS.OK, 'Call unassigned successfully', result.rows[0]);
      return;
    }

    const clientId = parseInt(raw, 10);

    const result = await query(
      `UPDATE calls
       SET client_id = $1, status = 'Manually Assigned'
       WHERE id = $2
       RETURNING id, cx_call_id, client_id, status`,
      [clientId, id]
    );

    if (result.rowCount === 0) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Call not found', null);
    }

    handleResponse(res, constants.HTTP_STATUS.OK, 'Call assigned successfully', result.rows[0]);
  } catch (err) {
    if (err.code === '23503') {
      return handleResponse(res, constants.HTTP_STATUS.BAD_REQUEST, 'Invalid client_id', null);
    }
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

async function remove(req, res) {
  try {
    const id = parseRouteId(req.params.id, 'id');

    const result = await query('DELETE FROM calls WHERE id = $1 RETURNING id', [id]);
    if (result.rowCount === 0) {
      return handleResponse(res, constants.HTTP_STATUS.NOT_FOUND, 'Call not found', null);
    }

    handleResponse(res, constants.HTTP_STATUS.OK, 'Call deleted successfully', result.rows[0]);
  } catch (err) {
    const status = err.statusCode || constants.HTTP_STATUS.INTERNAL_SERVER_ERROR;
    handleResponse(res, status, err.message || 'Internal server error', null);
  }
}

module.exports = {
  webhook,
  list,
  listByClientId,
  assignClient,
  remove,
};