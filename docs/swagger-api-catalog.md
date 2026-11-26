# Swagger API catalog (auto-merged on server start)

**When you add or change a CRM route, add a section below** — on restart (Swagger enabled), this file is read and endpoints appear in `/api-swagger-cb-docs`.

Copy this template for each new module:

```markdown
## My Module Name
base: /route-prefix-from-routes-js
description: One-line explanation of what this module does.

| Method | Path | Summary | Description |
|--------|------|---------|-------------|
| GET | /list | List records | Notes, query params, RBAC section if relevant. |
| POST | /create | Create record | Example body fields. |
```

---

<!-- Add new API sections below this line -->
