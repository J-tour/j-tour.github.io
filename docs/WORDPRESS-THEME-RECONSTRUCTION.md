# WordPress theme reconstruction inventory

This document records a static, source-traceable analysis of the supplied WordPress export. It is not an instruction to execute WordPress code.

## Scope and safety

- Source archive: `wp-content.zip`; source database: `local-20261209-131847.sql.gz`.
- Inspected only `wp-content/themes/jtour/`, the `wp-content/uploads/` file inventory, and the allowlisted `wp_posts` / `wp_postmeta` records needed for media reconciliation.
- PHP, JavaScript and CSS were read as source text. No PHP or WordPress plugin was executed.
- WordPress plugin directories, user accounts/password hashes, comments, options, secrets, revisions and trash are excluded from migration.
- Preview content remains draft until explicitly reviewed and published through CMS workflow.

## Original page structure

| Page | Template structure | Main reusable parts |
|---|---|---|
| Home | Hero → About us → Recent activities → compact calendar → Meet the team → Partners → contact CTA | event-card, calendar, members, partners, contact |
| About | Page banner → story → facts → team → gallery → partners/contact | members, partners, contact |
| Events | Page banner → calendar → upcoming events → past events → contact | event-card, contact |
| Booking | Page banner → booking introduction → booking contact form/details → partners → contact | booking-contact, partners, contact |

Shared shell:
- `header.php`: bilingual navigation and responsive menu.
- `footer.php`: bilingual footer, contact/social links and site navigation.
- `assets/css/main.css`: original visual system and responsive layout.
- `assets/js/main.js`: original front-end interactions and navigation/scroll behaviors.

Primary source files:
- `front-page.php`, `page-about.php`, `page-events.php`, `page-booking.php`
- `header.php`, `footer.php`
- `template-parts/event-card.php`, `calendar.php`, `members.php`, `partners.php`, `booking-contact.php`, `contact.php`
- `inc/blocks.php`, `inc/elementor.php`, `setup/elementor-pages.php`

## Original style and interaction assets

| Asset | Source path | Size |
|---|---|---:|
| Main stylesheet | `assets/css/main.css` | 56,344 bytes |
| Main script | `assets/js/main.js` | 8,034 bytes |
| GenWanMin regular | `assets/fonts/GenWanMin2TW-R.woff2` | 2,412,000 bytes |
| GenWanMin semibold | `assets/fonts/GenWanMin2TW-SB.woff2` | 2,476,076 bytes |

The CSS and JS should be ported as reviewed source assets, not copied together with WordPress runtime dependencies. PHP template behavior must be reimplemented in the existing static renderer/CMS rather than interpreted at request time.

## Media reconciliation

The SQL dump contains 41 `attachment` rows. Exact basename matching against the supplied uploads archive found:
- 29 attachment files present.
- 12 attachment files not found by exact basename.
- 9 attachment rows have non-empty `_wp_attachment_image_alt`; 32 do not.

This is an inventory result, not a claim that every present image is approved for publication. Missing media must be reconciled by attachment ID, title, parent post, file metadata and visual review before any replacement is accepted. Do not infer equivalence from similar filenames alone.

Known theme-level media candidates include:
- Hero/about/team: `hero.jpg`, `about.jpg`, `group.jpg`, `m-dipsy.jpg`, `m-haohao.jpg`, `m-kian.jpg`, `m-xinyan.jpg`, `m-jiaqi.jpg`, `m-sean.jpg`.
- Partner and brand: `partner-gisneyland.jpg`, `logo.png`, `logo-mark.png`, `site-icon.png`.
- Event posters: `poster-1.png`, `poster-2.png`, `poster-3.png`, `poster-1-trim.jpg`, `poster-2-trim.jpg`.
- Gallery: `assets/img/gallery/g-75.jpg` through the supplied `g-83.jpg` set.

Some theme media are not SQL attachment records; the final asset allowlist must include only files referenced by the reconstructed pages and approved CMS content. Keep original attachment IDs in the media manifest so future uploads remain traceable.

## Elementor conversion policy

The current CMS supports fixed page keys `home`, `about`, `events`, `booking` and ordered typed blocks. Conversion rules:
1. Keep only explicitly supported text/heading structures and preserve H2/H3 semantics.
2. Pair zh/en text widgets by their verified source order, not by guessed translation.
3. Store plain text and typed fields only; do not import raw Elementor JSON, arbitrary HTML, scripts, styles, iframe/object/embed or unknown widgets.
4. Keep images as explicit media references, keyed by attachment ID and verified file mapping.
5. Leave unsupported calendar/gallery/custom widgets as explicit gaps until implemented and tested; never silently claim full fidelity.

Existing dry-run conversion identified 68 candidate text blocks across the four fixed pages: home 13, about 16, events 6, booking 33. These are candidates for CMS review, not proof of complete visual parity.

## Portable Preview asset policy

Recommended repository layout:
- `public/assets/jtour/theme.css`
- `public/assets/jtour/theme.js`
- `public/assets/jtour/fonts/`
- `public/assets/jtour/images/`
- `docs/wordpress-media-manifest.json` (attachment ID, title, parent, source path, dimensions/size, checksum, alt text, verification state)

Only include the final allowlisted assets. Exclude WordPress plugin source, PHP runtime, backups, uploads unrelated to page content, user data, secrets and database dumps. Prefer Worker Static Assets already used by the Preview; do not create an R2 bucket or paid service.

## Acceptance gates before Preview asset rollout

- [ ] Resolve all 12 unmatched attachment records or mark them intentionally unavailable.
- [ ] Review image identity, crop, alt text and publication rights.
- [ ] Port original CSS/JS without WordPress-only dependencies.
- [ ] Convert supported Elementor content into typed blocks and document unsupported widgets.
- [ ] Confirm all four page structures at desktop and mobile widths.
- [ ] Confirm fonts, images, local links and responsive behavior in the isolated Preview.
- [ ] Verify CMS edits persist in Preview and appear in the public preview only after the intended publish workflow.
- [ ] Run GitHub CI and Playwright link/visual checks.
- [ ] Keep production DNS, production D1, production Worker routes and production deployment untouched until explicit approval.
