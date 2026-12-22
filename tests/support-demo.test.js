import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../public/support-demo/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/support-demo/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/support-demo/app.css", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function loadAppAt(localDate) {
  const elements = new Map();
  const documentListeners = {};
  const getElement = (selector) => {
    if (!elements.has(selector)) {
      elements.set(selector, {
        textContent: "", innerHTML: "", disabled: false, hidden: false, value: "",
        dataset: {}, listeners: {}, classList: { add() {}, remove() {} },
        addEventListener(type, handler) { this.listeners[type] = handler; },
        scrollIntoView() {}, reset() {}
      });
    }
    return elements.get(selector);
  };
  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [localDate.getTime()]));
    }
  }
  const document = {
    querySelector: getElement,
    querySelectorAll: () => [],
    addEventListener(type, handler) { documentListeners[type] = handler; }
  };
  const context = {
    Date: FixedDate,
    document,
    window: { setTimeout() {} },
    location: { hash: "" },
    console
  };
  vm.runInNewContext(app, context, { filename: "support-demo/app.js" });
  context.__elements = elements;
  context.__getElement = getElement;
  context.__dispatchClick = (target) => documentListeners.click({ target });
  context.__dispatchElement = (selector, type, event) => elements.get(selector).listeners[type](event);
  return context;
}

function dateOffset(days, base = new Date(2026, 0, 1)) {
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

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

test("all five demo roles and credential reminder thresholds are present", () => {
  for (const role of ["supporter", "artist", "operations", "finance", "super"]) {
    assert.match(app, new RegExp(role));
  }
  for (const threshold of [7, 14, 30, 60, 90]) {
    assert.match(app, new RegExp(`days<=${threshold}`));
  }
  assert.match(app, /逾期/);
  assert.match(app, /data-access/);
});

test("local calendar date generation and day differences are timezone-safe", () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = "Asia/Taipei";
  try {
    const earlyMorning = new Date(2026, 0, 1, 0, 30, 0);
    const context = loadAppAt(earlyMorning);
    assert.equal(context.daysFromNow(0), "2026-01-01");
    assert.equal(context.daysFromNow(1), "2026-01-02");
    assert.equal(context.dayDiff("2026-01-01"), 0);
    assert.equal(context.dayDiff("2026-01-02"), 1);
    assert.equal(context.dayDiff("2025-12-31"), -1);
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});

test("credential reminders switch at each configured boundary", () => {
  const context = loadAppAt(new Date(2026, 0, 1, 12, 0, 0));
  const expected = [
    [-1, "逾期 1 天", "red"],
    [0, "7 天內到期", "red"],
    [7, "7 天內到期", "red"],
    [8, "14 天內到期", "red"],
    [14, "14 天內到期", "red"],
    [15, "30 天內到期", "yellow"],
    [30, "30 天內到期", "yellow"],
    [31, "60 天內到期", "yellow"],
    [60, "60 天內到期", "yellow"],
    [61, "90 天內到期", "yellow"],
    [90, "90 天內到期", "yellow"],
    [91, "有效", "green"]
  ];
  for (const [days, label, tone] of expected) {
    const result = context.reminderFor({ expiry: dateOffset(days), status: "已核發" });
    assert.equal(result.label, label, `unexpected label at ${days} days`);
    assert.equal(result.tone, tone, `unexpected tone at ${days} days`);
    assert.equal(result.days, days);
  }
  assert.equal(context.reminderFor({ expiry: dateOffset(2), status: "申請中" }).label, "申請中");
});

test("credential text is escaped and no upload, payment or external API is wired", () => {
  assert.match(app, /escapeHTML/);
  assert.doesNotMatch(html, /type="file"/);
  assert.doesNotMatch(app, /fetch\s*\(|XMLHttpRequest|paymentIntent|stripe|tappay/i);
});

test("responsive and reduced-motion styles are present", () => {
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});


test("support list add/remove, currency display and mock checkout work through events", () => {
  const context = loadAppAt(new Date(2026, 0, 1, 12, 0, 0));
  const element = (selector) => context.__getElement(selector);
  context.__dispatchClick({ closest(selector) {
    return selector === ".add-tier" ? { dataset: { id: "open" } } : null;
  } });
  assert.equal(String(element("#basket-count").textContent), "1");
  assert.equal(element("#basket-total").textContent, "NT$500");

  context.__dispatchElement("#currency-select", "change", { target: { value: "JPY" } });
  assert.equal(element("#basket-total").textContent, "¥2,325");

  context.__dispatchClick({ closest(selector) {
    return selector === "[data-remove]" ? { dataset: { remove: "0" } } : null;
  } });
  assert.equal(String(element("#basket-count").textContent), "0");
  assert.equal(element("#basket-total").textContent, "¥0");

  context.__dispatchElement("#checkout-button", "click", {});
  assert.match(element("#checkout-result").textContent, /沒有建立訂單或進行付款/);
});

test("artist credential submission stores only in-memory data and escapes HTML", () => {
  const context = loadAppAt(new Date(2026, 0, 1, 12, 0, 0));
  const element = (selector) => context.__elements.get(selector);
  element("#cred-name").value = "<script>alert(1)</script>";
  element("#cred-authority").value = "測試核發機關";
  element("#cred-expiry").value = "2027-02-01";
  element("#cred-status").value = "已核發";
  element("#cred-note").value = "僅供測試";
  const form = element("#credential-form");
  context.__dispatchElement("#credential-form", "submit", {
    preventDefault() {},
    target: form
  });
  assert.match(element("#credential-list").innerHTML, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(element("#credential-list").innerHTML, /<script>/);
  assert.match(element("#credential-feedback").textContent, /儲存於本頁記憶體/);
  assert.equal(form.hidden, true);
});

test("role switch updates the visible permission explanation", () => {
  const context = loadAppAt(new Date(2026, 0, 1, 12, 0, 0));
  context.__dispatchElement("#role-select", "change", { target: { value: "finance" } });
  assert.match(context.__getElement("#permission-copy").textContent, /財務管理員/);
});

test("package metadata no longer describes a Shopify-hosted storefront", () => {
  assert.match(packageJson.description, /Support & Rewards/);
  assert.doesNotMatch(packageJson.description, /Shopify/i);
});
