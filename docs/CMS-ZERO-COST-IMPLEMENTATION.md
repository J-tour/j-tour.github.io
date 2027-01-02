# J-TOUR CMS — Zero-cost implementation decision

**Date:** 2026-12-25  
**Status:** Prototype only; no account resources provisioned  
**Parent:** #60 · **Implementation:** #65 · **PR:** #70

## Decision

Do not deploy Payload CMS to Cloudflare Workers while the project budget is NT$0/month. Payload's current official production deployment guide states that Workers Free provides 10 ms CPU per request and that login/Admin Panel rendering exceeds that limit. The official Cloudflare D1 template also currently says it can only be deployed on Paid Workers.

The replacement prototype is a small Cloudflare Worker API, static admin interface, D1 database, and Cloudflare Access identity gate. This is not yet a full CMS and is not production-ready.

## Free services and limits

- Cloudflare Workers Free: 100,000 requests/day and 10 ms CPU/request. This is a hard technical constraint, not an invitation to upgrade.
- Cloudflare Zero Trust Free: up to 50 users. The intended 5–30 J-TOUR accounts fit only if all users counted by the account remain within the published cap.
- D1 Free: current quota must be checked against the account before provisioning; this prototype does not create a database.
- R2: deferred. No bucket or upload feature is provisioned in this phase.
- No paid email, monitoring, backup, database, storage, or hosting vendor.

Official sources:
- [Payload deployment guide](https://payloadcms.com/docs/production/deployment)
- [Payload Cloudflare D1 template](https://github.com/payloadcms/payload/tree/main/templates/with-cloudflare-d1)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Workers Access integration](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Cloudflare Zero Trust pricing and user cap](https://www.cloudflare.com/plans/zero-trust-services/)

## Prototype architecture

1. Static admin UI is served by the CMS Worker.
2. Cloudflare Access authenticates a visitor before the admin UI/API is reached.
3. Worker reads verified identity via `ctx.access.getIdentity()`.
4. The normalized email must exist in `cms_users` and be active; no self-registration.
5. D1 owner filters are computed on the server:
   - Artist sees and updates only the Artist record whose `owner_user_id` equals the authenticated CMS user ID.
   - Partner sees and updates only the Partner record whose `owner_user_id` equals the authenticated CMS user ID.
   - The client cannot set or change ownership.
6. Reviewer can read records but cannot mutate content through the current API.
7. Public site content is exposed only at exact `GET /api/public/content`, returning published records and no ownership/user fields. Access setup must bypass only this exact route; all other paths remain protected. CORS is limited to this read-only endpoint; admin API responses do not expose CORS, and mutations enforce same-origin plus Fetch Metadata checks.

## Current code

- `cms/src/index.mjs`: Worker API, Access identity gate, static asset serving, published-only public endpoint, scoped reads and narrow updates.
- `cms/src/authorization.mjs`: pure role/ownership policy functions.
- `cms/schema.sql` and `cms/migrations/0001_init.sql`: D1 schema.
- `cms/admin/`: responsive Traditional Chinese administration shell.
- `cms/tests/`: role/ownership and request-security tests.
- Root GitHub Actions runs syntax checks and CMS tests.

## Known gaps before usable preview

- No D1 database, Access application, Worker, domain or route is created.
- No Access login policy has been configured or verified with external artist/partner accounts.
- No create/edit form UI, submit/review/publish workflow, user management, audit trail, media upload, importer or end-to-end browser tests.
- D1 schema migrations have not been applied to a real D1 instance.
- The public content route's exact-path Access bypass and CORS behavior must be tested in a disposable environment.
- Add audit events, pagination, relationship checks, rate limits and complete CRUD authorization tests.
- No data from the uploaded WordPress SQL dump is imported.

## Setup gate

Before any hosted preview:
1. Confirm the Cloudflare account remains on Workers Free and Zero Trust Free.
2. Confirm Access user count is below 50 and that email one-time PIN or another approved identity method works for external artists/partners.
3. Check existing D1 quota and account usage.
4. Obtain explicit approval before creating even preview resources or configuring Access applications/hostname routes.
5. Use synthetic records only and test IDOR, revoked user, inactive user, field allowlist and public/private response boundaries.
6. Stop if any step requires payment or a security compromise.

## Release policy

No paid upgrade, production deployment, DNS mutation, production data migration, real invitations, or changes to the existing public website are authorized by this prototype.
