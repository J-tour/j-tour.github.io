// Copies the public storefront into the CMS preview (cms/admin/site), pointing it at the draft API.
// Run after changing storefront files: npm run sync:cms-preview
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const PAGES = ["index.html", "about/index.html", "events/index.html", "booking/index.html"];
export const SHARED = ["busker.css", "fonts.css", "lang.js", "busker.js", "content.js", "page-renderer.js", "data/content-fallback.v2.json"];
export const toPreviewHtml = (html) => html.replace('name="j-tour-cms-api" content=""', 'name="j-tour-cms-api" content="/api/preview/content"');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const from = new URL("../public/", import.meta.url);
  const to = new URL("../cms/admin/site/", import.meta.url);
  await rm(to, { recursive: true, force: true });
  for (const file of [...PAGES, ...SHARED]) await mkdir(dirname(fileURLToPath(new URL(file, to))), { recursive: true });
  for (const file of PAGES) await writeFile(new URL(file, to), toPreviewHtml(await readFile(new URL(file, from), "utf8")));
  for (const file of SHARED) await cp(new URL(file, from), new URL(file, to));
  await cp(new URL("assets/site/", from), new URL("assets/site/", to), { recursive: true });
}
