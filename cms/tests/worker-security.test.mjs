import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

function fakeDB() {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 7, email: "artist@example.test", role: "artist", active: 1 };
              if (sql.includes("FROM cms_artists")) return { id: Number(values[0]), owner_user_id: 7 };
              return null;
            },
            async all() { return { results: [] }; },
            async run() { return { success: true }; },
          };
        },
        async all() { return { results: [] }; },
      };
    },
  };
}

const ctx = { access: { async getIdentity() { return { email: "artist@example.test" }; } } };

test("API denies requests without Cloudflare Access identity", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/me"), { DB: fakeDB() }, {});
  assert.equal(response.status, 401);
});

test("API denies identities not provisioned in the CMS user table", async () => {
  const db = { prepare() { return { bind() { return { async first() { return null; } }; } }; } };
  const response = await worker.fetch(new Request("https://admin.example.test/api/me"), { DB: db }, ctx);
  assert.equal(response.status, 401);
});

test("public content endpoint is GET-only", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/public/content", { method: "POST" }), { DB: fakeDB() }, {});
  assert.equal(response.status, 405);
});

test("unknown routes fail closed after authentication", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/admin/not-a-route"), { DB: fakeDB() }, ctx);
  assert.equal(response.status, 404);
});

test("admin shell is served only after Access authentication", async () => {
  const assets = { async fetch() { return new Response("admin-shell", { status: 200 }); } };
  const denied = await worker.fetch(new Request("https://admin.example.test/"), { DB: fakeDB(), ASSETS: assets }, {});
  assert.equal(denied.status, 401);
  const allowed = await worker.fetch(new Request("https://admin.example.test/"), { DB: fakeDB(), ASSETS: assets }, ctx);
  assert.equal(allowed.status, 200);
  assert.equal(await allowed.text(), "admin-shell");
});

test("external artist cannot mass-assign owner or publication status", async () => {
  const request = new Request("https://admin.example.test/api/artists/10", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bio: "Updated", owner_user_id: 99 }),
  });
  const response = await worker.fetch(request, { DB: fakeDB() }, ctx);
  assert.equal(response.status, 400);
});

test("public published-content route is available without an admin session", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/public/content"), { DB: fakeDB() }, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data, { version: 2, artists: [], events: [], partners: [], pages: [] });
});

test("public API returns only published fixed-key pages and typed blocks", async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        async all() {
          if (sql.includes("FROM cms_pages")) return { results: [{ id: 4, slug: "about", title: "關於我們", title_en: "About" }] };
          if (sql.includes("FROM cms_page_blocks")) return { results: [{ page_id: 4, position: 0, block_type: "dynamic", heading_zh: "", heading_en: "", alignment: "left", text_zh: "", text_en: "", dynamic_type: "members" }] };
          return { results: [] };
        },
      };
    },
  };
  const response = await worker.fetch(new Request("https://admin.example.test/api/public/content"), { DB: db }, {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.version, 2);
  assert.deepEqual(data.pages, [{
    id: 4, slug: "about", title: "關於我們", title_en: "About",
    blocks: [{ position: 0, block_type: "dynamic", heading_zh: "", heading_en: "", alignment: "left", text_zh: "", text_en: "", dynamic_type: "members" }],
  }]);
  assert.ok(statements.some((sql) => sql.includes("cms_pages") && sql.includes("status = 'published'")));
  assert.ok(statements.some((sql) => sql.includes("cms_page_blocks") && sql.includes("p.status = 'published'")));
  assert.equal(JSON.stringify(data).includes("owner_user_id"), false);
  assert.equal(JSON.stringify(data).includes("status"), false);
});

function pageApiDB(role = "editor", status = "draft", revision = 3) {
  const batches = [];
  const db = {
    batches,
    prepare(sql) {
      return {
        sql,
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("FROM cms_users")) return { id: 9, email: "editor@example.test", role, active: 1 };
          if (sql.includes("FROM cms_pages")) return { id: 44, status, revision, slug: "about" };
          return null;
        },
        async all() { return { results: [] }; },
      };
    },
    async batch(statements) {
      batches.push(statements);
      return statements.map((_, index) => index === 0 ? { meta: { changes: 1 } } : { meta: { changes: 1 } });
    },
  };
  return db;
}

test("external roles cannot list fixed-key CMS pages", async () => {
  const db = {
    prepare(sql) {
      return { bind() { return this; }, async first() { return { id: 7, email: "artist@example.test", role: "artist", active: 1 }; }, async all() { return { results: [] }; } };
    },
  };
  const response = await worker.fetch(new Request("https://admin.example.test/api/pages"), { DB: db }, ctx);
  assert.equal(response.status, 403);
});

test("page editor rejects unknown block types and unsafe fields", async () => {
  const db = pageApiDB();
  const request = new Request("https://admin.example.test/api/pages/about", {
    method: "PATCH",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ blocks: [{ block_type: "dynamic", dynamic_type: "unknown_widget" }] }),
  });
  const response = await worker.fetch(request, { DB: db }, { access: { async getIdentity() { return { email: "editor@example.test" }; } } });
  assert.equal(response.status, 400);
  assert.equal(db.batches.length, 0);
});

