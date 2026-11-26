const logger = require('./logger');

function logWithModule(module, level, message, meta = {}) {
  logger.child({ module })[level](message, meta);
}

function logDatabase(message, meta = {}) {
  logWithModule('database', 'debug', message, meta);
}

function logRedis(message, meta = {}) {
  logWithModule('redis', 'debug', message, meta);
}

function logBull(message, meta = {}) {
  logWithModule('bullmq', 'info', message, meta);
}

function logIntegration(message, meta = {}) {
  logWithModule('integration', 'info', message, meta);
}

function logCache(message, meta = {}) {
  logWithModule('cache', 'debug', message, meta);
}

function logWorker(message, meta = {}) {
  logWithModule('worker', 'info', message, meta);
}

function logPerformance(message, meta = {}) {
  logger.performance({ ...meta, message });
}

module.exports = {
  logDatabase,
  logRedis,
  logBull,
  logIntegration,
  logCache,
  logWorker,
  logPerformance,
};
