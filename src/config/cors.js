/**
 * CORS configuration
 *
 * Set CORS_ORIGIN in .env to one or more comma-separated origins, e.g.:
 * CORS_ORIGIN=https://company-bureau-front-end.demos.cozmotec.ie,http://localhost:5173
 *
 * Trailing slashes are normalized so both:
 * https://example.com
 * https://example.com/
 * are treated the same.
 */

function normalizeOrigin(origin) {
  if (!origin || typeof origin !== 'string') return '';
  return origin.trim().replace(/\/+$/, '');
}

function getAllowedOrigins() {
  const raw = process.env.CORS_ORIGIN || '';

  if (!raw) return [];

  return raw
    .split(',')
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);
}

/**
 * Returns CORS options for the `cors` package
 */
function getCorsOptions() {
  const allowedOrigins = getAllowedOrigins();

  return {
    origin: function (origin, callback) {
      // Allow requests with no origin
      // (Postman, curl, mobile apps, server-to-server)
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = normalizeOrigin(origin);

      // Allow wildcard
      if (allowedOrigins.includes('*')) {
        return callback(null, true);
      }

      // Allow if origin is in allowed list
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      return callback(new Error(`CORS policy: Origin ${origin} not allowed`));
    },

    credentials: true,

    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],

    exposedHeaders: ['Content-Disposition'],
  };
}

module.exports = {
  getCorsOptions,
  getAllowedOrigins,
};