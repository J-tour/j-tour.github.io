import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.mjs";

function fixture(role = "reviewer", status = "submitted", owner = 7) {
  const audit = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 3, email: "reviewer@example.test", role, active: 1 };
              if (sql.includes("FROM cms_artists")) return { id: 12, owner_user_id: owner, status };
              return null;
            },
          };
        },
      };
    },
    async batch(statements) {
      const [update, auditInsert] = statements;
      audit.push({ update: update.values, audit: auditInsert.values });
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    },
  };
  // D1 prepared statements expose bound values; this fake keeps the assertions deterministic.
  const originalPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = originalPrepare(sql);
    const bind = statement.bind.bind(statement);
    statement.bind = (...values) => {
      const bound = bind(...values);
      bound.values = values;
      return bound;
    };
    return statement;
  };
  return { db, audit };
}

const reviewerCtx = { access: { async getIdentity() { return { email: "reviewer@example.test" }; } } };

test("reviewer approval changes status and writes an audit event", async () => {
  const { db, audit } = fixture("reviewer", "submitted");
  const request = new Request("https://admin.example.test/api/artists/12/workflow", {
    method: "POST",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ action: "approve", note: "資料完整" }),
  });
  const response = await worker.fetch(request, { DB: db }, reviewerCtx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, status: "approved" });
  assert.equal(audit.length, 1);
  assert.deepEqual(audit[0].update, ["approved", 12, "submitted"]);
  assert.deepEqual(audit[0].audit, [3, "approve", "artists", 12, "submitted", "approved", "資料完整"]);
});

test("reviewer cannot publish approved content", async () => {
  const { db } = fixture("reviewer", "approved");
  const request = new Request("https://admin.example.test/api/artists/12/workflow", {
    method: "POST",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ action: "publish" }),
  });
  const response = await worker.fetch(request, { DB: db }, reviewerCtx);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "transition_forbidden" });
});

test("workflow mutation rejects cross-origin requests", async () => {
  const { db } = fixture("reviewer", "submitted");
  const request = new Request("https://admin.example.test/api/artists/12/workflow", {
    method: "POST",
    headers: { origin: "https://www.j-tour.org", "content-type": "application/json" },
    body: JSON.stringify({ action: "approve" }),
  });
  const response = await worker.fetch(request, { DB: db }, reviewerCtx);
  assert.equal(response.status, 403);
});

test("workflow rejects status or owner mass assignment", async () => {
  const { db } = fixture("reviewer", "submitted");
  const request = new Request("https://admin.example.test/api/artists/12/workflow", {
    method: "POST",
    headers: { origin: "https://admin.example.test", "content-type": "application/json" },
    body: JSON.stringify({ action: "approve", status: "published", owner_user_id: 99 }),
  });
  const response = await worker.fetch(request, { DB: db }, reviewerCtx);
  assert.equal(response.status, 400);
});
