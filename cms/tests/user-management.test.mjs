import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

function setup() {
  const users = [
    { id: 1, email: "root@example.test", role: "super_admin", active: 1, created_at: "2026-12-25" },
    { id: 2, email: "artist@example.test", role: "artist", active: 1, created_at: "2026-12-25" },
  ];
  const audit = [];
  let nextId = 3;
  const db = {
    prepare(sql) {
      return {
        values: [],
        bind(...values) { this.values = values; return this; },
        async first() {
          if (sql.includes("COUNT(*)")) return { count: users.filter((u) => u.role === "super_admin" && u.active === 1).length };
          if (sql.includes("FROM cms_users") && sql.includes("WHERE email")) return users.find((u) => u.email === this.values[0]) || null;
          if (sql.includes("FROM cms_users") && sql.includes("WHERE id")) return users.find((u) => u.id === this.values[0]) || null;
          return null;
        },
        async all() { return { results: sql.includes("cms_user_audit_log") ? audit.map((values) => ({ action: "update", actor_email: "root@example.test", subject_email: "artist@example.test", from_role: "artist", to_role: "editor", from_active: 1, to_active: 0, created_at: "2026-12-25" })) : users.map(({ ...u }) => u) }; },
      };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) {
        const sql = statement.sql || "";
        const values = statement.values || [];
        if (sql.startsWith("INSERT INTO cms_users")) {
          if (users.some((u) => u.email === values[0])) throw new Error("unique");
          users.push({ id: nextId++, email: values[0], role: values[1], active: 1, created_at: "2026-12-25" });
          results.push({ meta: { changes: 1 } });
        } else if (sql.startsWith("UPDATE cms_users")) {
          const target = users.find((u) => u.id === values[2]);
          if (!target) { results.push({ meta: { changes: 0 } }); continue; }
          target.role = values[0]; target.active = values[1];
          results.push({ meta: { changes: 1 } });
        } else if (sql.includes("INSERT INTO cms_user_audit_log")) {
          audit.push(values);
          results.push({ meta: { changes: 1 } });
        } else {
          results.push({ meta: { changes: 0 } });
        }
      }
      return results;
    },
    users,
    audit,
  };
  // Expose statement metadata to the fake batch implementation.
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    statement.sql = sql;
    return statement;
  };
  return db;
}

function request(path, method = "GET", body) {
  return new Request("https://admin.example.test" + path, {
    method,
    headers: { origin: "https://admin.example.test", ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
const rootCtx = { access: { async getIdentity() { return { email: "root@example.test" }; } } };
const artistCtx = { access: { async getIdentity() { return { email: "artist@example.test" }; } } };

test("only super admins can list provisioned CMS users", async () => {
  const db = setup();
  const denied = await worker.fetch(request("/api/admin/users"), { DB: db }, artistCtx);
  assert.equal(denied.status, 403);
  const allowed = await worker.fetch(request("/api/admin/users"), { DB: db }, rootCtx);
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).items.length, 2);
});

test("user provisioning validates email and never provisions super-admin through create", async () => {
  const db = setup();
  const invalidEmail = await worker.fetch(request("/api/admin/users", "POST", { email: "bad", role: "artist" }), { DB: db }, rootCtx);
  assert.equal(invalidEmail.status, 400);
  const elevated = await worker.fetch(request("/api/admin/users", "POST", { email: "new@example.test", role: "super_admin" }), { DB: db }, rootCtx);
  assert.equal(elevated.status, 400);
  const created = await worker.fetch(request("/api/admin/users", "POST", { email: "new@example.test", role: "partner" }), { DB: db }, rootCtx);
  assert.equal(created.status, 201);
  assert.equal(db.audit.length, 1);
});

test("super admin cannot deactivate or change their own account", async () => {
  const db = setup();
  const response = await worker.fetch(request("/api/admin/users/1", "PATCH", { active: false }), { DB: db }, rootCtx);
  assert.equal(response.status, 409);
  assert.equal(db.users[0].active, 1);
  assert.equal(db.audit.length, 0);
});

test("last active super admin cannot be demoted or deactivated", async () => {
  const db = setup();
  db.users.splice(1);
  const response = await worker.fetch(request("/api/admin/users/1", "PATCH", { role: "editor" }), { DB: db }, rootCtx);
  assert.equal(response.status, 409);
  assert.equal(db.users[0].role, "super_admin");
});

test("role and active-state changes create an audit record", async () => {
  const db = setup();
  const response = await worker.fetch(request("/api/admin/users/2", "PATCH", { role: "editor", active: false }), { DB: db }, rootCtx);
  assert.equal(response.status, 200);
  assert.equal(db.users[1].role, "editor");
  assert.equal(db.users[1].active, 0);
  assert.equal(db.audit.length, 1);
});

test("cross-origin user-management writes are rejected", async () => {
  const db = setup();
  const req = new Request("https://admin.example.test/api/admin/users", {
    method: "POST",
    headers: { origin: "https://www.j-tour.org", "content-type": "application/json" },
    body: JSON.stringify({ email: "new@example.test", role: "partner" }),
  });
  const response = await worker.fetch(req, { DB: db }, rootCtx);
  assert.equal(response.status, 403);
});

test("user audit history is restricted to super admins", async () => {
  const db = setup();
  const denied = await worker.fetch(request("/api/admin/user-audit"), { DB: db }, artistCtx);
  assert.equal(denied.status, 403);
  const allowed = await worker.fetch(request("/api/admin/user-audit"), { DB: db }, rootCtx);
  assert.equal(allowed.status, 200);
  assert.ok(Array.isArray((await allowed.json()).items));
});
