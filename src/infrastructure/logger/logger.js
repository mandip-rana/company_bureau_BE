/**
 * Backward-compatible entry — existing imports keep working; implementation is Pino.
 * Import logger.js directly (not index.js) to avoid circular deps with database/observability.
 * @see src/logger/
 */
module.exports = require('../../logger/logger');
