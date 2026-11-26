const logger = require('../../infrastructure/logger/logger');

function isProduction() {
  return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

/**
 * Log mandatory production recommendations for AML (does not exit process).
 */
function validateAmlProductionConfig() {
  if (!isProduction()) return;

  const hasKey = Boolean(
    process.env.AML_TOKEN_ENCRYPTION_KEY && String(process.env.AML_TOKEN_ENCRYPTION_KEY).trim()
  );
  const allowPlain = String(process.env.AML_ALLOW_PLAINTEXT_TOKENS || '').toLowerCase() === 'true';

  if (!hasKey && !allowPlain) {
    logger.warn(
      '[AML] Production: set AML_TOKEN_ENCRYPTION_KEY (32-byte hex or base64) for encrypted token storage, or explicitly set AML_ALLOW_PLAINTEXT_TOKENS=true'
    );
  }

  if (!process.env.AML_WEBHOOK_SECRET || !String(process.env.AML_WEBHOOK_SECRET).trim()) {
    logger.warn(
      '[AML] Production: set AML_WEBHOOK_SECRET and configure AML HQ to send header X-AML-Webhook-Secret (recommended)'
    );
  }

  const base =
    (process.env.AML_WEBHOOK_PUBLIC_URL || process.env.APP_PUBLIC_URL || '').replace(/\/+$/, '');
  if (!base) {
    logger.warn(
      '[AML] Production: set AML_WEBHOOK_PUBLIC_URL or APP_PUBLIC_URL so IDV webhooks and email links resolve correctly'
    );
  }

  if (String(process.env.AML_STRICT_CONFIG || '').toLowerCase() === 'true') {
    if (!hasKey && !allowPlain) {
      throw new Error(
        'AML_STRICT_CONFIG: AML_TOKEN_ENCRYPTION_KEY required in production (or AML_ALLOW_PLAINTEXT_TOKENS=true)'
      );
    }
    if (!process.env.AML_WEBHOOK_SECRET || !String(process.env.AML_WEBHOOK_SECRET).trim()) {
      throw new Error('AML_STRICT_CONFIG: AML_WEBHOOK_SECRET is required');
    }
    if (!base) {
      throw new Error('AML_STRICT_CONFIG: AML_WEBHOOK_PUBLIC_URL or APP_PUBLIC_URL is required');
    }
  }
}

module.exports = {
  validateAmlProductionConfig,
  isProduction,
};
