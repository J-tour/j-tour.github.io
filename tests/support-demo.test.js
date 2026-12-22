import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/support-demo/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/support-demo/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/support-demo/app.css", import.meta.url), "utf8");

test("prototype clearly identifies mock-only environment", () => {
  assert.match(html, /DEMO ENVIRONMENT/);
  assert.match(html, /所有資料皆為假資料/);
  assert.match(html, /不會建立真實訂單/);
});
test("supporter flow exposes support tiers, currency selector and safe mock checkout", () => {
  assert.match(html, /支持清單/);
  assert.match(html, /currency-select/);
  assert.match(html, /模擬前往確認/);
  assert.match(app, /沒有建立訂單或進行付款/);
  assert.match(app, /const rates =/);
});
test("role switching and credential reminder thresholds are implemented", () => {
  for (const role of ["supporter","artist","operations","finance","super"]) assert.match(app, new RegExp(role));
  for (const threshold of [7,14,30,60,90]) assert.match(app, new RegExp(`days<=${threshold}`));
  assert.match(app, /逾期/);
  assert.match(app, /finance: \{ sections:\["admin"\]/);
  assert.match(app, /data-access/);
});
test("credential data is rendered as escaped text and no upload/payment provider is wired", () => {
  assert.match(app, /escapeHTML/);
  assert.doesNotMatch(html, /type="file"/);
  assert.doesNotMatch(app, /fetch\s*\(|XMLHttpRequest|paymentIntent|stripe|tappay/i);
});
test("responsive and reduced-motion styles are present", () => {
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