test("page editor updates blocks with revision compare-and-set and audit", async () => {
  const db = pageApiDB("editor", "draft", 3);
  const request = new Request("https://admin.example.test/api/pages/about", {
    method: "PATCH",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ title: "關於我們", blocks: [{ block_type: "section_heading", heading_zh: "我們的堅持", heading_en: "What we stand for", heading_level: 2, alignment: "left" }] }),
  });
  const response = await worker.fetch(request, { DB: db }, { access: { async getIdentity() { return { email: "editor@example.test" }; } } });
  assert.equal(response.status, 200);
  assert.equal(db.batches.length, 1);
  assert.match(db.batches[0][0].sql, /revision = \?/);
  assert.ok(db.batches[0].some((statement) => statement.sql.includes("heading_level")));
  assert.ok(db.batches[0].some((statement) => statement.sql.includes("cms_page_audit_log")));
});

test("page workflow permits editor submission and writes audit atomically", async () => {
  const db = pageApiDB("editor", "draft", 1);
  const request = new Request("https://admin.example.test/api/pages/about/workflow", {
    method: "POST",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ action: "submit" }),
  });
  const response = await worker.fetch(request, { DB: db }, { access: { async getIdentity() { return { email: "editor@example.test" }; } } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, status: "submitted" });
  assert.equal(db.batches.length, 1);
  assert.ok(db.batches[0][1].sql.includes("cms_page_audit_log"));
});

test("reviewer cannot edit page content", async () => {
  const db = pageApiDB("reviewer", "draft", 1);
  const request = new Request("https://admin.example.test/api/pages/about", {
    method: "PATCH",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ title: "Not allowed" }),
  });
  const response = await worker.fetch(request, { DB: db }, { access: { async getIdentity() { return { email: "editor@example.test" }; } } });
  assert.equal(response.status, 403);
});

test("oversized PATCH body is rejected", async () => {
  const request = new Request("https://admin.example.test/api/artists/10", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bio: "x".repeat(17000) }),
  });
  const response = await worker.fetch(request, { DB: fakeDB() }, ctx);
  assert.equal(response.status, 413);
});

test("partner website updates must use HTTPS", async () => {
  const partnerCtx = { access: { async getIdentity() { return { email: "partner@example.test" }; } } };
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 8, email: "partner@example.test", role: "partner", active: 1 };
              if (sql.includes("FROM cms_partners")) return { id: Number(values[0]), owner_user_id: 8 };
              return null;
            },
            async run() { return { success: true }; },
          };
        },
      };
    },
  };
  const request = new Request("https://admin.example.test/api/partners/20", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ website: "javascript:alert(1)" }),
  });
  const response = await worker.fetch(request, { DB: db }, partnerCtx);
  assert.equal(response.status, 400);
});

test("artist cannot update a record owned by another account", async () => {
  const otherCtx = { access: { async getIdentity() { return { email: "other-artist@example.test" }; } } };
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 99, email: "other-artist@example.test", role: "artist", active: 1 };
              if (sql.includes("FROM cms_artists")) return { id: Number(values[0]), owner_user_id: 7 };
              return null;
            },
            async run() { throw new Error("must not write"); },
          };
        },
      };
    },
  };
  const request = new Request("https://admin.example.test/api/artists/10", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ bio: "Unauthorized" }),
  });
  const response = await worker.fetch(request, { DB: db }, otherCtx);
  assert.equal(response.status, 404);
});


test("Access identity provider errors fail closed as 401", async () => {
  const brokenCtx = { access: { async getIdentity() { throw new Error("identity unavailable"); } } };
  const response = await worker.fetch(new Request("https://admin.example.test/api/me"), { DB: fakeDB() }, brokenCtx);
  assert.equal(response.status, 401);
});

test("cross-origin PATCH is rejected even for an authenticated user", async () => {
  const request = new Request("https://admin.example.test/api/artists/10", {
    method: "PATCH",
    headers: {
      origin: "https://www.j-tour.org",
      "content-type": "application/json",
    },
    body: JSON.stringify({ bio: "Cross-origin change" }),
  });
  const response = await worker.fetch(request, {
    DB: fakeDB(),
    ALLOWED_ORIGINS: "https://www.j-tour.org",
  }, ctx);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "cross_origin_forbidden" });
});

test("same-site but cross-origin PATCH is rejected using Fetch Metadata", async () => {
  const request = new Request("https://admin.example.test/api/artists/10", {
    method: "PATCH",
    headers: {
      "sec-fetch-site": "same-site",
      "content-type": "application/json",
    },
    body: JSON.stringify({ bio: "Sibling-origin change" }),
  });
  const response = await worker.fetch(request, { DB: fakeDB() }, ctx);
  assert.equal(response.status, 403);
});

test("public CORS policy never advertises cross-origin mutation methods", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/public/content", {
    headers: { origin: "https://www.j-tour.org" },
  }), {
    DB: fakeDB(),
    ALLOWED_ORIGINS: "https://www.j-tour.org",
  }, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, OPTIONS");
});


test("admin API never exposes authenticated data through cross-origin CORS", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/me", {
    headers: { origin: "https://www.j-tour.org" },
  }), {
    DB: fakeDB(),
    ALLOWED_ORIGINS: "https://www.j-tour.org",
  }, ctx);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});
