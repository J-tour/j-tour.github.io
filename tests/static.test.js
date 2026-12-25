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

test("reconstructed public content includes all six artists, four events and partner", async () => {
  const js = await read("busker.js");
  for (const name of ["Dipsy","家齊","Sean","昊昊","Kian","忻妍"]) assert.ok(js.includes('name:"' + name + '"'));
  for (const event of ["愛的發聲練習 Ⅰ","愛的發聲練習 Ⅱ","彩虹地景音樂會","新竹彩虹文化祭前導活動"]) assert.ok(js.includes(event));
  assert.match(js, /09\.18/);
  assert.match(js, /const escapeHtml=/);
  assert.match(js, /safeExternalUrl=/);
  assert.match(js, /escapeHtml\(safeExternalUrl\(e\.map\)\)/);
  assert.doesNotMatch(js, /href="\$\{e\.map\}"/);
  const html = await read("index.html");
  assert.match(html, /風城部屋/);
  assert.match(html, /gisneylandhsc/);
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
});
