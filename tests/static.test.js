import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
const read = path => readFile(new URL("../public/" + path, import.meta.url), "utf8");

test("J-tour Busker homepage is Traditional Chinese, accessible and CSP constrained", async () => {
  const html = await read("index.html");
  assert.match(html, /lang="zh-Hant"/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /object-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.match(html, /<script type="module" src="\.\/busker.js"><\/script>/);
  assert.match(html, /class="skip"/);
  assert.match(html, /<main id="main">/);
  for (const id of ["about","members","events","booking","partners"]) assert.match(html, new RegExp("id=\"" + id + "\""));
  assert.doesNotMatch(html, /Shopify|購物袋|日常選物/);
  assert.doesNotMatch(html, /\son[a-z]+\s*=|\sstyle\s*=/i);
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

test("all referenced local modules and stylesheets exist", async () => {
  const html = await read("index.html");
  for (const match of html.matchAll(/(?:src|href)="\.\/([^"#]+)"/g)) {
    await access(new URL("../public/" + match[1], import.meta.url));
  }
});

test("responsive stylesheet honors reduced motion and visible keyboard focus", async () => {
  const css = await read("busker.css");
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /max-width:760px/);
  assert.match(css, /\.partner\{align-items:flex-start;flex-direction:column\}/);
});


test("CMS preview storefront uses the same partner renderer and authenticated draft API", async () => {
  const previewHtml = await readFile(new URL("../cms/admin/site/index.html", import.meta.url), "utf8");
  const previewJs = await readFile(new URL("../cms/admin/site/busker.js", import.meta.url), "utf8");
  const previewContent = await readFile(new URL("../cms/admin/site/content.js", import.meta.url), "utf8");
  const publicContent = await read("content.js");
  const publicJs = await read("busker.js");
  const previewFallback = await readFile(new URL("../cms/admin/site/data/content-fallback.v2.json", import.meta.url), "utf8");
  const publicFallback = await read("data/content-fallback.v2.json");
  assert.match(previewHtml, /name="j-tour-cms-api" content="\/api\/preview\/content"/);
  assert.match(previewHtml, /class="partner-grid"/);
  assert.match(previewJs, /renderPartners\(content\.partners\)/);
  assert.equal(previewJs, publicJs);
  assert.equal(previewFallback, publicFallback);
  assert.equal(previewContent, publicContent);
  assert.match(previewJs, /credentials: "include"/);
});
