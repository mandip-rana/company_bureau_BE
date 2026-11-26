# Company Bureau CRM — Security & Compliance Audit

**Audit version:** v3  
**Audit date:** 2026-07-20  
**Repository commit:** `b9ed673a01449c8d91fc186be38de8da7a5a8030`  
**Branch:** `audit/v3`  

**Previous audit:** v2 at commit `unknown` — see [CHANGELOG.md](./CHANGELOG.md) for finding deltas.

## Reports

| Document | Focus |
|----------|--------|
| [01-gdpr-issues.md](./01-gdpr-issues.md) | GDPR / UK GDPR / Local DPA — Compliance Audit |
| [02-unwanted-public-endpoints.md](./02-unwanted-public-endpoints.md) | Unwanted / Public HTTP Endpoints — Security Audit |
| [03-coding-best-practices.md](./03-coding-best-practices.md) | Coding Best Practices — Technical Audit |
| [CHANGELOG.md](./CHANGELOG.md) | v2 → v3 finding status comparison |

## Finding ID prefixes

| Prefix | Document | Count |
|--------|----------|-------|
| `GDPR-` | 01-gdpr-issues.md | 41 |
| `PUB-` | 02-unwanted-public-endpoints.md | 29 |
| `CODE-` | 03-coding-best-practices.md | 680 |

## Severity scale

- **Critical** — Immediate regulatory or security exposure; fix before production exposure
- **High** — Significant gap; address in near-term sprint
- **Medium** — Material weakness with mitigations possible
- **Low** — Minor or operational improvement
- **Informational** — Awareness; acceptable with documented rationale

## Status

This audit documents issues only; it does not implement fixes. This audit is **AI-assisted** — GDPR and public-endpoint findings are produced by an LLM pass over a deterministic route/middleware inventory (see CLAUDE.md). Evidence lines should be spot-checked against the cited file/line before being treated as final, particularly before using a finding to justify a "Resolved" status.

