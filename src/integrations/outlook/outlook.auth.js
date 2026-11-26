/**
 * Outlook backend authentication (application permissions, client credentials).
 * Uses @azure/msal-node so token acquisition works in the same way as oroko-backend.
 * Required: Mail.Read, User.Read.All (application permissions) with admin consent.
 */

const msal = require('@azure/msal-node');
const logger = require('../../infrastructure/logger/logger');

const clientId = process.env.OUTLOOK_CLIENT_ID;
const tenantId = process.env.OUTLOOK_TENANT_ID;
const clientSecret = process.env.OUTLOOK_CLIENT_SECRET;

const config = {
  auth: {
    clientId: clientId || '',
    authority: tenantId ? `https://login.microsoftonline.com/${tenantId}` : null,
    clientSecret: clientSecret || '',
  },
};

let cca = null;
if (clientId && tenantId && clientSecret) {
  cca = new msal.ConfidentialClientApplication(config);
} else {
  logger.warn('Outlook: ConfidentialClientApplication not initialized - missing OUTLOOK_CLIENT_ID, OUTLOOK_TENANT_ID or OUTLOOK_CLIENT_SECRET');
}

/**
 * Get access token using client credentials flow (application permissions).
 * MSAL handles HTTP and caching; use this instead of raw token endpoint calls.
 * @returns {Promise<string>} Access token for Microsoft Graph API
 */
async function getBackendAccessToken() {
  if (!clientId) {
    throw Object.assign(new Error('OUTLOOK_CLIENT_ID is not set'), { statusCode: 503 });
  }
  if (!tenantId) {
    throw Object.assign(new Error('OUTLOOK_TENANT_ID is not set'), { statusCode: 503 });
  }
  if (!clientSecret) {
    throw Object.assign(new Error('OUTLOOK_CLIENT_SECRET is not set'), { statusCode: 503 });
  }
  if (!cca) {
    throw Object.assign(new Error('Outlook auth not initialized. Check OUTLOOK_* env vars.'), { statusCode: 503 });
  }

  const tokenRequest = {
    scopes: ['https://graph.microsoft.com/.default'],
  };

  try {
    const result = await cca.acquireTokenByClientCredential(tokenRequest);
    if (!result || !result.accessToken) {
      throw new Error('Access token is empty or undefined');
    }
    return result.accessToken;
  } catch (error) {
    logger.error('Outlook acquireTokenByClientCredential failed', {
      message: error.message,
      errorCode: error.errorCode,
    });
    throw Object.assign(
      new Error(error.message || 'Outlook token acquisition failed'),
      { statusCode: 502 }
    );
  }
}

module.exports = { getBackendAccessToken, config: { clientId, tenantId } };
