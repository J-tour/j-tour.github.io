# J-TOUR CMS Architecture Decision

**Status:** Zero-cost prototype; not production-ready  
**Date:** 2026-12-25  
**Parent:** #60 · **Implementation:** #65

## Decision

Use a small Cloudflare Worker API, static administration interface, D1 database and Cloudflare Access identity gate as the prototype architecture, subject to free-tier validation.

Do **not** deploy Payload CMS on Cloudflare Workers while the budget is NT$0/month. Payload's current official deployment guide states that the Workers Free 10 ms CPU limit is exceeded by Admin Panel login/rendering, and the official Cloudflare D1 template currently requires Paid Workers. Payload remains free open-source software, but the supported Workers deployment does not meet this project's zero-cost constraint.

## User and access model

Target 5–30 named staff, artist and partner users. Cloudflare Zero Trust Free currently lists a 50-user limit; this is viable only if the total account population counted by Access remains below that cap.

- Cloudflare Access authenticates the user before the admin app/API is reached.
- The Worker reads verified identity through `ctx.access.getIdentity()`.
- Normalized email must map to an active `cms_users` row.
- No public self-registration. User provisioning and revocation are administrator-only until a secure management workflow is built.
- Super Admin and Content Admin may publish approved records and archive published records. Editor may edit and submit content but cannot approve or publish. Reviewer may approve/reject submitted records but cannot edit or publish. Artist and Partner may edit only their own editable records and submit only those records.
- Artist may read/update only their own artist record and approved fields.
- Partner may read/update only their own partner record and approved fields.
- Owner identity is derived from the authenticated account on the server. Never trust client-supplied owner IDs.

## Runtime boundaries

- Separate CMS Worker; no reuse of the existing public-site Worker or Support & Rewards database.
- Static admin assets are served by the CMS Worker and require an active Access identity plus an active CMS user row.
- D1 stores users and public content records.
- R2 is deferred; no upload capability or bucket is provisioned.
- Public content is exposed only through exact `GET /api/public/content`, returning published records and no user/owner fields. Access setup must bypass only this exact route; all admin routes remain protected. CORS is enabled only for this read-only endpoint. Admin API responses never expose cross-origin CORS headers, and mutations require same-origin requests with Fetch Metadata checks.
- Proposed hostname `admin.j-tour.org` is not configured by this prototype.

## Editorial workflow

Implemented lifecycle: `draft/rejected → submitted → approved/rejected → published → archived`. Transitions use a dedicated same-origin POST endpoint, validate role + ownership + current state on the server, apply conditional status updates, and append an audit record containing actor, action, collection, record, status change and optional note. Content PATCH cannot set status or edit records while submitted/approved/published/archived. Public API still returns only published records. This remains a prototype pending D1 integration and real Access E2E verification.

## Data migration

The supplied WordPress export is handled by the separate [migration plan](CMS-MIGRATION.md). Import only allowlisted published `jt_member`, `jt_event`, `jt_partner`, and specifically approved page records. Dry-run first, idempotent mapping, sanitized reports and rollback are mandatory. Never import WordPress users, hashes, comments, options, private data, drafts, revisions or secrets. No data import is included in this PR.

## Zero-cost guardrails

- No Workers Paid, paid subscription, paid third-party hosting, email, monitoring or backup.
- No production resource, DNS, route, real invitation or data migration is created by this prototype.
- Verify account plan and current quotas before creating even preview resources.
- If the free tier cannot meet security and functionality requirements, stop and report alternatives; do not upgrade.

## Official references

- [Payload production deployment](https://payloadcms.com/docs/production/deployment)
- [Payload Cloudflare D1 template](https://github.com/payloadcms/payload/tree/main/templates/with-cloudflare-d1)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Cloudflare Zero Trust pricing](https://www.cloudflare.com/plans/zero-trust-services/)


## Structured page model

The page model is deliberately fixed-key: `home`, `about`, `events`, and `booking`. `cms_page_blocks` supports only `section_heading`, `text`, and `dynamic` blocks. Dynamic identifiers are allowlisted (`members`, `calendar`, `events_upcoming`, `events_past`, `booking_contact`, `events_recent`, `calendar_compact`). This is a content contract, not an Elementor compatibility layer: arbitrary widget JSON, raw HTML, scripts, style attributes and unknown widget types are excluded. The version 2 public read endpoint selects published pages only and projects a strict public field list.


### Page editing API

- `GET /api/pages`: authenticated staff listing with workflow state and typed blocks.
- `PATCH /api/pages/{fixed-key}`: manager/editor-only draft/rejected edits; accepts only title/title_en and a bounded typed block array. Uses a revision compare-and-set and guarded D1 batch for block replacement and audit insertion.
- `POST /api/pages/{fixed-key}/workflow`: submit, approve, reject, publish and archive with role/state enforcement and atomic audit.
- `GET /api/pages/{fixed-key}/audit`: Super Admin, Content Admin and Reviewer only.
- Revision conflicts and non-editable states fail closed. External Artist/Partner roles cannot list or mutate pages.


## Public website client and fallback

`public/content.js` validates the version 2 public payload before the Busker page uses it. The endpoint is configured through the `j-tour-cms-api` meta tag. An empty value keeps the current website independent and loads `public/data/content-fallback.v2.json`; a configured endpoint is fetched without credentials, and failures/invalid payloads fall back to the static last-known-good snapshot. Production endpoint configuration remains a separate release step after CORS and Access/D1 verification.
