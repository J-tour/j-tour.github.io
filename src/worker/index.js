const API_PREFIX = "/v1";
const ALLOWED_METHODS = "GET, POST, PATCH, PUT, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Content-Type, Authorization, Idempotency-Key, X-CSRF-Token";

function requestId() {
  return crypto.randomUUID();
}

function allowedOrigins(env) {
  const raw = env?.ALLOWED_ORIGINS;
  if (Array.isArray(raw)) return raw.filter((value) => typeof value === "string");
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string") : [];
  } catch {
    return raw.split(",").map((value) => value.trim()).filter(Boolean);
  }
}

function corsHeaders(request, env) {
  const headers = new Headers({ Vary: "Origin" });
  const origin = request.headers.get("Origin");
  if (origin && allowedOrigins(env).includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
    headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
    headers.set("Access-Control-Max-Age", "600");
  }
  return headers;
}

function jsonResponse(request, env, id, status, body, extraHeaders = {}) {
  const headers = corsHeaders(request, env);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Request-Id", id);
  for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
  return new Response(JSON.stringify({ ...body, requestId: id }), { status, headers });
}

function errorResponse(request, env, id, status, code, message) {
  return jsonResponse(request, env, id, status, {
    error: { code, message }
  });
}

function isKnownApiPath(pathname) {
  return pathname === API_PREFIX || pathname.startsWith(API_PREFIX + "/");
}

function isReservedDomainRoute(pathname) {
  return [
    /^\\/v1\\/public\\/campaigns(?:\\/[^/]+)?$/,
    /^\\/v1\\/support\\/quotes$/,
    /^\\/v1\\/support\\/orders(?:\\/[^/]+(?:\\/payment-intent)?)?$/,
    /^\\/v1\\/artist\\/me(?:\\/credentials(?:\\/[^/]+(?:\\/document(?:-upload-intent)?)?)?)?$/,
    /^\\/v1\\/ops\\/credentials(?:\\/due|\\/[^/]+(?:\\/notes)?)?$/,
    /^\\/v1\\/finance\\/(?:orders|ledger)$/,
    /^\\/v1\\/finance\\/refunds\\/[^/]+\\/(?:approve|execute)$/,
    /^\\/v1\\/admin\\/audit-logs$/,
    /^\\/v1\\/webhooks\\/[^/]+$/
  ].some((pattern) => pattern.test(pathname));
}

export default {
  async fetch(request, env, ctx) {
    const id = requestId();
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      const headers = corsHeaders(request, env);
      if (!headers.has("Access-Control-Allow-Origin")) {
        return errorResponse(request, env, id, 403, "FORBIDDEN", "Origin is not allowed.");
      }
      headers.set("Access-Control-Max-Age", "600");
      headers.set("X-Request-Id", id);
      return new Response(null, { status: 204, headers });
    }

    if (!isKnownApiPath(url.pathname)) {
      return errorResponse(request, env, id, 404, "NOT_FOUND", "The requested resource was not found.");
    }

    if (url.pathname === API_PREFIX + "/health") {
      if (request.method !== "GET") {
        return errorResponse(request, env, id, 405, "METHOD_NOT_ALLOWED", "This method is not allowed for the requested resource.");
      }
      return jsonResponse(request, env, id, 200, {
        data: { status: "ok", service: "j-tour-support-rewards-api", version: "v1" }
      });
    }

    if (request.method === "GET" && url.pathname === API_PREFIX + "/public/currencies") {
      return errorResponse(request, env, id, 501, "NOT_IMPLEMENTED", "This endpoint is not implemented yet.");
    }

    if (isReservedDomainRoute(url.pathname)) {
      return errorResponse(request, env, id, 501, "NOT_IMPLEMENTED", "This API endpoint is defined but not implemented yet.");
    }

    return errorResponse(request, env, id, 404, "NOT_FOUND", "The requested resource was not found.");
  }
};

export { allowedOrigins, corsHeaders, errorResponse, requestId };
