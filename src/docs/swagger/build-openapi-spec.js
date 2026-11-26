const { components } = require('./components');
const { mergeOpenApiModules } = require('./helpers');
const { getApiBaseUrl } = require('./config');
const { allModules: catalogModules } = require('./catalog');
const { parseApiCatalogMarkdown } = require('./parse-api-catalog-md');

let cachedSpec = null;

function buildOpenApiSpec() {
  if (cachedSpec) return cachedSpec;

  const mdModules = parseApiCatalogMarkdown();
  const { paths, tags } = mergeOpenApiModules([...catalogModules, ...mdModules]);
  const baseUrl = getApiBaseUrl();

  cachedSpec = {
    openapi: '3.0.3',
    info: {
      title: 'Company Bureau CRM API',
      version: '1.0.0',
      description: [
        'Interactive API reference for the Company Bureau CRM backend.',
        '',
        '**Getting started**',
        '1. Call `POST /api/v1/auth/signin` with your credentials.',
        '2. Copy `data.accessToken` from the response.',
        '3. Click **Authorize** (top right) and paste the token.',
        '4. Try any protected endpoint.',
        '',
        'Most endpoints return `{ status, message, data }`.',
        'RBAC: your user must have permission for the module (Leads, Orders, Tasks, etc.).',
      ].join('\n'),
      contact: {
        name: 'Company Bureau Engineering',
      },
    },
    servers: [
      { url: baseUrl, description: 'Current environment' },
      { url: 'http://localhost:3000', description: 'Local development' },
    ],
    tags,
    paths,
    components,
  };

  return cachedSpec;
}

module.exports = { buildOpenApiSpec };
