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
  assert.equal(response.status, 405);
});

test("API denies identities not provisioned in the CMS user table", async () => {
  const db = { prepare() { return { bind() { return { async first() { return null; } }; } }; } };
  const response = await worker.fetch(new Request("https://admin.example.test/api/me"), { DB: db }, ctx);
  assert.equal(response.status, 401);
});

test("public content endpoint is GET-only", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/public/content", { method: "POST" }), { DB: fakeDB() }, {});
  assert.equal(response.status, 401);
});

test("unknown routes fail closed after authentication", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/admin/users"), { DB: fakeDB() }, ctx);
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
