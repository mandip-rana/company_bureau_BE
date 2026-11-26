const fs = require('fs');
const path = require('path');
const pino = require('pino');
const config = require('./config');
const { serializers } = require('./serializers');
const { getRequestContext } = require('./request-context');
const {
  sanitizeLogInfo,
  sanitizeLogString,
  isLogRedactionEnabled,
} = require('../infrastructure/logger/log-sanitize');

function buildContextMixin() {
  const ctx = getRequestContext();
  if (!ctx) return {};
  const out = {};
  if (ctx.requestId) out.requestId = ctx.requestId;
  if (ctx.correlationId) out.correlationId = ctx.correlationId;
  if (ctx.actorType) out.actorType = ctx.actorType;
  if (ctx.actorId) out.actorId = ctx.actorId;
  if (ctx.userId) out.userId = ctx.userId;
  return out;
}

function createPinoOptions() {
  const options = {
    level: config.level,
    timestamp: pino.stdTimeFunctions.isoTime,
    base: {
      service: config.service,
      environment: config.environment,
    },
    serializers,
    mixin() {
      return buildContextMixin();
    },
    formatters: {
      level(label) {
        return { level: label };
      },
      log(object) {
        if (!isLogRedactionEnabled()) return object;
        return sanitizeLogInfo(object);
      },
    },
    hooks: {
      logMethod(inputArgs, method) {
        if (!isLogRedactionEnabled()) {
          return method.apply(this, inputArgs);
        }
        const sanitized = inputArgs.map((arg) => {
          if (arg && typeof arg === 'object' && !Array.isArray(arg)) {
            return sanitizeLogInfo(arg);
          }
          if (typeof arg === 'string') {
            return sanitizeLogString(arg);
          }
          return arg;
        });
        return method.apply(this, sanitized);
      },
    },
  };

  return options;
}

function createTransport() {
  // Future Loki integration (no application code changes required):
  // return pino.transport({
  //   targets: [
  //     { target: 'pino-loki', options: { host: process.env.LOKI_HOST, ... } },
  //     { target: 'pino/file', options: { destination: 1 } },
  //   ],
  // });

  if (config.pretty) {
    return pino.transport({
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l',
        ignore: 'pid,hostname',
        singleLine: false,
      },
    });
  }

  return pino.destination({ dest: 1, sync: false });
}

function createRootLogger() {
  const streams = [{ stream: createTransport() }];

  if (config.logDir) {
    try {
      fs.mkdirSync(config.logDir, { recursive: true });
      streams.push({
        stream: pino.destination({
          dest: path.join(config.logDir, 'combined.log'),
          sync: false,
        }),
      });
    } catch (_) {
      /* optional file logging */
    }
  }

  if (streams.length === 1) {
    return pino(createPinoOptions(), streams[0].stream);
  }

  return pino(createPinoOptions(), pino.multistream(streams));
}

function isErrorLike(value) {
  return (
    value instanceof Error ||
    (value &&
      typeof value === 'object' &&
      typeof value.message === 'string' &&
      typeof value.stack === 'string')
  );
}

function normalizeLogArgs(first, second) {
  if (typeof first === 'string') {
    if (second && typeof second === 'object' && !Array.isArray(second)) {
      return [second, first];
    }
    if (isErrorLike(first)) {
      return [{ err: first }, first.message];
    }
    return [first];
  }

  if (first && typeof first === 'object') {
    if (isErrorLike(first) && !first.err) {
      return [{ err: first }, first.message];
    }
    return second !== undefined ? [first, second] : [first];
  }

  return [first];
}

function resolvePerformanceLevel(kind, durationMs) {
  const ms = Number(durationMs) || 0;
  if (kind === 'job') {
    if (ms >= config.jobPerfErrorMs) return 'error';
    if (ms >= config.jobPerfWarnMs) return 'warn';
    return 'info';
  }
  if (ms >= config.httpPerfErrorMs) return 'error';
  if (ms >= config.httpPerfWarnMs) return 'warn';
  return 'info';
}

function wrapPinoLogger(pinoLogger) {
  const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];

  const wrapped = {};

  for (const level of levels) {
    wrapped[level] = (first, second) => {
      const args = normalizeLogArgs(first, second);
      return pinoLogger[level](...args);
    };
  }

  wrapped.child = (bindings = {}) => wrapPinoLogger(pinoLogger.child(bindings));

  wrapped.performance = (payload = {}) => {
    const {
      module: perfModule,
      operation,
      durationMs,
      kind = 'http',
      message,
      ...rest
    } = payload;
    const level = resolvePerformanceLevel(kind, durationMs);
    const text =
      message ||
      (operation ? `${operation} completed` : 'Operation completed');
    wrapped[level](text, {
      module: perfModule,
      operation,
      durationMs,
      performance: true,
      kind,
      ...rest,
    });
  };

  return wrapped;
}

const rootPino = createRootLogger();
const logger = wrapPinoLogger(rootPino);

module.exports = logger;
