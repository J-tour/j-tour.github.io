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
  assert.equal(response.status, 401);
});

test("unknown routes fail closed after authentication", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/admin/users"), { DB: fakeDB() }, ctx);
  assert.equal(response.status, 404);
});
