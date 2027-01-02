# J-TOUR Preview deployment architecture

Last updated: 2027-01-03

## Environments

### Public storefront Preview
- URL: https://j-tour-site-preview.tight-band-1bd9.workers.dev
- Worker: `j-tour-site-preview`
- D1 binding: `j-tour-cms-preview` (Preview only)
- Public content endpoint: `GET /api/public/content`; it selects only records with `status = 'published'`.
- Static files are served from the GitHub branch `cms/zero-cost-worker-admin-prototype/public/` through the Worker. Cloudflare caches HTML briefly and static files for five minutes.
- Existing Worker Assets binding is retained as a fallback. No R2 bucket is used.

### Access-gated CMS Preview
- URL: https://j-tour-cms-preview.tight-band-1bd9.workers.dev
- Worker: `j-tour-cms-preview`
- Access application: `J-TOUR CMS Preview`; existing Cloudflare account-member Access policy remains in front of the Worker.
- D1 binding: `j-tour-cms-preview`; existing migrations and Preview data are retained.
- Admin static files are served from `cms/admin/` on the same GitHub branch when `GITHUB_PREVIEW_ASSETS=true`. The previous Worker Assets binding is retained as a fallback.
- API authorization, role checks, CSRF checks, editorial workflow and audit writes remain in the Worker; only static file delivery uses GitHub as the source.
- The `/qa/` route is Access-protected. Requests without an authenticated Access session are redirected to Cloudflare login.

## Why GitHub branch-backed assets

The GitHub repository is public and contains the reviewed Preview frontend/admin source and optimized assets. The Preview Workers proxy only allowlisted repository paths through Cloudflare, with MIME types set by extension and path traversal/hidden paths rejected. This avoids transferring binary files through the ChatGPT runtime, avoids an R2 bucket, and keeps the current PR branch isolated from production.

The Preview Worker does not execute WordPress PHP or plugins. It serves static HTML/CSS/JS/images/fonts from the repository and obtains content from the Preview D1 API.

## Verification

- GitHub Actions run #312 passed on the Preview Worker source update.
- Playwright verifies image decoding, WOFF2 font requests, all four storefront pages, mobile horizontal overflow and expandable navigation.
- Cloudflare Browser Rendering confirmed the storefront home page returned HTTP 200 before the Worker update, and the `/about/` route returned HTTP 200 after the update with the CMS public-content endpoint injected.
- Cloudflare Browser Rendering confirmed the CMS `/qa/` request is redirected to Cloudflare login when no Access session is supplied. Authenticated QA and CMS editing still require a real account-member login.
- Browser Rendering rate limiting prevented reliable verification of every public route in one pass; the GitHub Playwright suite covers all four routes against the checked-in static site.

## Outstanding acceptance gates

- Reconcile the 12 attachment filename mismatches against Elementor media IDs and actual image identity. Do not use filename resemblance as proof.
- Review image alt text and publication rights.
- Complete authenticated CMS browser QA, including edit → save → preview read-back.
- Confirm Events and Booking pages on the live Cloudflare Preview after rate limits clear.
- Complete visual comparison against the original WordPress theme source files.
- Keep PR #70 Draft/unmerged and do not change production DNS, routes, database, or deployment without explicit approval.

## Latest live Preview checks (2027-01-03)

Cloudflare Browser Rendering returned HTTP 200 for:
- `/about/` — About page
- `/events/` — Events page
- `/booking/` — Booking page
- `/api/public/content` — public content endpoint

The public API reads only published rows. A read-only Cloudflare D1 query confirmed the imported Preview records remain drafts: 6 artists, 4 events, 1 partner; page blocks remain home 13, about 16, events 6, booking 33. D1 reported `rows_written = 0` and `changed_db = false` for this verification.

The authenticated browser E2E suite now includes two mocked-API round-trip scenarios:
- Editor changes an artist draft, the UI sends PATCH, then a fresh collection GET returns the saved value.
- Editor changes a typed page block and title, the UI sends PATCH, then a fresh page GET returns the saved block and title.

These tests verify the browser/editor integration and data round-trip contract against a deterministic API mock. They do not replace a live Access-authenticated edit against Preview D1. A real account-member session is still required for that final check.

GitHub Actions run #315 passed on head `1f230a57a3379c533330065582e928536ce947cd`: 129 Node tests, 62 CMS tests, 15 Playwright tests, 3 SQLite migration tests and 15 WordPress importer tests passed; static build/artifact step passed.
