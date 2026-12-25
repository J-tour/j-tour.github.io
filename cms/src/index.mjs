import {
  allowedUpdateFields,
  canReadRecord,
  canUpdateRecord,
  filterOwnedRecords,
  workflowTransition,
} from "./authorization.mjs";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const COLLECTIONS = {
  artists: { table: "cms_artists", fields: "id, slug, name, name_en, bio, bio_en, focus, label, accent, status, owner_user_id", publicFields: "id, slug, name, name_en, bio, bio_en, focus, label, accent" },
  partners: { table: "cms_partners", fields: "id, slug, name, name_en, description, description_en, website, status, owner_user_id", publicFields: "id, slug, name, name_en, description, description_en, website" },
  events: { table: "cms_events", fields: "id, slug, title, title_en, event_date, event_time, location, location_en, map_url, description, description_en, status", publicFields: "id, slug, title, title_en, event_date, event_time, location, location_en, map_url, description, description_en" },
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extraHeaders } });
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

function safeOrigin(request, env, publicReadOnly = false) {
  if (!publicReadOnly) return {};
  const origin = request.headers.get("origin");
  if (!origin) return {};
  const allowed = new Set((env.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean));
  if (!allowed.has(origin)) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, OPTIONS", "access-control-allow-headers": "content-type", vary: "Origin" };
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
    return await db.prepare("SELECT id, email, role, active FROM cms_users WHERE email = ? LIMIT 1").bind(email).first();
  } catch {
    return null;
  }
}

async function publicContent(db) {
  const [artists, events, partners, pages, blocks] = await Promise.all([
    db.prepare("SELECT id, slug, name, name_en, bio, bio_en, focus, label, accent FROM cms_artists WHERE status = 'published' ORDER BY sort_order, id").all(),
    db.prepare("SELECT id, slug, title, title_en, event_date, event_time, location, location_en, map_url, description, description_en FROM cms_events WHERE status = 'published' ORDER BY event_date, id").all(),
    db.prepare("SELECT id, slug, name, name_en, description, description_en, website FROM cms_partners WHERE status = 'published' ORDER BY sort_order, id").all(),
    db.prepare("SELECT id, slug, title, title_en FROM cms_pages WHERE status = 'published' ORDER BY slug").all(),
    db.prepare("SELECT b.page_id, b.position, b.block_type, b.heading_zh, b.heading_en, b.alignment, b.text_zh, b.text_en, b.dynamic_type FROM cms_page_blocks b JOIN cms_pages p ON p.id = b.page_id WHERE p.status = 'published' ORDER BY b.page_id, b.position").all(),
  ]);
  const blocksByPage = new Map();
  for (const block of blocks.results) {
    const { page_id, ...publicBlock } = block;
    if (!blocksByPage.has(page_id)) blocksByPage.set(page_id, []);
    blocksByPage.get(page_id).push(publicBlock);
  }
  return {
    version: 2,
    artists: artists.results,
    events: events.results,
    partners: partners.results,
    pages: pages.results.map((page) => ({ ...page, blocks: blocksByPage.get(page.id) || [] })),
  };
}

async function listCollection(db, user, collection) {
  const config = COLLECTIONS[collection];
  if (!config) return json({ error: "not_found" }, 404);
  const scope = filterOwnedRecords(user, collection);
  if (!scope.allowed) return json({ error: "forbidden" }, 403);
  const query = scope.ownerUserId === null
    ? `SELECT ${config.fields} FROM ${config.table} ORDER BY id LIMIT 200`
    : `SELECT ${config.fields} FROM ${config.table} WHERE owner_user_id = ? ORDER BY id LIMIT 200`;
  const result = scope.ownerUserId === null ? await db.prepare(query).all() : await db.prepare(query).bind(scope.ownerUserId).all();
  return json({ items: result.results });
}

