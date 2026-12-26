import test from "node:test";
import assert from "node:assert/strict";
import { planPageRendering, renderCmsPages } from "../public/page-renderer.js";

const page = (slug, blocks) => ({ slug, blocks });
const block = (block_type, fields = {}) => ({ block_type, ...fields });

test("page renderer maps the four fixed CMS pages to current single-page mounts", () => {
  const plan = planPageRendering([
    page("home", [block("text", { text_zh: "首頁導言" }), block("dynamic", { dynamic_type: "events_recent" })]),
    page("about", [block("section_heading"), block("text"), block("dynamic", { dynamic_type: "members" })]),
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
