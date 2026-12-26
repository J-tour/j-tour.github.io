import test from "node:test";
import assert from "node:assert/strict";
import { planPageRendering, renderCmsPages } from "../public/page-renderer.js";

const page = (slug, blocks) => ({ slug, blocks });
const block = (block_type, fields = {}) => ({ block_type, ...fields });

test("page renderer maps the four fixed CMS pages to current single-page mounts", () => {
  const plan = planPageRendering([
    page("home", [block("text", { text_zh: "首頁導言" }), block("dynamic", { dynamic_type: "events_recent" })]),
    page("about", [block("section_heading", { heading_level: 2 }), block("text"), block("dynamic", { dynamic_type: "members" })]),
    page("events", [block("dynamic", { dynamic_type: "calendar" }), block("dynamic", { dynamic_type: "events_upcoming" }), block("dynamic", { dynamic_type: "events_past" })]),
    page("booking", [block("section_heading"), block("text"), block("dynamic", { dynamic_type: "booking_contact" })]),
    page("sample-page", [block("text", { text_zh: "不允許" })]),
  ]);
  assert.equal(plan.homeIntro, "首頁導言");
  assert.equal(plan.hasAboutPage, true);
  assert.equal(plan.showMembers, true);
  assert.equal(plan.eventGroups.join(","), "events_upcoming,events_past");
  assert.equal(plan.bookingBlocks.length, 2);
  assert.equal(plan.bookingContact, true);
  assert.equal(plan.recentEventsFallback, false);
});

test("home recent events are only a fallback when the dedicated events page is absent", () => {
  const plan = planPageRendering([page("home", [block("dynamic", { dynamic_type: "events_recent" })])]);
  assert.equal(plan.recentEventsFallback, true);
  const withEventsPage = planPageRendering([
    page("home", [block("dynamic", { dynamic_type: "events_recent" })]),
    page("events", [block("dynamic", { dynamic_type: "events_upcoming" })]),
  ]);
  assert.equal(withEventsPage.recentEventsFallback, false);
});

test("renderer safely no-ops without a DOM and preserves explicit mapping plan", () => {
  const result = renderCmsPages({ pages: [page("about", [block("text", { text_zh: "<script>alert(1)</script>" })])] });
  assert.equal(result.rendered, false);
  assert.equal(result.plan.aboutBlocks[0].text_zh, "<script>alert(1)</script>");
});

test("unknown pages and unsupported dynamic blocks are never mounted", () => {
  const plan = planPageRendering([
    page("unknown", [block("text", { text_zh: "ignored" })]),
    page("home", [block("dynamic", { dynamic_type: "untyped_custom" })]),
  ]);
  assert.equal(plan.homeIntro, "");
  assert.equal(plan.hasAboutPage, false);
  assert.deepEqual(plan.eventGroups, []);
});

class FakeNode {
  constructor(tag = "node") { this.tag = tag; this.children = []; this.hidden = false; this.className = ""; this._text = ""; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map((child) => child.textContent || "").join(""); }
  append(...nodes) {
    for (const node of nodes) {
      if (node?.isFragment) this.children.push(...node.children);
      else this.children.push(node);
    }
  }
  replaceChildren(...nodes) { this.children = []; this._text = ""; this.append(...nodes); }
  querySelector() { return null; }
}
class FakeDocument {
  constructor() {
    this.nodes = new Map();
    for (const selector of [".hero .lead", ".hero .hero-intro-en", ".about-copy", ".events-grid", ".booking .wrap", ".booking-fallback"]) {
      this.nodes.set(selector, new FakeNode(selector));
    }
  }
  querySelector(selector) { return this.nodes.get(selector) || null; }
  createElement(tag) { return new FakeNode(tag); }
  createTextNode(text) { return new FakeNode(String(text)); }
  createDocumentFragment() { const node = new FakeNode("fragment"); node.isFragment = true; return node; }
}

test("renderer writes untrusted CMS copy as text and preserves safe fallbacks", () => {
  const fake = new FakeDocument();
  const attack = '<img src=x onerror="alert(1)">';
  const result = renderCmsPages({
    document: fake,
    today: "2026-12-26",
    pages: [
      page("home", [block("text", { text_zh: "首頁導言", text_en: "Home intro" })]),
      page("about", [block("section_heading", { heading_zh: "品牌故事", heading_level: 2 }), block("text", { text_zh: attack, text_en: "Plain text" })]),
      page("booking", [block("section_heading", { heading_zh: "邀演服務", heading_en: "Booking" }), block("dynamic", { dynamic_type: "booking_contact" })]),
      page("events", [block("dynamic", { dynamic_type: "events_upcoming" })]),
    ],
    events: [{ event_date: "2027-01-01", title: attack, event_time: "19:00", location: "Hsinchu", map_url: "javascript:alert(1)" }],
  });
  assert.equal(result.rendered, true);
  assert.equal(fake.querySelector(".hero .lead").textContent, "首頁導言");
  assert.equal(fake.querySelector(".hero .hero-intro-en").textContent, "Home intro");
  assert.equal(fake.querySelector(".about-copy").children[0].tag, "h2");
  assert.equal(fake.querySelector(".about-copy").children[0].textContent, "品牌故事");
  assert.equal(fake.querySelector(".about-copy").children[1].textContent, attack + "\\n\\nPlain text");
  assert.equal(fake.querySelector(".booking-fallback").hidden, true);
  const eventRoot = fake.querySelector(".events-grid");
  assert.match(eventRoot.textContent, /即將演出/);
  assert.equal(eventRoot.textContent.includes(attack), true);
  assert.equal(eventRoot.children[0].children[1].children[1].children.some((child) => child.tag === "a"), false);
});
