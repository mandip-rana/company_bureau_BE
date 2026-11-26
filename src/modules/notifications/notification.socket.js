const jwtService = require('../auth/jwt.service');
const notificationService = require('./notification.service');
const logger = require('../../infrastructure/logger/logger');

const USER_ROOM_PREFIX = 'user:';
const EVENT_UNREAD_COUNT = 'notification:unread_count';
const EVENT_NEW = 'notification:new';

let io = null;

/**
 * Authenticate socket handshake with JWT (Bearer token in auth.token or query.token).
 * Sets socket.userId for use in connection handler.
 */
function authMiddleware(socket, next) {
  try {
    const token =
      (socket.handshake.auth && socket.handshake.auth.token) ||
      (socket.handshake.query && socket.handshake.query.token) ||
      '';
    if (!token || typeof token !== 'string') {
      return next(new Error('No token provided'));
    }
    const decoded = jwtService.verifyAccessToken(token.trim());
    socket.userId = decoded.userId;
    next();
  } catch (err) {
    next(new Error('Invalid or expired token'));
  }
}

/**
 * Attach Socket.IO to the server: auth, join user room, expose emitUnreadCount.
 * Call from server.js after creating the io instance.
 * @param {import('socket.io').Server} ioInstance
 */
function attach(ioInstance) {
  io = ioInstance;
  io.use(authMiddleware);

  io.on('connection', (socket) => {
    const userId = socket.userId;
    const room = USER_ROOM_PREFIX + userId;
    socket.join(room);
    logger.debug('Notification socket connected', { userId, socketId: socket.id });

    // Send current unread count so badge loads instantly without a REST call
    emitUnreadCount(userId).catch(() => {});

    socket.on('disconnect', () => {
      logger.debug('Notification socket disconnected', { userId, socketId: socket.id });
    });
  });
}

/**
 * Emit current unread count to a user (all their connected sockets).
 * Call after creating a notification (task/lead services) or after mark-as-read/dismiss.
 * Safe to call when io is not attached (no-op). Does not throw.
 * @param {number} userId - recipient user id
 */
async function emitUnreadCount(userId) {
  if (!io || !userId) return;
  try {
    const count = await notificationService.getUnreadCount(userId);
    io.to(USER_ROOM_PREFIX + userId).emit(EVENT_UNREAD_COUNT, { count });
  } catch (err) {
    logger.warn('notification.socket emitUnreadCount failed', { userId, error: err.message });
  }
}

/**
 * Emit a new-notification event to a user so the UI can show a toast instantly.
 * Call after creating a notification (when create returned a non-null notification).
 * Payload: { id, title, message }.
 * Safe to call when io is not attached (no-op). Does not throw.
 * When sending both: call emitNewNotification() first, then emitUnreadCount(), so the
 * badge count matches the toast immediately.
 * @param {number} userId - recipient user id
 * @param {{ id: number, title?: string, message: string }} payload
 */
function emitNewNotification(userId, payload) {
  if (!io || !userId || !payload) return;
  try {
    const { id, title, message } = payload;
    io.to(USER_ROOM_PREFIX + userId).emit(EVENT_NEW, {
      id,
      title: title ?? 'Notification',
      message: message ?? '',
    });
  } catch (err) {
    logger.warn('notification.socket emitNewNotification failed', { userId, error: err.message });
  }
}

module.exports = {
  attach,
  emitUnreadCount,
  emitNewNotification,
  EVENT_UNREAD_COUNT,
  EVENT_NEW,
};
