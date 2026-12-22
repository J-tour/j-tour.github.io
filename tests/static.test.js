import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

const read = path => readFile(new URL("../public/" + path, import.meta.url), "utf8");

test("J-TOUR brand site has Traditional Chinese, secure metadata and accessible landmarks", async () => {
  const html = await read("index.html");
  assert.match(html, /lang="zh-Hant"/);
  assert.match(html, /name="viewport"/);
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /object-src 'none'/);
  assert.match(html, /form-action 'none'/);
  assert.match(html, /rel="canonical" href="https:\/\/www\.j-tour\.org\//);
  assert.match(html, /property="og:title"/);
  assert.match(html, /class="skip-link"/);
  assert.match(html, /<header class="site-header">/);
  assert.match(html, /<nav class="main-nav"/);
  assert.match(html, /<main id="main">/);
  assert.match(html, /<footer class="site-footer">/);
  assert.match(html, /id="artists"/);
  assert.match(html, /id="updates"/);
  assert.match(html, /id="contact"/);\n  assert.match(html, /href="\\/about\\/"/);\n  assert.match(html, /href="\\/artists\\/"/);\n  assert.match(html, /href="\\/events\\/"/);\n  assert.match(html, /href="\\/guide\\/"/);\n  assert.match(html, /href="\\/contact\\/"/);
  assert.doesNotMatch(html, /購物袋|加入購物車|Shopify|商品結帳/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(html, /\sstyle\s*=/i);
});

test("navigation is keyboard accessible and does not inject untrusted HTML", async () => {
  const js = await read("site.js");
  assert.match(js, /aria-expanded/);
  assert.match(js, /Escape/);
  assert.match(js, /classList\.remove\("is-open"\)/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
});

test("all referenced local assets and SEO files exist", async () => {
  const html = await read("index.html");
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const path = match[1];
    if (/^(?:https?:|mailto:|#)/.test(path)) continue;
    const local = path.startsWith("/") ? path.slice(1) : path.replace(/^\.\//, "");
    await access(new URL("../public/" + local, import.meta.url));
  }
  await access(new URL("../public/robots.txt", import.meta.url));
  await access(new URL("../public/sitemap.xml", import.meta.url));
  await access(new URL("../public/404.html", import.meta.url));
  await access(new URL("../public/assets/og-cover.svg", import.meta.url));
});

test("responsive stylesheet honors reduced motion and visible keyboard focus", async () => {
  const css = await read("styles.css");
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /max-width:850px/);
  assert.match(css, /max-width:640px/);
});

test("all dedicated content pages have unique canonical URLs and shared navigation", async () => {
  const pages = ["about", "artists", "events", "guide", "contact"];
  for (const page of pages) {
    const html = await read(page + "/index.html");
    assert.match(html, /lang="zh-Hant"/, page + " language");
    assert.match(html, new RegExp('rel="canonical" href="https://www\\.j-tour\\.org/' + page + '/"'), page + " canonical");
    assert.match(html, /<main id="main" class="subpage">/, page + " main landmark");
    assert.match(html, /href="\\/artists\\/"/, page + " shared navigation");
    assert.match(html, /href="\\/contact\\/"/, page + " contact CTA");
    assert.match(html, /<title>[^<]+<\\/title>/, page + " title");
  }
});