async function updateRecord(request, db, user, collection, id) {
  const config = COLLECTIONS[collection];
  if (!config || !/^\d+$/.test(id)) return json({ error: "not_found" }, 404);
  const ownerColumn = collection === "events" ? "NULL AS owner_user_id" : "owner_user_id";
  const record = await db.prepare(`SELECT id, ${ownerColumn}, status FROM ${config.table} WHERE id = ? LIMIT 1`).bind(Number(id)).first();
  if (!record || !canReadRecord(user, collection, record)) return json({ error: "not_found" }, 404);
  if (!canUpdateRecord(user, collection, record)) return json({ error: "forbidden" }, 403);
  if (record.status === "submitted" || record.status === "approved" || record.status === "published" || record.status === "archived") {
    return json({ error: "record_locked_for_editing" }, 409);
  }
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 16384) return json({ error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "invalid_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_json" }, 400);
  const allowed = new Set(allowedUpdateFields(user, collection));
  const entries = Object.entries(body).filter(([key]) => allowed.has(key));
  if (entries.length === 0 || entries.length !== Object.keys(body).length) return json({ error: "invalid_fields" }, 400);
  for (const [key, value] of entries) {
    if (typeof value !== "string" || value.length > 5000) return json({ error: "invalid_field_value", field: key }, 400);
    if (["website", "map_url"].includes(key) && value !== "") {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("unsafe_url");
      } catch { return json({ error: "invalid_url", field: key }, 400); }
    }
  }
  const assignments = entries.map(([key]) => `${key} = ?`).join(", ");
  const result = await db.prepare(`UPDATE ${config.table} SET ${assignments}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('draft','rejected')`)
    .bind(...entries.map(([, value]) => value), Number(id)).run();
  if (result?.meta && result.meta.changes !== 1) return json({ error: "state_conflict" }, 409);
  return json({ ok: true });
}

async function transitionRecord(request, db, user, collection, id) {
  const config = COLLECTIONS[collection];
  if (!config || !/^\d+$/.test(id)) return json({ error: "not_found" }, 404);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 2048) return json({ error: "payload_too_large" }, 413);
  let body;
  try { body = JSON.parse(rawBody); } catch { return json({ error: "invalid_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "action" && key !== "note") || typeof body.action !== "string") {
    return json({ error: "invalid_fields" }, 400);
  }
  const note = body.note === undefined ? "" : body.note;
  if (typeof note !== "string" || note.length > 1000) return json({ error: "invalid_note" }, 400);
  const ownerColumn = collection === "events" ? "NULL AS owner_user_id" : "owner_user_id";
  const record = await db.prepare(`SELECT id, ${ownerColumn}, status FROM ${config.table} WHERE id = ? LIMIT 1`).bind(Number(id)).first();
  if (!record || !canReadRecord(user, collection, record)) return json({ error: "not_found" }, 404);
  const nextStatus = workflowTransition(user, collection, record, body.action);
  if (!nextStatus) return json({ error: "transition_forbidden" }, 403);
  const update = db.prepare(`UPDATE ${config.table} SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = ?`)
    .bind(nextStatus, Number(id), record.status);
  const audit = db.prepare("INSERT INTO cms_audit_log (actor_user_id, action, collection, record_id, from_status, to_status, note) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1")
    .bind(user.id, body.action, collection, Number(id), record.status, nextStatus, note);
  const results = await db.batch([update, audit]);
  if (!results?.[0]?.meta || results[0].meta.changes !== 1) return json({ error: "state_conflict" }, 409);
  return json({ ok: true, status: nextStatus });
}


const MANAGEABLE_ROLES = new Set(["content_admin", "editor", "reviewer", "artist", "partner"]);

async function readJson(request, maxBytes = 4096) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBytes) return { error: "payload_too_large" };
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "invalid_json" };
    return { value };
  } catch {
    return { error: "invalid_json" };
  }
}

