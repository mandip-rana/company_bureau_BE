const { pool } = require('../../config/database');
const authAuditLogRepo = require('../../database/repositories/auth-audit-log.repository');
const { getRequestContext } = require('./request-context');
const { hashForLogs } = require('./ip-hash.util');

/**
 * @param {import('express').Request} [req]
 * @param {{
 *   portal?: 'crm'|'pa',
 *   userId?: string|null,
 *   paClientId?: string|null,
 *   action: string,
 *   success?: boolean,
 *   failureReason?: string|null,
 *   metadata?: object,
 * }} event
 */
async function recordAuthAuditEvent(event, req = null) {
  try {
    const ctx = getRequestContext();
    const client = await pool.connect();
    try {
      await authAuditLogRepo.insert(client, {
        requestId: ctx?.requestId ?? null,
        portal: event.portal || 'crm',
        userId: event.userId ?? null,
        paClientId: event.paClientId ?? null,
        action: event.action,
        success: event.success !== false,
        failureReason: event.failureReason ?? null,
        ipHash: hashForLogs(req?.ip || req?.socket?.remoteAddress),
        userAgent:
          req?.headers?.['user-agent'] != null
            ? String(req.headers['user-agent']).slice(0, 512)
            : null,
        metadata: event.metadata ?? {},
      });
    } finally {
      client.release();
    }
  } catch (_) {
    /* non-blocking */
  }
}

module.exports = {
  recordAuthAuditEvent,
};
