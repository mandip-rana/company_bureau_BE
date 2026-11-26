const constants = require('../shared/constants');

/**
 * Optional API key check for server-to-server or webhooks.
 * Set API_KEY in env; client sends X-API-Key header. If no API_KEY in env, skips check.
 */
function apiKeyMiddleware(req, res, next) {
  const expected = process.env.API_KEY;
  if (!expected) return next();
  const key = req.headers['x-api-key'];
  if (!key || key !== expected) {
    return res.status(constants.HTTP_STATUS.UNAUTHORIZED).json({ error: 'Invalid or missing API key' });
  }
  next();
}

module.exports = apiKeyMiddleware;