async function manageUsers(request, db, actor, userId = null) {
  if (actor.role !== "super_admin") return json({ error: "forbidden" }, 403);

  if (request.method === "GET" && userId === null) {
    const result = await db.prepare("SELECT id, email, role, active, created_at FROM cms_users ORDER BY id LIMIT 500").all();
    return json({ items: result.results });
  }

  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.error === "payload_too_large" ? 413 : 400);
  const body = parsed.value;

  if (request.method === "POST" && userId === null) {
    if (Object.keys(body).some((key) => !["email", "role"].includes(key))) return json({ error: "invalid_fields" }, 400);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "invalid_email" }, 400);
    if (!MANAGEABLE_ROLES.has(body.role)) return json({ error: "invalid_role" }, 400);
    try {
      const results = await db.batch([
        db.prepare("INSERT INTO cms_users (email, role, active) VALUES (?, ?, 1)").bind(email, body.role),
        db.prepare("INSERT INTO cms_user_audit_log (actor_user_id, subject_user_id, action, to_role, to_active) SELECT ?, id, 'provision', role, active FROM cms_users WHERE email = ?").bind(actor.id, email),
      ]);
      if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) return json({ error: "provision_failed" }, 409);
      const created = await db.prepare("SELECT id, email, role, active, created_at FROM cms_users WHERE email = ?").bind(email).first();
      return json({ user: created }, 201);
    } catch {
      return json({ error: "email_already_provisioned_or_write_failed" }, 409);
    }
  }

  if (request.method === "PATCH" && userId !== null && /^\d+$/.test(userId)) {
    if (Object.keys(body).some((key) => !["role", "active"].includes(key)) || Object.keys(body).length === 0) return json({ error: "invalid_fields" }, 400);
    const targetId = Number(userId);
    const target = await db.prepare("SELECT id, email, role, active FROM cms_users WHERE id = ?").bind(targetId).first();
    if (!target) return json({ error: "not_found" }, 404);
    const nextRole = body.role === undefined ? target.role : body.role;
    const nextActive = body.active === undefined ? target.active : (body.active === true ? 1 : body.active === false ? 0 : -1);
    if (!MANAGEABLE_ROLES.has(nextRole) && nextRole !== "super_admin") return json({ error: "invalid_role" }, 400);
    if (nextActive === -1) return json({ error: "invalid_active_state" }, 400);
    if (target.id === actor.id && (nextRole !== target.role || nextActive !== target.active)) return json({ error: "cannot_modify_own_account" }, 409);
    if (target.role === "super_admin" && target.active === 1 && (nextRole !== "super_admin" || nextActive !== 1)) {
      const count = await db.prepare("SELECT COUNT(*) AS count FROM cms_users WHERE role = 'super_admin' AND active = 1").first();
      if ((count?.count || 0) <= 1) return json({ error: "last_active_super_admin" }, 409);
    }
    if (nextRole === target.role && nextActive === target.active) return json({ user: target, unchanged: true });
    const results = await db.batch([
      db.prepare("UPDATE cms_users SET role = ?, active = ? WHERE id = ? AND role = ? AND active = ? AND NOT (role = 'super_admin' AND active = 1 AND NOT (? = 'super_admin' AND ? = 1) AND (SELECT COUNT(*) FROM cms_users WHERE role = 'super_admin' AND active = 1) <= 1)").bind(nextRole, nextActive, targetId, target.role, target.active, nextRole, nextActive),
      db.prepare("INSERT INTO cms_user_audit_log (actor_user_id, subject_user_id, action, from_role, to_role, from_active, to_active) SELECT ?, ?, 'update', ?, ?, ?, ? WHERE changes() = 1")
        .bind(actor.id, targetId, target.role, nextRole, target.active, nextActive),
    ]);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      const activeAdmins = await db.prepare("SELECT COUNT(*) AS count FROM cms_users WHERE role = 'super_admin' AND active = 1").first();
      if (target.role === "super_admin" && target.active === 1 && (nextRole !== "super_admin" || nextActive !== 1) && (activeAdmins?.count || 0) <= 1) {
        return json({ error: "last_active_super_admin" }, 409);
      }
      return json({ error: "update_conflict" }, 409);
    }
    const updated = await db.prepare("SELECT id, email, role, active, created_at FROM cms_users WHERE id = ?").bind(targetId).first();
    return json({ user: updated });
  }
  return json({ error: "not_found" }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const headers = safeOrigin(request, env, url.pathname === "/api/public/content");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!env.DB) return json({ error: "database_not_configured" }, 503, headers);
    if (url.pathname === "/api/public/content") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { ...headers, allow: "GET" });
      return json(await publicContent(env.DB), 200, headers);
    }
    const user = await resolveUser(ctx, env.DB);
    if (!user || user.active !== 1) return json({ error: "authentication_required" }, 401, headers);
    if (request.method === "GET" && url.pathname === "/api/audit") {
      if (!["super_admin", "content_admin", "reviewer"].includes(user.role)) return json({ error: "forbidden" }, 403);
      const collection = url.searchParams.get("collection") || "";
      const recordId = url.searchParams.get("record_id") || "";
      const config = COLLECTIONS[collection];
      if (!config || !/^\d+$/.test(recordId)) return json({ error: "invalid_query" }, 400);
      const ownerColumn = collection === "events" ? "NULL AS owner_user_id" : "owner_user_id";
      const record = await env.DB.prepare(`SELECT id, ${ownerColumn}, status FROM ${config.table} WHERE id = ? LIMIT 1`).bind(Number(recordId)).first();
      if (!record || !canReadRecord(user, collection, record)) return json({ error: "not_found" }, 404);
      const result = await env.DB.prepare("SELECT a.id, a.action, a.collection, a.record_id, a.from_status, a.to_status, a.note, a.created_at, u.email AS actor_email FROM cms_audit_log a JOIN cms_users u ON u.id = a.actor_user_id WHERE a.collection = ? AND a.record_id = ? ORDER BY a.id DESC LIMIT 100")
        .bind(collection, Number(recordId)).all();
      return json({ items: result.results });
    }
    if (request.method === "GET" && url.pathname === "/api/me") return json({ id: user.id, email: user.email, role: user.role }, 200, headers);
    if (request.method === "GET" && url.pathname === "/api/admin/user-audit") {
      if (user.role !== "super_admin") return json({ error: "forbidden" }, 403);
      const result = await env.DB.prepare("SELECT a.id, a.action, a.from_role, a.to_role, a.from_active, a.to_active, a.created_at, actor.email AS actor_email, subject.email AS subject_email FROM cms_user_audit_log a JOIN cms_users actor ON actor.id = a.actor_user_id JOIN cms_users subject ON subject.id = a.subject_user_id ORDER BY a.id DESC LIMIT 100").all();
      return json({ items: result.results });
    }
    if (url.pathname === "/api/admin/users" && ["GET", "POST"].includes(request.method)) {
      if (request.method !== "GET" && !hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return manageUsers(request, env.DB, user);
    }
    const userMatch = url.pathname.match(/^\/api\/admin\/users\/(\d+)$/);
    if (userMatch && request.method === "PATCH") {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return manageUsers(request, env.DB, user, userMatch[1]);
    }

    if (request.method === "GET" && /^\/api\/(artists|partners|events)$/.test(url.pathname)) {
      return listCollection(env.DB, user, url.pathname.split("/")[2]);
    }
    const match = url.pathname.match(/^\/api\/(artists|partners|events)\/(\d+)(?:\/workflow)?$/);
    if (match && request.method === "PATCH" && !url.pathname.endsWith("/workflow")) {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return updateRecord(request, env.DB, user, match[1], match[2]);
    }
    if (match && request.method === "POST" && url.pathname.endsWith("/workflow")) {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return transitionRecord(request, env.DB, user, match[1], match[2]);
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404, headers);
    if (env.ASSETS) return serveAdminAssets(request, env);
    return json({ error: "not_found" }, 404, headers);
  },
};
