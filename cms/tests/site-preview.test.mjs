import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/site-preview.mjs";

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
