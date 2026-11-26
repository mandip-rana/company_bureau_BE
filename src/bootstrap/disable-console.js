/**
 * Suppress `console.*` in production (GDPR) — structured logs still use Pino `logger`.
 *
 * Env:
 * - DISABLE_CONSOLE_OUTPUT=true  → always suppress
 * - DISABLE_CONSOLE_OUTPUT=false → always allow (e.g. temporary prod debug)
 * - unset → suppress when NODE_ENV=production, allow otherwise
 */

const noop = () => {};

function parseEnvBool(raw) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'n', 'off'].includes(s)) return false;
  return null;
}

function shouldDisableConsoleOutput() {
  const explicit = parseEnvBool(process.env.DISABLE_CONSOLE_OUTPUT);
  if (explicit === true) return true;
  if (explicit === false) return false;
  return process.env.NODE_ENV === 'production';
}

function disableConsoleOutput() {
  if (!shouldDisableConsoleOutput()) return false;

  console.log = noop;
  console.info = noop;
  console.warn = noop;
  console.error = noop;
  console.debug = noop;
  console.trace = noop;
  console.dir = noop;

  return true;
}

const disabled = disableConsoleOutput();

module.exports = {
  shouldDisableConsoleOutput,
  disableConsoleOutput,
  isConsoleOutputDisabled: disabled,
};
