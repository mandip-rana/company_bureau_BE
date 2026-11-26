/**
 * Swagger is opt-in in production. When disabled, no UI routes or spec building runs.
 *
 * SWAGGER_ENABLED=true  — force on (any environment)
 * SWAGGER_ENABLED=false — force off
 * (unset)               — on in non-production, off in production
 */
function isSwaggerEnabled() {
  const flag = String(process.env.SWAGGER_ENABLED ?? '')
    .trim()
    .toLowerCase();
  if (flag === 'true' || flag === '1' || flag === 'yes') return true;
  if (flag === 'false' || flag === '0' || flag === 'no') return false;
  return process.env.NODE_ENV !== 'production';
}

/** Fixed Swagger UI mount path (not configurable). */
const SWAGGER_MOUNT_PATH = '/api-swagger-cb-docs';

function getApiBaseUrl() {
  const fromEnv = String(process.env.APP_PUBLIC_URL || '').trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  const port = process.env.PORT || '3000';
  return `http://localhost:${port}`;
}

module.exports = {
  isSwaggerEnabled,
  getApiBaseUrl,
  SWAGGER_MOUNT_PATH,
};
