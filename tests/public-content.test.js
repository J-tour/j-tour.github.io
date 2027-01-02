import test from "node:test";
import assert from "node:assert/strict";
import { buildPartnerMarkup, loadPublicContent, validatePublicContent } from "../public/content.js";

const valid = {
  version: 2,
  artists: [{ slug: "artist", name: "Artist", bio: "Bio", bio_en: "", label: "ARTIST" }],
  events: [{ slug: "show", title: "Show", event_date: "2026-12-26", event_time: "19:00", location: "Hsinchu", map_url: "https://maps.example.test" }],
  partners: [{ slug: "partner", name: "Partner", description: "About", website: "https://partner.example.test" }],
  pages: [{
    id: 1, slug: "about", title: "About", title_en: "About",
    blocks: [{ position: 0, block_type: "section_heading", heading_zh: "關於我們", heading_en: "About us", alignment: "left", text_zh: "", text_en: "", dynamic_type: "" }],
  }],
};

function response(data, ok = true) {
  return { ok, async json() { return data; } };
}

test("public content validator accepts the v2 published contract", () => {
  assert.equal(validatePublicContent(valid), true);
});

test("public content validator rejects unknown page and dynamic block types", () => {
  assert.equal(validatePublicContent({ ...valid, pages: [{ ...valid.pages[0], slug: "sample-page" }] }), false);
  const page = { ...valid.pages[0], blocks: [{ ...valid.pages[0].blocks[0], block_type: "dynamic", heading_zh: "", dynamic_type: "unknown" }] };
  assert.equal(validatePublicContent({ ...valid, pages: [page] }), false);
});

test("public content client prefers a valid CMS API response", async () => {
  const calls = [];
  const data = await loadPublicContent({
    apiUrl: "https://cms.example.test/api/public/content",
    fallbackUrl: "/fallback.json",
    fetchImpl: async (url) => { calls.push(url); return response(valid); },
  });
  assert.equal(data.artists[0].name, "Artist");
  assert.deepEqual(calls, ["https://cms.example.test/api/public/content"]);
});

test("public content client falls back to last-known-good data on API failure", async () => {
  const calls = [];
  const data = await loadPublicContent({
    apiUrl: "https://cms.example.test/api/public/content",
    fallbackUrl: "/fallback.json",
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.startsWith("https://")) return response({ version: 1 }, false);
      return response(valid);
    },
  });
  assert.equal(data.events[0].title, "Show");
  assert.deepEqual(calls, ["https://cms.example.test/api/public/content", "/fallback.json"]);
});

test("public content client fails closed when both API and fallback are invalid", async () => {
  await assert.rejects(loadPublicContent({
    fallbackUrl: "/fallback.json",
    fetchImpl: async () => response({ version: 1 }),
  }), /invalid_content_contract/);
});


test("partner renderer escapes source text and only links safe HTTPS URLs", () => {
  const markup = buildPartnerMarkup([
    { name: "<script>alert(1)</script>", description: "Partner & event", website: "https://example.test/path" },
    { name: "No link", description: "", website: "javascript:alert(1)" },
  ]);
  assert.match(markup, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(markup, /Partner &amp; event/);
  assert.match(markup, /href="https:\/\/example\.test\/path"/);
  assert.doesNotMatch(markup, /javascript:/);
  assert.equal((markup.match(/<article class="partner">/g) || []).length, 2);
});
