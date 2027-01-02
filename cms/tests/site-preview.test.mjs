import test from "node:test";
import assert from "node:assert/strict";
import worker, { contentTypeForPath, resolvePublicAssetPath } from "../src/site-preview.mjs";

function fakeDb() {
  const statements = [];
  const db = {
    statements,
    prepare(sql) {
      statements.push(sql);
      return {
        async all() {
          if (sql.includes("cms_artists")) return { results: [{ id: 1, slug: "preview-only", name: "Draft artist" }] };
          if (sql.includes("cms_events")) return { results: [] };
          if (sql.includes("cms_partners")) return { results: [] };
          if (sql.includes("cms_pages")) return { results: [] };
          if (sql.includes("cms_page_blocks")) return { results: [] };
          throw new Error("unexpected_query");
        },
      };
    },
  };
  return db;
}

test("public preview API is read-only and returns the v2 public contract", async () => {
  const DB = fakeDb();
  const response = await worker.fetch(new Request("https://preview.example/api/public/content"), { DB });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.version, 2);
  assert.deepEqual(body.artists, [{ id: 1, slug: "preview-only", name: "Draft artist" }]);
  assert.deepEqual(body.events, []);
  assert.deepEqual(body.partners, []);
  assert.deepEqual(body.pages, []);
  assert.equal(DB.statements.length, 5);
  assert.ok(DB.statements.every((sql) => /status = 'published'/.test(sql)));
});

test("public preview API rejects writes", async () => {
  const response = await worker.fetch(new Request("https://preview.example/api/public/content", { method: "POST" }), { DB: fakeDb() });
  assert.equal(response.status, 405);
  assert.deepEqual(await response.json(), { error: "method_not_allowed" });
});

test("public preview worker exposes no CMS administration routes", async () => {
  const response = await worker.fetch(new Request("https://preview.example/api/admin/users"), { DB: fakeDb() });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("site preview resolves root and nested page routes to static HTML", () => {
  assert.equal(resolvePublicAssetPath("/"), "/index.html");
  assert.equal(resolvePublicAssetPath("/about/"), "/about/index.html");
  assert.equal(resolvePublicAssetPath("/events"), "/events/index.html");
  assert.equal(resolvePublicAssetPath("/booking/"), "/booking/index.html");
  assert.equal(resolvePublicAssetPath("/qa/"), "/qa/index.html");
  assert.equal(resolvePublicAssetPath("/site/about/"), "/site/about/index.html");
});

test("site preview preserves public asset paths and non-ASCII filenames", () => {
  assert.equal(resolvePublicAssetPath("/assets/site/hero.jpg"), "/assets/site/hero.jpg");
  assert.equal(resolvePublicAssetPath("/assets/site/fonts/GenWanMin2TW-R.woff2"), "/assets/site/fonts/GenWanMin2TW-R.woff2");
  assert.equal(resolvePublicAssetPath("/assets/site/演出海報.jpg"), "/assets/site/演出海報.jpg");
});

test("site preview rejects traversal, hidden paths and malformed encodings", () => {
  assert.equal(resolvePublicAssetPath("/../cms/src/index.mjs"), null);
  assert.equal(resolvePublicAssetPath("/%2e%2e/cms/src/index.mjs"), null);
  assert.equal(resolvePublicAssetPath("/.git/config"), null);
  assert.equal(resolvePublicAssetPath("/assets/%E0%A4%A"), null);
});

test("site preview assigns browser-safe MIME types to static assets", () => {
  assert.equal(contentTypeForPath("/index.html"), "text/html; charset=utf-8");
  assert.equal(contentTypeForPath("/busker.css"), "text/css; charset=utf-8");
  assert.equal(contentTypeForPath("/busker.js"), "text/javascript; charset=utf-8");
  assert.equal(contentTypeForPath("/assets/site/hero.jpg"), "image/jpeg");
  assert.equal(contentTypeForPath("/assets/site/fonts/GenWanMin2TW-R.woff2"), "font/woff2");
});
