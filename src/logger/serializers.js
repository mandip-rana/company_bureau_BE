const { sanitizeLogValue } = require('../infrastructure/logger/log-sanitize');

function serializeError(err) {
  if (!err) return err;
  if (typeof err !== 'object') return { message: String(err) };
  return {
    type: err.name || err.constructor?.name,
    message: err.message,
    stack: err.stack,
    code: err.code,
    statusCode: err.statusCode || err.status,
  };
}

function wrapSerializer(fn) {
  return (value) => {
    const serialized = fn(value);
    return sanitizeLogValue(serialized, 'err');
  };
}

const serializers = {
  err: wrapSerializer(serializeError),
  error: wrapSerializer(serializeError),
};

module.exports = {
  serializers,
  serializeError,
};
