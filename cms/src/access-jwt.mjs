const JWKS_TTL_MS = 5 * 60 * 1000;
let jwksCache = null;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function loadJwks(teamDomain) {
  const now = Date.now();
  if (jwksCache && jwksCache.domain === teamDomain && jwksCache.expiresAt > now) return jwksCache.keys;
  const response = await fetch(new URL("/cdn-cgi/access/certs", teamDomain), {
    headers: { accept: "application/json" },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!response.ok) throw new Error("access_jwks_unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw new Error("access_jwks_invalid");
  jwksCache = { domain: teamDomain, keys: body.keys, expiresAt: now + JWKS_TTL_MS };
  return body.keys;
}

export async function verifyAccessJwt(request, env) {
  try {
    const token = request.headers.get("cf-access-jwt-assertion");
    const teamDomain = String(env.ACCESS_TEAM_DOMAIN || "").replace(/\/$/, "");
    const expectedAudience = String(env.ACCESS_AUD || "");
    if (!token || !teamDomain || !expectedAudience) return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const header = decodeJsonPart(parts[0]);
    const claims = decodeJsonPart(parts[1]);
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    if (claims.iss !== teamDomain) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(expectedAudience)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(claims.exp) || claims.exp <= now) return null;
    if (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > now + 60)) return null;
    if (typeof claims.email !== "string" || !claims.email.trim()) return null;
    const keys = await loadJwks(teamDomain);
    const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
    if (!jwk) return null;
    const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
    return valid ? { email: claims.email.trim().toLowerCase() } : null;
  } catch {
    return null;
  }
}
