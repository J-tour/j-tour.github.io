# J-TOUR CMS Architecture Decision

**Status:** Proposed for implementation; local/preview only  
**Date:** 2026-12-25  
**Parent:** [Issue #60](https://github.com/J-tour/j-tour.github.io/issues/60)

## Decision

Evaluate **Payload CMS with Cloudflare Workers + D1 + R2** as the preferred implementation target, starting from Payload's official Cloudflare D1 template. The hard operating budget is **NT$0/month**. Payload is a candidate, not an unconditional commitment: the project must pass a free-tier feasibility gate before any hosted preview is enabled.

The product requirement is a WordPress-like administration experience for 5–30 named users, including staff, artists, and partners. The public J-TOUR website remains a separate frontend.

## Zero-cost policy

- Do not enable Cloudflare Workers Paid, paid subscriptions, or any paid third-party service.
- Use local development and existing free-tier quotas first.
- Do not provision resources that require billing or are likely to generate charges.
- If Payload's Admin Panel cannot run reliably within Workers Free CPU, bundle, runtime, or other limits, stop and report the evidence. Do not silently upgrade.
- Evaluate a no-cost alternative while preserving server-side record-level authorization; do not weaken ownership checks merely to fit a free platform.
- Email invitations, managed backups, monitoring, and production operations are out of scope until a genuinely free and safe method is validated or the user separately approves a budget.

## Why evaluate this option

- Payload provides a full Admin Panel, authentication, collections, access control, versions/drafts, and APIs.
- The official Payload deployment documentation describes a Cloudflare Workers deployment using the D1 SQLite adapter and R2 storage adapter.
- The deployment guide has described Paid-plan requirements for the Admin Panel workload. Therefore, this project must verify whether the current version can run within Workers Free before proceeding; if not, the hosted Payload path is blocked under the current budget.
- D1 and R2 may fit the initial content workload within free quotas, but actual usage and limits must be checked.
- Payload is MIT-licensed according to its official getting-started page. Pin versions and re-check transitive dependency licenses before shipping.

## Runtime and service boundaries

- A dedicated CMS Worker, separate from the existing public-site Worker.
- Proposed management hostname: `admin.j-tour.org`; DNS and routing changes are explicitly out of scope until separately approved.
- Dedicated CMS D1 database; do not reuse the Support & Rewards database.
- Dedicated R2 bucket for public website media only if it is available within the free tier and no paid subscription is required.
- Payload native authentication for all named CMS users. Cloudflare Access may be used for internal-only operational surfaces but must not prevent invited artists/partners from signing in.
- Public site consumes a versioned read-only published-content API or generated JSON. No privileged writes, service credentials, or admin tokens in browser code.
- Keep local, preview, and production bindings/secrets isolated. No production bindings are to be provisioned in this phase.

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

## Free-tier feasibility gate

Before enabling any hosted preview, produce a reproducible report for the pinned Payload and adapter versions:

1. Admin Panel production build and Worker bundle size.
2. Workers Free CPU and runtime behavior on representative admin requests.
3. D1 migrations, transactions, and basic CRUD.
4. R2 upload/download behavior and free-tier availability.
5. Login, session handling, access-control hooks, and smoke tests.
6. A usage/cost check confirming no paid plan or subscription was enabled.

If any required behavior cannot pass within the free tier, stop the hosted deployment and evaluate a no-cost alternative. Do not treat a successful local build as proof of hosted compatibility.

## Alternatives considered

1. **Decap CMS / Decap Turbo:** strong Git-based editorial workflow, but collection-level permissions do not provide the required per-artist/per-partner record ownership. GitHub backend write access is also inappropriate for external contributors.
2. **Directus:** excellent data-oriented admin and row-level permissions, but its supported self-hosted distribution is a Docker application. It requires a separate Docker-capable host; Cloudflare Tunnel does not supply the compute host.
3. **WordPress:** closest familiar UX, but introduces a separate PHP/MySQL application and plugin/security maintenance. A zero-cost hosting option with reliable operation still needs validation.
4. **Fully bespoke admin:** maximum UX control but duplicates mature CMS capabilities and expands security/maintenance scope. Consider only if a free hosted CMS cannot satisfy authorization requirements.

## Operational constraints

- Do not assume the existing static Worker can host a CMS without a separate deployment target.
- Do not provision production resources, enable billing, mutate DNS, invite real users, or migrate production data without explicit approval.
- Start with local development and disposable synthetic data.
- Back up D1 and R2 independently; document restore and rollback before production.
- Do not store credential documents, payment records, or Support & Rewards transactions in this CMS scope.
- No production deployment, DNS change, or data import is authorized by this architecture decision.

## Official references

- [Payload production deployment](https://payloadcms.com/docs/production/deployment)
- [Payload Cloudflare D1 template](https://github.com/payloadcms/payload/tree/main/templates/with-cloudflare-d1)
- [Payload getting started and licensing](https://payloadcms.com/get-started)
- [Cloudflare Workers Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Cloudflare D1 and database connectivity](https://developers.cloudflare.com/workers/databases/connecting-to-databases/)
