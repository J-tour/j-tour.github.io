import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker from "../src/index.mjs";

const originalFetch = globalThis.fetch;
const originalCrypto = globalThis.crypto;

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function signedToken(privateKey, publicJwk, claims) {
  const header = { alg: "RS256", typ: "JWT", kid: publicJwk.kid };
  const first = base64url(Buffer.from(JSON.stringify(header)));
  const second = base64url(Buffer.from(JSON.stringify(claims)));
  const input = first + "." + second;
  const signature = await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(input));
  return input + "." + base64url(new Uint8Array(signature));
}

function fakeDB() {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes("FROM cms_users")) return { id: 1, email: "admin@example.test", role: "super_admin", active: 1 };
              return null;
            },
          };
        },
      };
    },
  };
}

async function makeKeyPair() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "test-key", use: "sig", kty: "RSA" });
  return { ...pair, jwk };
}

test("Worker resolves identity from a verified Access JWT when ctx.access is unavailable", async () => {
  globalThis.crypto = webcrypto;
  const pair = await makeKeyPair();
  const now = Math.floor(Date.now() / 1000);
  const token = await signedToken(pair.privateKey, pair.jwk, {
    iss: "https://bongboloo.cloudflareaccess.com",
    aud: ["preview-audience"],
    exp: now + 300,
    nbf: now - 1,
    email: "ADMIN@example.test",
  });
  globalThis.fetch = async (url) => {
    assert.equal(String(url), "https://bongboloo.cloudflareaccess.com/cdn-cgi/access/certs");
    return Response.json({ keys: [pair.jwk] });
  };
  try {
    const response = await worker.fetch(
      new Request("https://admin.example.test/api/me", { headers: { "Cf-Access-Jwt-Assertion": token } }),
      { DB: fakeDB(), ACCESS_TEAM_DOMAIN: "https://bongboloo.cloudflareaccess.com", ACCESS_AUD: "preview-audience" },
      {},
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 1, email: "admin@example.test", role: "super_admin" });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCrypto === undefined) delete globalThis.crypto;
    else globalThis.crypto = originalCrypto;
  }
});

test("Worker rejects an Access JWT with the wrong audience", async () => {
  globalThis.crypto = webcrypto;
  const pair = await makeKeyPair();
  const now = Math.floor(Date.now() / 1000);
  const token = await signedToken(pair.privateKey, pair.jwk, {
    iss: "https://bongboloo.cloudflareaccess.com",
    aud: ["different-audience"],
    exp: now + 300,
    email: "admin@example.test",
  });
  globalThis.fetch = async () => Response.json({ keys: [pair.jwk] });
  try {
    const response = await worker.fetch(
      new Request("https://admin.example.test/api/me", { headers: { "Cf-Access-Jwt-Assertion": token } }),
      { DB: fakeDB(), ACCESS_TEAM_DOMAIN: "https://bongboloo.cloudflareaccess.com", ACCESS_AUD: "preview-audience" },
      {},
    );
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCrypto === undefined) delete globalThis.crypto;
    else globalThis.crypto = originalCrypto;
  }
});
