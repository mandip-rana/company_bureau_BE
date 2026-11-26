/**
 * Realtime email events (Socket.IO). Complements notification socket on same io instance.
 */

const outlookMailboxRepo = require('../../database/repositories/outlook-mailbox.repository');
const { pool } = require('../../config/database');
const logger = require('../../infrastructure/logger/logger');

const USER_ROOM_PREFIX = 'user:';
const EVENT_NEW_EMAIL = 'email:new';

let io = null;

function attach(ioInstance) {
  io = ioInstance;
}

/**
 * Notify users who own / can see this mailbox.
 * @param {{ mailboxEmail: string, mailboxType?: string, message: object }} payload
 */
async function emitNewEmail(payload) {
  if (!io || !payload?.mailboxEmail) return;
  const mailboxEmail = String(payload.mailboxEmail).trim();
  try {
    const client = await pool.connect();
    let userIds = [];
    try {
      const mailbox = await outlookMailboxRepo.findByEmail(client, mailboxEmail);
      if (mailbox?.user_id) userIds.push(Number(mailbox.user_id));
      if (payload.mailboxType === 'SYSTEM' || mailbox?.mailbox_type === 'SYSTEM') {
        const res = await client.query(
          `SELECT DISTINCT user_id FROM outlook_mailboxes WHERE is_active = true AND user_id IS NOT NULL`
        );
        userIds = [...new Set([...userIds, ...res.rows.map((r) => Number(r.user_id)).filter(Boolean)])];
      }
    } finally {
      client.release();
    }
    const eventPayload = {
      mailboxEmail,
      mailboxType: payload.mailboxType || null,
      message: payload.message || null,
    };
    for (const userId of userIds) {
      io.to(USER_ROOM_PREFIX + userId).emit(EVENT_NEW_EMAIL, eventPayload);
    }
  } catch (err) {
    logger.warn('email.socket emitNewEmail failed', { error: err.message });
  }
}

module.exports = {
  attach,
  emitNewEmail,
  EVENT_NEW_EMAIL,
};
