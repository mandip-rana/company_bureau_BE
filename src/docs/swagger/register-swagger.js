const { isSwaggerEnabled, SWAGGER_MOUNT_PATH } = require('./config');

/**
 * Mount Swagger UI when enabled. No-op otherwise (zero spec build, no extra deps loaded).
 * @param {import('express').Express} app
 * @returns {string|null} mount path or null
 */
function mountSwaggerIfEnabled(app) {
  if (!isSwaggerEnabled()) {
    return null;
  }

  const swaggerUi = require('swagger-ui-express');
  const { buildOpenApiSpec } = require('./build-openapi-spec');
  const spec = buildOpenApiSpec();

  const swaggerOptions = {
    explorer: true,
    customSiteTitle: 'Company Bureau CRM API',
    swaggerOptions: {
      persistAuthorization: true,
      displayRequestDuration: true,
      filter: true,
      tryItOutEnabled: true,
    },
  };

  // Relax CSP for Swagger UI static assets (global helmet stays unchanged).
  const swaggerCsp = (req, res, next) => {
    res.removeHeader('Content-Security-Policy');
    next();
  };

  app.use(SWAGGER_MOUNT_PATH, swaggerCsp, swaggerUi.serve);
  app.get(SWAGGER_MOUNT_PATH, swaggerCsp, swaggerUi.setup(spec, swaggerOptions));
  app.get(`${SWAGGER_MOUNT_PATH}/openapi.json`, (req, res) => {
    res.json(spec);
  });

  return SWAGGER_MOUNT_PATH;
}

module.exports = { mountSwaggerIfEnabled, isSwaggerEnabled };
