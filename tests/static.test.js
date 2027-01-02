import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { PAGES, SHARED, toPreviewHtml } from "../scripts/sync-cms-preview.mjs";
const read = path => readFile(new URL("../public/" + path, import.meta.url), "utf8");

test("every page is Traditional Chinese by default, accessible and CSP constrained", async () => {
  for (const page of PAGES) {
    const html = await read(page);
    assert.match(html, /lang="zh-Hant"/);
    assert.match(html, /name="viewport"/);
    assert.match(html, /Content-Security-Policy/);
    assert.match(html, /script-src 'self'/);
    assert.match(html, /object-src 'none'/);
    assert.match(html, /form-action 'none'/);
    assert.match(html, /<script type="module" src="\.\.?\/busker.js"><\/script>/);
    assert.match(html, /class="skip"/);
    assert.match(html, /<main id="main">/);
    assert.equal(html.match(/<h1/g).length, 1, page);
    assert.doesNotMatch(html, /Shopify|購物袋|日常選物|j-tour\.local/);
    assert.doesNotMatch(html, /\son[a-z]+\s*=|\sstyle\s*=/i);
  }
  const home = await read("index.html");
  for (const id of ["about","members","events","booking","partners"]) assert.match(home, new RegExp("id=\"" + id + "\""));
});

test("all pages share the same header navigation and footer", async () => {
  const shared = async (page) => {
    const html = await read(page);
    const normalize = (part) => part.replaceAll(' aria-current="page"', "").replaceAll('"../', '"./');
    return [html.match(/<header class="site-bar"[\s\S]*?<\/header>/)[0], html.match(/<footer[\s\S]*<\/footer>/)[0]].map(normalize);
  };
  const home = await shared("index.html");
  for (const page of PAGES) assert.deepEqual(await shared(page), home, page);
});

test("last-known-good public snapshot preserves six artists and four events", async () => {
  const snapshot = JSON.parse(await read("data/content-fallback.v2.json"));
  assert.equal(snapshot.version, 2);
  assert.deepEqual(snapshot.artists.map((artist) => artist.name), ["Dipsy","家齊","Sean","昊昊","Kian","忻妍"]);
  assert.deepEqual(snapshot.events.map((event) => event.title), ["【愛的發聲練習 Ⅰ】","【愛的發聲練習 Ⅱ】","彩虹地景音樂會","新竹彩虹文化祭前導活動"]);
  assert.deepEqual(snapshot.partners.map((partner) => partner.name), ["風城部屋"]);
  assert.equal(snapshot.partners[0].website, "https://www.instagram.com/gisneylandhsc/");
  assert.equal(snapshot.events.find((event) => event.event_date === "2026-09-18").event_time, "18:00–20:00");
  const js = await read("busker.js");
  assert.match(js, /loadPublicContent/);
  assert.match(js, /escapeHtml/);
  assert.match(js, /safeExternalUrl/);
  assert.doesNotMatch(js, /const members\s*=/);
  const html = await read("index.html");
  assert.match(html, /class="partner-grid"/);
  assert.match(html, /booking-fallback/);
  await access(new URL("../public/page-renderer.js", import.meta.url));

  await access(new URL("../public/content.js", import.meta.url));
});

test("all referenced local files exist, so nothing depends on the old WordPress host", async () => {
  for (const page of PAGES) {
    const base = new URL("../public/" + page, import.meta.url);
    const html = await read(page);
    for (const match of html.matchAll(/(?:src|href)="(\.{1,2}\/[^"#]*)"/g)) await access(new URL(match[1], base));
  }
  for (const css of ["busker.css", "fonts.css"]) {
    for (const match of (await read(css)).matchAll(/url\("([^"]+)"\)/g)) await access(new URL(match[1], new URL("../public/", import.meta.url)));
  }
  for (const match of (await read("busker.js")).matchAll(/"([\w-]+\.jpg)"/g)) await access(new URL("../public/assets/site/" + match[1], import.meta.url));
  for (const file of ["busker.css", "fonts.css", "busker.js"]) assert.doesNotMatch(await read(file), /wp-content/);
});

test("responsive stylesheet honors reduced motion and visible keyboard focus", async () => {
  const css = await read("busker.css");
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /max-width:767px/);
  assert.match(css, /\.event-grid,\.member-grid\{display:flex/);
});

test("CMS preview storefront is a synced copy that reads the authenticated draft API", async () => {
  const preview = (path) => readFile(new URL("../cms/admin/site/" + path, import.meta.url), "utf8");
  for (const page of PAGES) {
    const html = await preview(page);
    assert.equal(html, toPreviewHtml(await read(page)), page + " is stale: run npm run sync:cms-preview");
    assert.match(html, /name="j-tour-cms-api" content="\/api\/preview\/content"/);
  }
  for (const file of SHARED) assert.equal(await preview(file), await read(file), file + " is stale: run npm run sync:cms-preview");
  assert.match(await preview("busker.js"), /credentials: "include"/);
});
