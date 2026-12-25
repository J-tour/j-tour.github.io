# J-TOUR CMS Architecture Decision

**Status:** Proposed for implementation; preview only  
**Date:** 2026-12-25  
**Parent:** [Issue #60](https://github.com/J-tour/j-tour.github.io/issues/60)

## Decision

Adopt **Payload CMS on Cloudflare Workers + D1 + R2** as the first implementation target. Use Payload's official Cloudflare D1 template as the starting point rather than building authentication, media management, collections, and an admin interface from scratch.

The product requirement is a WordPress-like administration experience for 5–30 named users, including staff, artists, and partners. The public J-TOUR website remains a separate frontend.

## Why this option

- Payload provides a full Admin Panel, authentication, collections, access control, versions/drafts, and APIs.
- The official Payload deployment documentation describes a Cloudflare Workers deployment using the D1 SQLite adapter and R2 storage adapter.
- Cloudflare Workers Paid is required for the Admin Panel workload according to the deployment guide; verify actual plan limits and bundle size in preview before enabling production.
- D1 and R2 reduce the need to operate a separate database or media server for this content-management workload.
- Payload is MIT-licensed according to its official getting-started page. Pin versions and re-check transitive dependency licenses before shipping.

## Runtime and service boundaries

- A dedicated CMS Worker, separate from the existing public-site Worker.
- Proposed management hostname: `admin.j-tour.org`; DNS and routing changes are explicitly out of scope until separately approved.
- Dedicated CMS D1 database; do not reuse the Support & Rewards database.
- Dedicated R2 bucket for public website media.
- Payload native authentication for all named CMS users. Cloudflare Access may be used for internal-only operational surfaces but must not prevent invited artists/partners from signing in.
- Public site consumes a versioned read-only published-content API or generated JSON. No privileged writes, service credentials, or admin tokens in browser code.
- Keep preview, staging, and production bindings/secrets isolated.

## User roles and access model

| Role | Scope |
|---|---|
| Super Admin | All configuration, users, roles, content and audit |
| Content Admin | All public content and publish workflow |
| Editor | Assigned collections; submit for review |
| Reviewer | Review, approve or reject; no unrestricted data mutation |
| Artist | Own artist record and approved fields only |
| Partner | Own partner record and approved fields only |

For Artist and Partner, access must be derived from the authenticated user on the server. Never trust a client-supplied owner ID. Enforce record-level and field-level rules for list, read, create, update, delete, relationship population, uploads, bulk operations, REST, GraphQL, and preview routes. Add IDOR and mass-assignment tests.

## Initial collections

- **Artists:** stable ID/slug, bilingual name and biographies, genres, status, portrait, approved links, sort order, owner user.
- **Events:** stable ID/slug, title, start/end date, venue/address, HTTPS map URL, bilingual description, poster, publication state.
- **Partners:** stable ID/slug, bilingual description, HTTPS website, logo, publication state, owner user.
- **Pages/site settings:** fixed page keys, structured sections, CTA and SEO metadata. No arbitrary HTML or JavaScript.
- **Media:** public media only, alt text, rights/source note, MIME and size constraints.
- **Audit events:** actor, action, target, timestamp and outcome; redact credentials and sensitive values.

## Editorial lifecycle

`draft → submitted → reviewed → published`

External Artist and Partner users may submit changes to their own allowed fields but cannot publish directly. A reviewer or authorized content administrator approves the change. Only published records are exposed to the public site. Preview must be authenticated and must not be publicly cacheable or indexable.

## Alternatives considered

1. **Decap CMS / Decap Turbo:** strong Git-based editorial workflow, but collection-level permissions do not provide the required per-artist/per-partner record ownership. GitHub backend write access is also inappropriate for external contributors.
2. **Directus:** excellent data-oriented admin and row-level permissions, but its supported self-hosted distribution is a Docker application. It requires a separate Docker-capable host; Cloudflare Tunnel can front it but does not supply the compute host.
3. **WordPress:** closest familiar UX, but introduces a separate PHP/MySQL application and plugin/security maintenance. It is possible, but less aligned with the current Worker/D1/R2 infrastructure and API-first separation.
4. **Fully bespoke admin:** maximum UX control but duplicates mature CMS capabilities and expands security/maintenance scope.

## Operational constraints

- Do not assume the existing static Worker can host a CMS without a separate deployment target.
- Do not provision production resources, enable billing, mutate DNS, invite real users, or migrate production data without explicit approval.
- Start with a disposable preview environment and synthetic users/data.
- Back up D1 and R2 independently; document restore and rollback before production.
- Do not store credential documents, payment records, or Support & Rewards transactions in this CMS scope.

## Official references

- [Payload production deployment](https://payloadcms.com/docs/production/deployment)
- [Payload Cloudflare D1 template](https://github.com/payloadcms/payload/tree/main/templates/with-cloudflare-d1)
- [Payload getting started and licensing](https://payloadcms.com/get-started)
- [Cloudflare Workers Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Cloudflare D1 and database connectivity](https://developers.cloudflare.com/workers/databases/connecting-to-databases/)
