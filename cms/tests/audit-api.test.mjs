import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

function auditDb(role) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 3, email: "staff@example.test", role, active: 1 };
              if (sql.includes("FROM cms_artists")) return { id: 12, owner_user_id: 7, status: "submitted" };
              return null;
            },
            async all() {
              if (sql.includes("cms_audit_log")) return { results: [{ id: 1, action: "submit", collection: values[0], record_id: values[1], from_status: "draft", to_status: "submitted", note: "", created_at: "2026-12-25 13:00:00", actor_email: "artist@example.test" }] };
              return { results: [] };
            },
          };
        },
      };
    },
  };
}

function ctx() {
  return { access: { async getIdentity() { return { email: "staff@example.test" }; } } };
}

test("reviewer can read audit history for a record", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/audit?collection=artists&record_id=12"), { DB: auditDb("reviewer") }, ctx());
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].action, "submit");
});

test("editor cannot read audit history", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/audit?collection=artists&record_id=12"), { DB: auditDb("editor") }, ctx());
  assert.equal(response.status, 403);
});

test("audit history validates collection and record id", async () => {
  const response = await worker.fetch(new Request("https://admin.example.test/api/audit?collection=unknown&record_id=12"), { DB: auditDb("reviewer") }, ctx());
  assert.equal(response.status, 400);
});
