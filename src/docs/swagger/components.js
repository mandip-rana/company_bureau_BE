/** Shared OpenAPI components (schemas, security). */

const components = {
  securitySchemes: {
    bearerAuth: {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description:
        'JWT access token from `POST /api/v1/auth/signin`. In Swagger UI click **Authorize** and paste the token (without the `Bearer ` prefix).',
    },
  },
  schemas: {
    CrmApiResponse: {
      type: 'object',
      description: 'Standard CRM JSON envelope used by most modules.',
      properties: {
        status: { type: 'integer', example: 200 },
        message: { type: 'string', example: 'Operation successful' },
        data: { description: 'Payload (shape varies by endpoint)' },
      },
    },
    PaginatedList: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        total: { type: 'integer', example: 42 },
        page: { type: 'integer', example: 1 },
        limit: { type: 'integer', example: 50 },
        totalPages: { type: 'integer', example: 1 },
      },
    },
    AuthSignInRequest: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email', example: 'agent@companybureau.ie' },
        password: { type: 'string', format: 'password', example: 'YourPassword123!' },
      },
    },
    AuthTokensData: {
      type: 'object',
      properties: {
        accessToken: { type: 'string' },
        refreshToken: { type: 'string' },
        expiresIn: { type: 'integer', example: 3600 },
        permissions: { type: 'array', items: { type: 'object' } },
        user: { type: 'object' },
      },
    },
    ErrorResponse: {
      type: 'object',
      properties: {
        error: { type: 'string', example: 'Invalid or expired token' },
        hint: { type: 'string' },
      },
    },
  },
  parameters: {
    Page: {
      name: 'page',
      in: 'query',
      schema: { type: 'integer', minimum: 1, default: 1 },
      description: 'Page number (1-based).',
    },
    Limit: {
      name: 'limit',
      in: 'query',
      schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
      description: 'Page size.',
    },
    LeadId: {
      name: 'lead_id',
      in: 'path',
      required: true,
      schema: { type: 'integer' },
      example: 498,
    },
    OrderId: {
      name: 'order_id',
      in: 'path',
      required: true,
      schema: { type: 'integer' },
      example: 238,
    },
    ClientId: {
      name: 'client_id',
      in: 'path',
      required: true,
      schema: { type: 'integer' },
      example: 247,
    },
  },
};

module.exports = { components };
