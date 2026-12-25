# J-TOUR WordPress SQL Migration Plan

**Status:** Proposed; dry-run only  
**Date:** 2026-12-25  
**Parent:** [Issue #60](https://github.com/J-tour/j-tour.github.io/issues/60)

## Source characteristics

The supplied file is a compressed MySQL 8.4 WordPress SQL export. The posts table includes J-TOUR custom post types `jt_member`, `jt_event`, and `jt_partner`, along with standard WordPress records such as `page`, `attachment`, `revision`, `post`, and system/customizer records.

The post metadata includes J-TOUR-specific keys such as:

- Artist: `jt_bio`, `jt_bio_en`, `jt_focus`, `jt_label`, `jt_accent`
- Event: `jt_event_date`, `jt_date`, `jt_title_en`, `jt_location`, `jt_location_en`, `jt_map`, `jt_upcoming`
- Other metadata includes WordPress core fields, attachment metadata, Elementor data, and plugin-specific values. These must not be imported by default.

## Allowlist

1. Published `jt_member` posts → Artists.
2. Published `jt_event` posts → Events.
3. Published `jt_partner` posts → Partners, after explicit partner-field mapping.
4. Specifically approved published `page` posts → structured page sections.
5. `attachment` posts → a media manifest only when actual binary files are available, rights are confirmed, and alt text is reviewed.

The importer must select by explicit post type and status. Never import every post or every postmeta row.

## Explicit exclusions

- `wp_users`, `wp_usermeta`, password hashes, activation keys, and WordPress account data.
- `wp_comments`, `wp_commentmeta`, IP addresses, user agents, and private comments.
- `wp_options`, plugin settings, Elementor internal templates, telemetry, sessions, and transient data.
- Revisions, drafts, pending content, trash, customizer changesets, and unapproved content.
- Any secret, token, private attachment, credential document, or payment-related data.

The raw SQL dump must remain outside Git and must never be exposed through an import endpoint or CI artifact with public access.

## Transform rules

- Preserve stable source IDs as migration references; generate durable CMS IDs/slug keys and store a migration map for reconciliation.
- Convert dates into validated ISO timestamps with an explicit timezone policy.
- Accept map and partner URLs only over HTTPS; reject javascript:, data:, file:, localhost, and malformed URLs.
- Convert rich page content into an allowlisted structured block schema. Do not render raw Elementor JSON or arbitrary HTML as trusted content.
- Treat all imported text as untrusted input and escape/sanitize it at the presentation boundary.
- Keep public biographies and descriptions separate from private ownership/contact metadata.
- Do not infer missing contact details, media files, rights, or event data.

## Media handling

The SQL contains attachment records and metadata but does not prove that original media bytes are present. Build a report of referenced attachment IDs, source URLs, MIME types, dimensions, and parent records. Only import files actually supplied and verified. Upload public images to the dedicated R2 bucket with safe generated object keys, MIME sniffing, file-size limits, alt text, and rights/source notes. Do not copy private documents.

## Importer requirements

- Dry-run by default; require an explicit flag for writing to preview D1.
- Idempotent: repeat runs update/skip using stable source references rather than duplicating records.
- Per-collection metadata allowlists and schema validation.
- Output sanitized counts: eligible, imported, skipped, invalid, missing media, and reasons.
- Never include user records, private text, hashes, or raw SQL snippets in logs.
- Reconciliation report maps every eligible source record to one target record.
- Support rollback by migration batch ID and re-import after correction.
- Unit fixtures cover malformed SQL rows, duplicate IDs, unpublished posts, unknown metadata, hostile HTML, invalid URLs, invalid dates, and missing media.

## Migration sequence

1. Inventory source types and metadata keys without importing.
2. Confirm the allowlist and field mappings in review.
3. Run dry-run against synthetic/local D1; review counts and sanitized report.
4. Import approved content into preview D1 only.
5. Reconcile source and target counts, slugs, bilingual text, ordering, event dates, and media references.
6. Manually review representative artist, event, partner, and page records.
7. Only after separate explicit approval, plan a production import with backup, freeze window, verification, and rollback.

## Acceptance criteria

- No raw SQL or sensitive WordPress tables are committed or logged.
- No WordPress users or password hashes are migrated.
- Dry-run is the default and does not mutate data.
- Repeated import is idempotent.
- Every imported record is traceable to an approved source record.
- All skipped/invalid/missing-media records are explained in the report.
- Public output contains only published, approved fields.
