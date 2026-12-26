import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

function dbFor(role = "editor") {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      statements.push(sql);
      return {
        async first() {
          if (sql.includes("FROM cms_users")) return { id: 12, email: "preview@example.test", role, active: 1 };
          return null;
        },
        async all() {
          if (sql.includes("FROM cms_artists")) return { results: [{ id: 1, slug: "artist", name: "Artist", status: "draft", owner_user_id: 99 }] };
          if (sql.includes("FROM cms_events")) return { results: [] };
          if (sql.includes("FROM cms_partners")) return { results: [] };
          if (sql.includes("FROM cms_pages")) return { results: [{ id: 4, slug: "about", title: "About", title_en: "" }] };
          if (sql.includes("FROM cms_page_blocks")) return { results: [{ page_id: 4, position: 0, block_type: "text", text_zh: "Draft preview", text_en: "" }] };
          return { results: [] };
        },
      };
    },
  };
}

function context() {
  return { access: { async getIdentity() { return { email: "preview@example.test" }; } } };
}

test("draft preview endpoint requires an authenticated Access identity", async () => {
  const response = await worker.fetch(
    new Request("https://cms.example.test/api/preview/content"),
    { DB: dbFor() },
    {},
  );
  assert.equal(response.status, 401);
});

test("draft preview endpoint denies roles without page read permission", async () => {
  const response = await worker.fetch(
    new Request("https://cms.example.test/api/preview/content"),
    { DB: dbFor("artist") },
    context(),
  );
  assert.equal(response.status, 403);
});

test("authorized editors can preview draft content without exposing internal fields", async () => {
  const db = dbFor("editor");
  const response = await worker.fetch(
    new Request("https://cms.example.test/api/preview/content"),
    { DB: db },
    context(),
  );
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.artists[0].name, "Artist");
  assert.equal(data.pages[0].blocks[0].text_zh, "Draft preview");
  assert.equal(JSON.stringify(data).includes("owner_user_id"), false);
  assert.equal(JSON.stringify(data).includes('"status"'), false);
  assert.ok(db.statements.some((sql) => sql.includes("cms_artists") && !sql.includes("status = 'published'")));
  assert.ok(db.statements.some((sql) => sql.includes("cms_page_blocks") && sql.includes("1 = 1")));
});

test("public endpoint remains published-only and unauthenticated", async () => {
  const db = dbFor();
  const response = await worker.fetch(
    new Request("https://cms.example.test/api/public/content"),
    { DB: db },
    {},
  );
  assert.equal(response.status, 200);
  assert.ok(db.statements.some((sql) => sql.includes("cms_artists") && sql.includes("status = 'published'")));
  assert.ok(db.statements.some((sql) => sql.includes("cms_page_blocks") && sql.includes("p.status = 'published'")));
});
