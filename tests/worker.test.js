import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker/index.js";

const env = { ALLOWED_ORIGINS: JSON.stringify(["https://www.j-tour.org", "https://preview.example.test"]) };
const makeRequest = (path, init = {}) => new Request("https://api.example.test" + path, init);

test("health endpoint returns versioned JSON and a request ID", async () => {
  const response = await worker.fetch(makeRequest("/v1/health"), env, {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.status, "ok");
  assert.equal(body.data.version, "v1");
  assert.ok(body.requestId);
  assert.equal(response.headers.get("X-Request-Id"), body.requestId);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("allowlisted origin receives credentialed CORS headers", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", { headers: { Origin: "https://www.j-tour.org" } }), env, {});
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://www.j-tour.org");
  assert.equal(response.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.match(response.headers.get("Vary"), /Origin/);
});

test("untrusted origin never receives allow-origin headers", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", { headers: { Origin: "https://attacker.example" } }), env, {});
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(response.headers.get("Access-Control-Allow-Credentials"), null);
});

test("allowlisted CORS preflight returns explicit methods and headers", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", {
    method: "OPTIONS",
    headers: { Origin: "https://www.j-tour.org", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,idempotency-key" }
  }), env, {});
  assert.equal(response.status, 204);
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /POST/);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Idempotency-Key/);
});

test("untrusted CORS preflight is rejected", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", { method: "OPTIONS", headers: { Origin: "https://attacker.example" } }), env, {});
  const body = await response.json();
  assert.equal(response.status, 403);
  assert.equal(body.error.code, "FORBIDDEN");
});

test("unknown API route returns a stable 404 response", async () => {
  const response = await worker.fetch(makeRequest("/v1/not-a-route"), env, {});
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.equal(body.error.code, "NOT_FOUND");
  assert.ok(body.requestId);
});

test("paths outside the versioned API return 404", async () => {
  const response = await worker.fetch(makeRequest("/not-api"), env, {});
  const body = await response.json();
  assert.equal(response.status, 404);
  assert.equal(body.error.code, "NOT_FOUND");
});

test("health endpoint rejects unsupported methods", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", { method: "POST" }), env, {});
  const body = await response.json();
  assert.equal(response.status, 405);
  assert.equal(body.error.code, "METHOD_NOT_ALLOWED");
});

test("unimplemented domain endpoints fail closed without processing data", async () => {
  const response = await worker.fetch(makeRequest("/v1/public/currencies"), env, {});
  const body = await response.json();
  assert.equal(response.status, 501);
  assert.equal(body.error.code, "NOT_IMPLEMENTED");
  assert.equal(body.data, undefined);
});

test("reserved artist and finance routes remain unimplemented rather than bypassing auth", async () => {
  for (const path of ["/v1/artist/me", "/v1/finance/ledger", "/v1/support/orders"]) {
    const response = await worker.fetch(makeRequest(path), env, {});
    const body = await response.json();
    assert.equal(response.status, 501, path);
    assert.equal(body.error.code, "NOT_IMPLEMENTED", path);
  }
});

test("wildcard CORS configuration does not match arbitrary origins", async () => {
  const response = await worker.fetch(makeRequest("/v1/health", { headers: { Origin: "https://attacker.example" } }), { ALLOWED_ORIGINS: "*" }, {});
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});
