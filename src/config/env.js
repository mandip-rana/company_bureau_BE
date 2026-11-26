require('dotenv').config();

function parseEnvBool(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(s)) return false;
  return null;
}

function resolveDisableConsoleOutput() {
  const explicit = parseEnvBool(process.env.DISABLE_CONSOLE_OUTPUT);
  if (explicit === true) return true;
  if (explicit === false) return false;
  return process.env.NODE_ENV === 'production';
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  isDevelopment: process.env.NODE_ENV === 'development',
  isProduction: process.env.NODE_ENV === 'production',
  disableConsoleOutput: resolveDisableConsoleOutput(),
};
