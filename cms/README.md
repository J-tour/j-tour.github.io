# J-TOUR Zero-cost CMS prototype

This is a lightweight, Cloudflare-native CMS prototype. It replaces the Payload-on-Workers deployment path because Payload's current official documentation says the Admin Panel exceeds the Workers Free 10 ms CPU budget and the official template requires Paid Workers.

## Zero-cost constraints

- No Workers Paid, paid SaaS, paid email, paid monitoring, or paid backup.
- Cloudflare Zero Trust Free currently lists a 50-user limit; suitable only while the entire Access user population remains within that limit.
- Workers Free currently allows 100,000 requests/day and 10 ms CPU/request.
- D1 Free quota and R2 Free quota must be checked against live usage before provisioning. Do not assume that a free quota is available simply because the account has a Free plan.
- This prototype is not production-ready. No Worker, D1 database, R2 bucket, Access application, hostname, or DNS route is provisioned by this code.

## Architecture

- Static admin shell under `admin/`.
- A small Worker API under `src/`.
- D1 schema in `schema.sql`.
- Cloudflare Access authenticates the admin surface. The Worker reads the verified identity through `ctx.access.getIdentity()`; requests without Access identity fail closed.
- D1 maps normalized identity email to an active user and role.
- Artist and Partner queries are scoped server-side to the authenticated user's owner ID. The client never supplies an owner ID.
- Public content is read-only at the exact `GET /api/public/content` path. Configure Access bypass for that exact route only; all admin routes must remain Access-protected.

## Local checks

From repository root:

```sh
node --check cms/src/index.mjs
node --check cms/src/authorization.mjs
node --test cms/tests/*.test.mjs
python3 -m unittest cms.tests.migrations_test
```

For local Worker testing, install Wrangler in this package and run `npm run dev`. The zero UUID in `wrangler.jsonc` is a placeholder for local development only; it must never be used for deployment.

## WordPress content import (local only)

The allowlisted importer is `importer/wp_import.py`. It reads only `wp_posts` and `wp_postmeta` from the supplied MySQL dump; it does not execute SQL or inspect WordPress users, options, comments, Elementor payloads, or other tables. Dry-run is the default:

```sh
python3 cms/importer/wp_import.py /path/to/export.sql.gz --report /tmp/jtour-import-plan.json
```

To test an import against a local SQLite database only, initialize it from `cms/schema.sql` and pass both `--apply --sqlite /path/to/local.sqlite`. Each apply creates a batch ID and stores before/after snapshots. Roll back with `python3 cms/importer/wp_import.py --rollback-batch BATCH_ID --sqlite /path/to/local.sqlite`. Rollback refuses to overwrite rows changed after the batch. New records and records whose mapped content changes are set to `draft`; unchanged reimports preserve their existing editorial state. This importer does not connect to Cloudflare or hosted D1. See `docs/CMS-MIGRATION.md` for the verified source inventory and exclusions.

## Manual setup intentionally deferred

A separate, explicit setup/review is required before creating a D1 database, R2 bucket, Access app, Worker deployment, secrets, hostname, or DNS route. User records must be explicitly provisioned by an administrator; public self-registration is not implemented.

## Known prototype limitations

- The API enforces draft/rejected → submitted → approved/rejected → published → archived transitions, with an audit row for each successful transition. Artists/partners can submit only their own records; reviewers approve/reject; Content Admin/Super Admin publish approved records.
- The admin UI exposes role-appropriate workflow actions and displays editorial state. Events are staff-managed; external artist/partner accounts cannot access event records.
- The API and UI support narrow PATCH updates for artist, partner and staff-managed event records. Submitted, approved, published and archived records are locked from content PATCH.
- The SQLite migration test suite upgrades a synthetic pre-workflow database, verifies row/foreign-key/index/status preservation, checks fresh-schema parity, and simulates a failed migration to verify rollback. It never reads the supplied WordPress dump.
- The local-only WordPress importer is dry-run-first and allowlist-only; pages and media are intentionally deferred.
- Cloudflare Access configuration and the public API bypass policy must be reviewed before any preview is exposed.
- CSRF/origin hardening and workflow audit logging are implemented. Remaining production blockers include user lifecycle management, media uploads, pagination, relationship checks, rate limiting, D1 integration tests and real Cloudflare Access E2E.


### Fixed-key pages and public API

Migration `0006_pages_and_typed_blocks.sql` adds the four approved page keys (`home`, `about`, `events`, `booking`) and ordered typed blocks. Supported block types are section headings, plain text and a closed set of dynamic content renderers. The schema rejects arbitrary Elementor widget types and unknown dynamic block identifiers. Raw Elementor HTML/JSON is never rendered or returned by the public API.

The public `GET /api/public/content` contract is version 2 and includes only published pages and their typed blocks, alongside the published artists, events and partners. Draft pages and internal ownership/status fields are excluded. Page editing/import and media attachment handling remain separate follow-up work.


### Page authoring and editorial workflow

Migrations `0006_pages_and_typed_blocks.sql` and `0007_page_audit.sql` seed the four fixed page records, add revision-based optimistic concurrency, and record page editing/workflow actions. Staff roles can list pages; Content Admin, Super Admin and Editor can edit draft/rejected page titles and typed blocks; Reviewer can review and approve/reject; only Content Admin/Super Admin can publish/archive. Mutations require same-origin requests and use server-side role checks. The static admin includes a page editor for headings, plain text and allowlisted dynamic blocks, including block ordering. This does not import or render raw Elementor markup.


### Public website content client

The public Busker section now consumes the version 2 read-only CMS contract through `public/content.js`. Configure the CMS endpoint in `public/index.html` using the `j-tour-cms-api` meta value only after the public CMS endpoint has been deployed and CORS is allowlisted for the exact production origin. Until then the meta value remains empty and the website uses `public/data/content-fallback.v2.json`, a last-known-good static snapshot. API failures or invalid responses also fall back to that snapshot. No CMS endpoint or DNS route has been configured in this PR.


### Authenticated integration QA and link checks

After opening the Cloudflare Access-protected CMS preview and signing in, visit `/qa/` (or use **連結與整合測試** in the admin top bar). The page runs read-only checks for:
- the current Access identity and CMS role;
- public content, authenticated preview content, collection and page APIs (role-restricted checks are reported as skipped when appropriate);
- the CMS admin shell and all four storefront routes;
- same-origin navigation destinations and local scripts, stylesheets and images;
- HTTPS-only partner and event map links.

The page never submits, edits, publishes, archives, provisions users, or changes workflow state. A skipped check is not a pass. External websites are validated for safe HTTPS URL format only; their availability and third-party authentication are not asserted.

Run the automated browser suite from the repository root with `npm run test:e2e`. It includes admin-to-storefront navigation, storefront route/link resolution, and the authenticated QA report using mocked read-only API responses. The browser suite does not need production credentials and must not be pointed at production for write testing.


## Original WordPress source reconstruction

- Source theme and media audit: [`docs/WORDPRESS-THEME-RECONSTRUCTION.md`](../docs/WORDPRESS-THEME-RECONSTRUCTION.md).
- SQL attachment ID to archive filename inventory: [`docs/wordpress-media-manifest.json`](../docs/wordpress-media-manifest.json).
- These are analysis artifacts only. They do not execute PHP/plugins, upload media, or publish content. The preview asset allowlist and browser validation remain separate acceptance gates.
