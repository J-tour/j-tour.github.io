# J-TOUR public storefront preview

This Worker is an isolated, zero-cost preview of the public storefront connected to the CMS preview D1 database.

- URL: `https://j-tour-site-preview.<account-subdomain>.workers.dev`
- D1 binding: the isolated `j-tour-cms-preview` database only.
- The only API route is read-only `GET /api/public/content`; it returns published records only.
- No Access-protected CMS admin routes, write endpoints, production D1, custom domain, DNS route, or production deployment are included.
- The preview Worker injects its same-origin API path into the storefront HTML at request time. The source `public/index.html` remains unconfigured, so merging this branch cannot point the production site at the preview database.
- Deploy only with `wrangler deploy --config cms/wrangler.site-preview.jsonc`. Do not use this config for production.

The preview site intentionally uses the existing storefront files and the preview database. Content remains draft until separately reviewed and published in the CMS preview.
