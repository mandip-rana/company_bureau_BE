# Swagger API documentation

> **New APIs:** document each endpoint in [`docs/swagger-api-catalog.md`](./swagger-api-catalog.md) (markdown table under a `## Module` section); on server restart it is read automatically and merged into Swagger at `/api-swagger-cb-docs` — no manual OpenAPI editing required.

Interactive OpenAPI docs for the Company Bureau CRM backend.

## URLs

| URL | Description |
|-----|-------------|
| `/api-swagger-cb-docs` | Swagger UI (try endpoints, see schemas) |
| `/api-swagger-cb-docs/openapi.json` | Raw OpenAPI 3.0 JSON (import into Postman, etc.) |

Example (local): `http://localhost:3000/api-swagger-cb-docs`

## Enable / disable

| Environment | Default |
|-------------|---------|
| `NODE_ENV=production` | **Off** (no docs mounted, no performance impact) |
| Development / staging | **On** |

Override with:

```bash
SWAGGER_ENABLED=true   # force on (e.g. staging demo)
SWAGGER_ENABLED=false  # force off locally
```

Optional (Try it out base URL in the UI):

```bash
APP_PUBLIC_URL=https://company-bureau-backend.demos.cozmotec.ie
```

## Try an authenticated request

1. Open Swagger UI at `/api-swagger-cb-docs`.
2. Run **Auth → POST /api/v1/auth/signin** with your CRM credentials.
3. Copy `data.accessToken` from the response.
4. Click **Authorize** (lock icon), paste the token.
5. Call any protected route (e.g. **Leads → GET /api/v1/leads/list**).

## Response shape

Most CRM modules return:

```json
{
  "status": 200,
  "message": "…",
  "data": { }
}
```

## Adding a new API (developer workflow)

1. Implement the route in `src/modules/.../*.routes.js` (as usual).
2. Open [`docs/swagger-api-catalog.md`](./swagger-api-catalog.md).
3. Add or extend a section:

```markdown
## My Feature
base: /my-feature
description: What this module does in one sentence.

| Method | Path | Summary | Description |
|--------|------|---------|-------------|
| GET | /list | List items | Paginated list; query `page`, `limit`. |
| POST | /create | Create item | Body: `{ "name": "…" }`. |
```

4. Restart the API (or redeploy). The endpoint appears under the matching tag in Swagger UI.

Baseline docs for existing modules live in `src/docs/swagger/catalog/*.js`. Use **this markdown file** for all **new** endpoints going forward (optional: backfill old routes into the catalog JS over time).

## Maintaining docs

| Source | Purpose |
|--------|---------|
| `docs/swagger-api-catalog.md` | **Preferred for new APIs** — auto-merged on startup |
| `src/docs/swagger/catalog/*.js` | Baseline / legacy module definitions |

Docs are built once when Swagger is enabled; production API traffic is unaffected when Swagger is disabled.
