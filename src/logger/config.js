function parseEnvBool(raw, defaultValue) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return defaultValue;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(s)) return false;
  return defaultValue;
}

function parseEnvInt(raw, defaultValue) {
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : defaultValue;
}

const isProduction = process.env.NODE_ENV === 'production';

const config = {
  level: process.env.LOG_LEVEL || 'info',
  service: process.env.LOG_SERVICE || 'crm-api',
  environment: process.env.NODE_ENV || 'development',
  pretty:
    process.env.LOG_PRETTY !== undefined
      ? parseEnvBool(process.env.LOG_PRETTY, !isProduction)
      : !isProduction,
  logDir: process.env.LOG_DIR || null,
  httpPerfWarnMs: parseEnvInt(process.env.SLOW_REQUEST_MS, 300),
  httpPerfErrorMs: parseEnvInt(process.env.HTTP_PERF_ERROR_MS, 1000),
  jobPerfWarnMs: parseEnvInt(process.env.JOB_PERF_WARN_MS, 5000),
  jobPerfErrorMs: parseEnvInt(process.env.JOB_PERF_ERROR_MS, 15000),
};

module.exports = config;
