require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const corsConfig = require('./config/cors');
const rateLimitConfig = require('./config/rateLimit');
const rateLimit = require('express-rate-limit');
const routes = require('./routes');
const errorMiddleware = require('./middleware/error.middleware');
const requestContextMiddleware = require('./middleware/request-context.middleware');
const requestLogger = require('./middleware/requestLogger.middleware');

const app = express();

const DEFAULT_JSON_LIMIT = '100kb';
const SIGNATURE_JSON_LIMIT = '10mb';

const isOutlookSignatureBodyRoute = (req) => {
  if (req.method !== 'POST' && req.method !== 'PUT') return false;
  return /^\/api\/v1\/outlook-mail\/mailboxes\/[^/]+\/signature$/i.test(req.path);
};

app.use(helmet());
app.use(cors(corsConfig));
app.use((req, res, next) => {
  const limit = isOutlookSignatureBodyRoute(req) ? SIGNATURE_JSON_LIMIT : DEFAULT_JSON_LIMIT;
  express.json({ limit })(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: SIGNATURE_JSON_LIMIT }));

app.use(
  rateLimit({
    windowMs: rateLimitConfig.windowMs,
    max: rateLimitConfig.max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      req.path.includes('/admin/queues') ||
      req.path.includes('/email-campaigns/track/open') ||
      req.path.startsWith('/api-swagger-cb-docs')
  })
);

app.use(requestContextMiddleware);
app.use(requestLogger);

// Interactive API docs (opt-in; no overhead when SWAGGER_ENABLED=false / production default)
const { mountSwaggerIfEnabled } = require('./docs/swagger/register-swagger');
mountSwaggerIfEnabled(app);

app.use('/api/v1', routes);

app.use(errorMiddleware);

module.exports = app;