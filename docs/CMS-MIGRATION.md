# J-TOUR WordPress SQL Migration Plan

**Status:** Proposed; dry-run only  
**Date:** 2026-12-25  
**Parent:** [Issue #60](https://github.com/J-tour/j-tour.github.io/issues/60)

## Source characteristics

The supplied file is a compressed MySQL 8.4 WordPress SQL export. The posts table includes J-TOUR custom post types `jt_member`, `jt_event`, and `jt_partner`, along with standard WordPress records such as `page`, `attachment`, `revision`, `post`, and system/customizer records.

The post metadata includes J-TOUR-specific keys such as:

- Artist: `jt_bio`, `jt_bio_en`, `jt_focus`, `jt_label`, `jt_accent`
- Event: `jt_event_date`, `jt_date` (mapped to `event_time`), `jt_title_en`, `jt_location`, `jt_location_en`, `jt_map`, `jt_upcoming`
- Other metadata includes WordPress core fields, attachment metadata, Elementor data, and plugin-specific values. These must not be imported by default.

## Allowlist

1. Published `jt_member` posts → Artists.
2. Published `jt_event` posts → Events.
3. Published `jt_partner` posts → Partners, mapping `jt_url`, `jt_caption`, and `jt_caption_en`.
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

### Verified source inventory (uploaded export)

The inspected export contains 95 WordPress post rows: 6 published `jt_member`, 4 published `jt_event`, 1 published `jt_partner`, 5 published `page`, 41 inherited attachments, plus system records and revisions. The current importer handles only the three J-TOUR custom post types and preserves the event time label in `event_time`. Published pages remain excluded until their individual page-to-block mappings are approved; attachment rows are metadata only and no media bytes were included in this SQL archive.

The five published pages consist of four J-TOUR pages (`home`, `about`, `events`, `booking`) plus the default `sample-page`. Their Elementor layouts contain bilingual `jtour-section-head` widgets and dynamic `jtour-block` types (`members`, `calendar`, `events_upcoming`, `events_past`, `booking_contact`, `events_recent`, `calendar_compact`), plus image/gallery widgets. The home page also contains one untyped `jtour-block`, which requires manual inspection. These page records are not imported until each block has a defined CMS schema and rendering contract; raw Elementor JSON is never treated as trusted content.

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
- Support rollback by migration batch ID and re-import after correction (implemented for local SQLite with post-import change conflict protection).
- Unit fixtures cover malformed SQL rows, duplicate IDs, unpublished posts, unknown metadata, hostile HTML, invalid URLs, invalid dates, and missing media.

## Importer implementation

The first importer implementation is `cms/importer/wp_import.py`. It parses only exact `wp_posts` and `wp_postmeta` INSERT statements as data; it never executes SQL and never reads user, options, comments, Elementor, or other tables. Run a local dry-run with:

```sh
python3 cms/importer/wp_import.py /path/to/export.sql.gz --report /tmp/jtour-import-plan.json
```

The default is report-only. A local SQLite apply requires both `--apply` and `--sqlite`, and the target must already have `cms/schema.sql` applied. Each apply creates a batch ID and stores before/after snapshots for each target record. Roll back with `python3 cms/importer/wp_import.py --rollback-batch BATCH_ID --sqlite /path/to/local.sqlite`; rollback is atomic and refuses to overwrite any row changed after the batch. New records and records whose mapped content changes are set to `draft`, including source records that were published in WordPress. Unchanged reimports preserve the existing CMS editorial state, avoiding accidental demotion of already-reviewed content. This tool does not connect to Cloudflare or hosted D1.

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


## Page mapping boundary

Migration `0006_pages_and_typed_blocks.sql` creates fixed-key page records and typed blocks. The currently identified J-TOUR source widgets map conceptually to section headings, plain text, and the closed dynamic block allowlist. The home page's untyped custom widget is intentionally excluded. This migration does not import Elementor JSON, arbitrary HTML, images or gallery data; page records remain absent until content conversion and media rights checks are completed.


## Page authoring and workflow

Migration `0006_pages_and_typed_blocks.sql` seeds four fixed page keys and adds a revision counter for optimistic concurrency. Migration `0007_page_audit.sql` adds page-specific audit records. The admin page editor supports typed section headings, plain-text blocks, and the allowlisted dynamic blocks; content remains draft until submitted, reviewed and explicitly published. No Elementor raw JSON or media files are imported.


## Preview source reconciliation (2026-12-26)

- Source archive fingerprint: `local-20261209-131847.sql.gz`, SHA-256 `d38debcd19ffac391e0d3d3b41ee9e3e91dbaf1947841db19e19c129c8f9f8a1`.
- Extracted a sanitized, allowlisted fixture containing only the 11 published J-TOUR collection records and mapped metadata. The fixture excludes WordPress users, comments, options, secrets, raw Elementor JSON and media metadata.
- Read-only comparison against the isolated `j-tour-cms-preview` D1 confirms all 11 source IDs are present: 6 artists, 4 events and 1 partner. Mapped slugs, names/titles, bilingual bios/descriptions, event dates/times/locations/map URLs, partner URL and `sort_order` match the source-normalizer output. All 11 remain `draft`; no publishing occurred.
- One target-only enrichment was found: artist source ID 11 (`昊昊`) has `name_en = "Haw"` in preview D1. The supplied SQL has no `jt_name_en` metadata for this record and the importer intentionally maps `name_en` to an empty value. This is recorded as a target-only enrichment, not treated as source data and not overwritten.
- Added `cms/tests/fixtures/wp-source-collections.json` and `cms/tests/source_parity_test.py`. The fixture contains the sanitized source snapshot plus a read-only snapshot of the preview D1. CI runs the real importer normalizer against the source fixture and compares every mapped field to the D1 snapshot, including source IDs, normalized slugs, bilingual fields, event fields, partner fields, sort order and draft state; the one documented target-only enrichment is explicitly allowlisted. Raw SQL remains outside Git and CI does not connect to live D1; the live comparison above was a separate read-only check.
- The four imported pages contain 68 typed blocks (home 13, about 16, events 6, booking 33), all draft. A source-side page dry-run was independently recomputed from the supplied SQL, then compared to the hosted D1 rows using a deterministic SHA-256 over every ordered block field. All four page hashes match exactly:
  - about (source page 22, 16 blocks): `9961e4bdbe33de420662e0a72381139fec95035cf5568aa5fd1693710d335f1f`
  - booking (source page 24, 33 blocks): `f125e1c9e8cfc1199501dce788a2b3aa8b6221a97675321e573bddae555d7da4`
  - events (source page 23, 6 blocks): `9c2f38da68049133cfea43fc556274ffccff397fc90332c65010db4ddd7701c5`
  - home (source page 73, 13 blocks): `51045eba1f359b659099b7fd862d08628703ee197c76a4ae958f9565a331568e`
- The page hash reconciliation was a separate read-only source-to-D1 check; CI currently automates the allowlisted collection fixture and the page converter's unit tests. A repeatable live D1 hash export is a follow-up before claiming the page hash comparison itself runs on every CI build.
- The CMS preview storefront is available under `/site/` on the Access-protected preview Worker and reads draft content from same-origin `/api/preview/content`. The public endpoint remains published-only. Partner cards now render from the API using escaped text and HTTPS-only links.
- No production endpoint, DNS, route, database, media or paid service was changed.
