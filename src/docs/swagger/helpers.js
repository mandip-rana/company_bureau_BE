const { components } = require('./components');

const CRM_RESPONSES = {
  200: {
    description: 'Success',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/CrmApiResponse' },
      },
    },
  },
  201: {
    description: 'Created',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/CrmApiResponse' },
      },
    },
  },
  400: { description: 'Validation error' },
  401: {
    description: 'Missing or invalid JWT',
    content: {
      'application/json': {
        schema: { $ref: '#/components/schemas/ErrorResponse' },
      },
    },
  },
  403: { description: 'RBAC permission denied' },
  404: { description: 'Not found' },
  409: { description: 'Conflict' },
};

/**
 * Build one OpenAPI operation.
 * @param {object} opts
 */
function op(opts) {
  const {
    tag,
    summary,
    description,
    secured = true,
    parameters = [],
    requestBody,
    requestExample,
    responses = {},
    deprecated = false,
  } = opts;

  const operation = {
    tags: [tag],
    summary,
    description: description || summary,
    parameters,
    responses: { ...CRM_RESPONSES, ...responses },
    deprecated,
  };

  if (secured) {
    operation.security = [{ bearerAuth: [] }];
  }

  if (requestBody) {
    operation.requestBody = requestBody;
  } else if (requestExample !== undefined) {
    operation.requestBody = {
      required: true,
      content: {
        'application/json': {
          schema: { type: 'object' },
          example: requestExample,
        },
      },
    };
  }

  return operation;
}

function jsonBody(schemaRef, example, required = true) {
  return {
    required,
    content: {
      'application/json': {
        schema: schemaRef ? { $ref: schemaRef } : { type: 'object' },
        ...(example !== undefined ? { example } : {}),
      },
    },
  };
}

function queryParams(...refsOrObjects) {
  return refsOrObjects.map((p) => {
    if (typeof p === 'string' && p.startsWith('#')) {
      return { $ref: p };
    }
    return p;
  });
}

/**
 * Register endpoints under `/api/v1{basePath}{path}`.
 * @param {object} moduleDef
 * @param {string} moduleDef.tag - OpenAPI tag name
 * @param {string} [moduleDef.description] - Tag description
 * @param {string} moduleDef.basePath - e.g. `/leads`
 * @param {Array} moduleDef.endpoints - { method, path, summary, description?, ...op opts }
 */
function defineModule({ tag, description, basePath, endpoints }) {
  const paths = {};
  for (const ep of endpoints) {
    const fullPath = `/api/v1${basePath}${ep.path}`.replace(/\/{2,}/g, '/');
    const method = String(ep.method || 'get').toLowerCase();
    if (!paths[fullPath]) paths[fullPath] = {};
    const { method: _m, path: _p, ...opOpts } = ep;
    paths[fullPath][method] = op({ tag, ...opOpts });
  }
  return {
    paths,
    tag: { name: tag, description: description || `${tag} APIs` },
  };
}

/** Shorthand: GET list with pagination query params. */
function listEp(path, summary, extra = {}) {
  return {
    method: 'get',
    path,
    summary,
    parameters: queryParams('#/components/parameters/Page', '#/components/parameters/Limit', ...(extra.parameters || [])),
    ...extra,
  };
}

function mergeOpenApiModules(modules) {
  const paths = {};
  const tagMap = new Map();
  for (const mod of modules) {
    Object.assign(paths, mod.paths);
    tagMap.set(mod.tag.name, mod.tag);
  }
  return { paths, tags: [...tagMap.values()] };
}

module.exports = {
  components,
  op,
  jsonBody,
  queryParams,
  defineModule,
  listEp,
  mergeOpenApiModules,
  CRM_RESPONSES,
};
