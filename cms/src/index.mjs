import {
  allowedUpdateFields,
  canReadRecord,
  canUpdateRecord,
  filterOwnedRecords,
} from "./authorization.mjs";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const COLLECTIONS = {
  artists: {
    table: "cms_artists",
    fields: "id, slug, name, name_en, bio, bio_en, focus, label, accent, status",
    publicFields: "id, slug, name, name_en, bio, bio_en, focus, label, accent",
  },
  partners: {
    table: "cms_partners",
    fields: "id, slug, name, name_en, description, description_en, website, status, owner_user_id",
    publicFields: "id, slug, name, name_en, description, description_en, website",
  },
  events: {
    table: "cms_events",
    fields: "id, slug, title, title_en, event_date, location, location_en, map_url, description, description_en, status",
    publicFields: "id, slug, title, title_en, event_date, location, location_en, map_url, description, description_en",
  },
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extraHeaders },
  });
}

async function serveAdminAssets(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set("x-content-type-options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Cross-origin access is read-only. Mutations are always same-origin to prevent CSRF.
function safeOrigin(request, env, publicReadOnly = false) {
  if (!publicReadOnly) return {};
  const origin = request.headers.get("origin");
  if (!origin) return {};
  const allowed = new Set((env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean));
  if (!allowed.has(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "vary": "Origin",
  };
}

function hasSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return false;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  return true;
}

async function resolveUser(ctx, db) {
  try {
    if (!ctx?.access) return null;
    const identity = await ctx.access.getIdentity();
    const email = String(identity?.email || "").trim().toLowerCase();
    if (!email) return null;
    return await db.prepare(
      "SELECT id, email, role, active FROM cms_users WHERE email = ? LIMIT 1",
    ).bind(email).first();
  } catch {
    // Access identity failures must fail closed as unauthenticated, not expose a 500.
    return null;
  }
}

async function publicContent(db) {
  const [artists, events, partners] = await Promise.all([
    db.prepare("SELECT id, slug, name, name_en, bio, bio_en, focus, label, accent FROM cms_artists WHERE status = 'published' ORDER BY sort_order, id").all(),
    db.prepare("SELECT id, slug, title, title_en, event_date, location, location_en, map_url, description, description_en FROM cms_events WHERE status = 'published' ORDER BY event_date, id").all(),
    db.prepare("SELECT id, slug, name, name_en, description, description_en, website FROM cms_partners WHERE status = 'published' ORDER BY sort_order, id").all(),
  ]);
  return { version: 1, artists: artists.results, events: events.results, partners: partners.results };
}

async function listCollection(db, user, collection) {
  const config = COLLECTIONS[collection];
  if (!config) return json({ error: "not_found" }, 404);
  const scope = filterOwnedRecords(user, collection);
  if (!scope.allowed) return json({ error: "forbidden" }, 403);
  const query = scope.ownerUserId === null
    ? `SELECT ${config.fields} FROM ${config.table} ORDER BY id LIMIT 200`
    : `SELECT ${config.fields} FROM ${config.table} WHERE owner_user_id = ? ORDER BY id LIMIT 200`;
  const result = scope.ownerUserId === null
    ? await db.prepare(query).all()
    : await db.prepare(query).bind(scope.ownerUserId).all();
  return json({ items: result.results });
}

async function updateRecord(request, db, user, collection, id) {
  const config = COLLECTIONS[collection];
  if (!config || !/^\d+$/.test(id)) return json({ error: "not_found" }, 404);
  const record = await db.prepare(`SELECT id, owner_user_id FROM ${config.table} WHERE id = ? LIMIT 1`).bind(Number(id)).first();
  if (!record || !canReadRecord(user, collection, record)) return json({ error: "not_found" }, 404);
  if (!canUpdateRecord(user, collection, record)) return json({ error: "forbidden" }, 403);

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 16384) return json({ error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "invalid_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_json" }, 400);
  const allowed = new Set(allowedUpdateFields(user, collection));
  const entries = Object.entries(body).filter(([key]) => allowed.has(key));
  if (entries.length === 0 || entries.length !== Object.keys(body).length) {
    return json({ error: "invalid_fields" }, 400);
  }
  for (const [key, value] of entries) {
    if (typeof value !== "string" || value.length > 5000) {
      return json({ error: "invalid_field_value", field: key }, 400);
    }
    if (key === "website" && value !== "") {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("unsafe_url");
      } catch {
        return json({ error: "invalid_url", field: key }, 400);
      }
    }
  }
  const assignments = entries.map(([key]) => `${key} = ?`).join(", ");
  const values = entries.map(([, value]) => value);
  await db.prepare(`UPDATE ${config.table} SET ${assignments}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .bind(...values, Number(id)).run();
  return json({ ok: true });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const headers = safeOrigin(request, env, url.pathname === "/api/public/content");

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!env.DB) return json({ error: "database_not_configured" }, 503, headers);

    // This exact read-only endpoint is intended for a narrowly scoped Access bypass policy.
    if (url.pathname === "/api/public/content") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { ...headers, allow: "GET" });
      return json(await publicContent(env.DB), 200, headers);
    }

    const user = await resolveUser(ctx, env.DB);
    if (!user || user.active !== 1) return json({ error: "authentication_required" }, 401, headers);

    if (request.method === "GET" && url.pathname === "/api/me") {
      return json({ id: user.id, email: user.email, role: user.role }, 200, headers);
    }
    if (request.method === "GET" && /^\/api\/(artists|partners|events)$/.test(url.pathname)) {
      const collection = url.pathname.split("/")[2];
      return listCollection(env.DB, user, collection);
    }
    const match = url.pathname.match(/^\/api\/(artists|partners)\/(\d+)$/);
    if (request.method === "PATCH" && match) {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return updateRecord(request, env.DB, user, match[1], match[2]);
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404, headers);
    if (env.ASSETS) return serveAdminAssets(request, env);
    return json({ error: "not_found" }, 404, headers);
  },
};
