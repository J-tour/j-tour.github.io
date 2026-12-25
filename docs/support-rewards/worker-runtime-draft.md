# J-TOUR Support & Rewards — Worker Runtime Scaffold

> Status: local/testable scaffold only. It is not deployed and is not connected to Cloudflare resources.

## Entry point

- Worker module: `src/worker/index.js`
- Runtime contract: Cloudflare module Worker `fetch(request, env, ctx)`
- API prefix: `/v1`
- Health endpoint: `GET /v1/health`
- CORS allowlist binding: `ALLOWED_ORIGINS` (JSON array string or comma-separated origins)

## Implemented in this scaffold

- Unique request ID on every response, echoed in `X-Request-Id` and JSON.
- Consistent JSON error envelope and `Cache-Control: no-store`.
- Exact-origin CORS allowlist; no wildcard credentialed CORS.
- Explicit CORS preflight handling.
- `GET /v1/health` returns only process-level health; it does not assert D1 or provider readiness.
- Planned API paths return `501 NOT_IMPLEMENTED` until a handler and its authentication/authorization are implemented.
- Unknown paths return `404 NOT_FOUND`.

## Deliberately not implemented

- Authentication/session issuance, CSRF token validation or identity provider.
- D1 binding, schema migration execution, repositories or transaction handling.
- R2 upload/download signing or private document storage.
- Payment provider adapter, webhook signature validation, refunds or settlement.
- Email delivery, Workers Cron or reminder claiming.
- Rate limiting, abuse controls and production observability.

Do not expose this scaffold as a production API. In particular, do not add a protected route until authentication, server-side authorization, input validation, idempotency and audit logging are connected together.

## Local validation

From repository root:

```sh
npm run check
npm test
npm run build
```

The worker tests use Node's standard Fetch API primitives and do not require Wrangler or a Cloudflare account.

## Before a real Cloudflare preview

1. Create a separate non-production Worker and D1 database after the organization confirms the account/project.
2. Add explicit allowed origins for the preview site only.
3. Add secrets through Wrangler or the Cloudflare dashboard; never commit them.
4. Apply migrations to a disposable D1 database and run integration tests.
5. Implement and test authentication before exposing artist, finance, operations or admin endpoints.
6. Verify CORS, CSRF, rate limiting, webhook replay protection, request-size limits and audit redaction.
7. Keep production resources, DNS and custom domains untouched until a separate release approval.
