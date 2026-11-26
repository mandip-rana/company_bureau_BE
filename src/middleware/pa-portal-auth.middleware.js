const jwtService = require('../modules/pa-portal/pa-portal-jwt.service');
const constants = require('../shared/constants');
const logger = require('../infrastructure/logger/logger');

function paPortalAuthMiddleware(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'No token provided' });
    }
    const token = authHeader.substring(7).trim();
    const decoded = jwtService.verifyPaPortalAccessToken(token);
    req.paClient = {
      paClientId: decoded.paClientId,
      email: decoded.email,
    };
    next();
  } catch (err) {
    logger.error('PA portal auth error', { message: err.message });
    res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid or expired token' });
  }
}

module.exports = paPortalAuthMiddleware;
