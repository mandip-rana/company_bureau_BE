const paPortalJwt = require('./pa-portal-jwt.service');
const paPortalNotificationService = require('./pa-portal-notification.service');
const logger = require('../../infrastructure/logger/logger');

const NAMESPACE = '/pa-portal';
const PA_CLIENT_ROOM_PREFIX = 'pa_client:';
const EVENT_UNREAD_COUNT = 'notification:unread_count';
const EVENT_NEW = 'notification:new';

let paIo = null;

function authMiddleware(socket, next) {
  try {
    const token =
      (socket.handshake.auth && socket.handshake.auth.token) ||
      (socket.handshake.query && socket.handshake.query.token) ||
      '';
    if (!token || typeof token !== 'string') {
      return next(new Error('No token provided'));
    }
    const decoded = paPortalJwt.verifyPaPortalAccessToken(token.trim());
    socket.paClientId = String(decoded.paClientId);
    next();
  } catch (err) {
    next(new Error('Invalid or expired token'));
  }
}

/**
 * PA portal notifications on isolated namespace (CRM uses default namespace).
 */
function attach(ioInstance) {
  paIo = ioInstance.of(NAMESPACE);
  paIo.use(authMiddleware);

  paIo.on('connection', (socket) => {
    if (!socket.paClientId) return;
    const room = PA_CLIENT_ROOM_PREFIX + socket.paClientId;
    socket.join(room);
    logger.debug('PA notification socket connected', {
      paClientId: socket.paClientId,
      socketId: socket.id,
    });

    emitUnreadCount(socket.paClientId).catch(() => {});

    socket.on('disconnect', () => {
      logger.debug('PA notification socket disconnected', {
        paClientId: socket.paClientId,
        socketId: socket.id,
      });
    });
  });
}

async function emitUnreadCount(paClientId) {
  if (!paIo || !paClientId) return;
  try {
    const count = await paPortalNotificationService.getUnreadCount(paClientId);
    paIo.to(PA_CLIENT_ROOM_PREFIX + String(paClientId)).emit(EVENT_UNREAD_COUNT, { count });
  } catch (err) {
    logger.warn('pa-portal-notification.socket emitUnreadCount failed', {
      paClientId,
      error: err.message,
    });
  }
}

function emitNewNotification(paClientId, payload) {
  if (!paIo || !paClientId || !payload) return;
  try {
    const { id, title, message } = payload;
    paIo.to(PA_CLIENT_ROOM_PREFIX + String(paClientId)).emit(EVENT_NEW, {
      id,
      title: title ?? 'Notification',
      message: message ?? '',
    });
  } catch (err) {
    logger.warn('pa-portal-notification.socket emitNewNotification failed', {
      paClientId,
      error: err.message,
    });
  }
}

function notifyPaClientLive(paClientId, notification) {
  if (!notification || !paClientId) return;
  emitNewNotification(paClientId, notification);
  emitUnreadCount(paClientId).catch(() => {});
}

module.exports = {
  attach,
  emitUnreadCount,
  emitNewNotification,
  notifyPaClientLive,
  NAMESPACE,
  EVENT_UNREAD_COUNT,
  EVENT_NEW,
};
