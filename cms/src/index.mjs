import { verifyAccessJwt } from "./access-jwt.mjs";
import { contentTypeForPath, resolvePublicAssetPath } from "./site-preview.mjs";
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

const RAW_ADMIN_BASE = "https://raw.githubusercontent.com/J-tour/j-tour.github.io/cms/zero-cost-worker-admin-prototype/cms/admin/";

async function serveAdminAssets(request, env, ctx) {
  const pathname = new URL(request.url).pathname;
  const relativePath = resolvePublicAssetPath(pathname);
  if (!relativePath) return new Response("Not Found", { status: 404 });
  const cacheKey = new Request(new URL(pathname, request.url).href, { method: "GET" });
  const cache = globalThis.caches?.default;
  let response = cache ? await cache.match(cacheKey) : null;
  if (!response) {
    const upstreamUrl = new URL(relativePath.slice(1).split("/").map(encodeURIComponent).join("/"), RAW_ADMIN_BASE);
    if (env.GITHUB_PREVIEW_ASSETS === "true") {
      try { response = await fetch(upstreamUrl, { method: "GET", redirect: "follow" }); } catch { response = null; }
      if ((!response || !response.ok) && env.ASSETS) {
        try { response = await env.ASSETS.fetch(new Request(request.url, { method: "GET" })); } catch { response = null; }
      }
    } else if (env.ASSETS) {
      try { response = await env.ASSETS.fetch(new Request(request.url, { method: "GET" })); } catch { response = null; }
      if (!response || !response.ok) {
        try { response = await fetch(upstreamUrl, { method: "GET", redirect: "follow" }); } catch { response = null; }
      }
    } else {
      try { response = await fetch(upstreamUrl, { method: "GET", redirect: "follow" }); } catch { response = null; }
    }
    if (!response || !response.ok) return response || new Response("Not Found", { status: 404 });
    const assetHeaders = new Headers(response.headers);
    assetHeaders.set("content-type", contentTypeForPath(relativePath));
    assetHeaders.set("cache-control", relativePath.endsWith(".html") ? "private, max-age=30" : "private, max-age=300");
    assetHeaders.set("x-content-source", "github-preview-branch");
    response = new Response(response.body, { status: 200, headers: assetHeaders });
    if (cache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  headers.set("referrer-policy", "same-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set("x-content-type-options", "nosniff");
  return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, statusText: response.statusText, headers });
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

async function resolveUser(request, ctx, env, db) {
  try {
    let email = "";
    if (ctx?.access) {
      const identity = await ctx.access.getIdentity();
      email = String(identity?.email || "").trim().toLowerCase();
    } else {
      const identity = await verifyAccessJwt(request, env);
      email = String(identity?.email || "").trim().toLowerCase();
    }
    if (!email) return null;
    return await db.prepare("SELECT id, email, role, active FROM cms_users WHERE email = ? LIMIT 1").bind(email).first();
  } catch {
    return null;
  }
}

async function publicContent(db, includeDrafts = false) {
  const visibility = includeDrafts ? "" : " WHERE status = 'published'";
  const pageVisibility = includeDrafts ? "1 = 1" : "p.status = 'published'";
  const [artists, events, partners, pages, blocks] = await Promise.all([
    db.prepare(`SELECT id, slug, name, name_en, bio, bio_en, focus, label, accent FROM cms_artists${visibility} ORDER BY sort_order, id`).all(),
    db.prepare(`SELECT id, slug, title, title_en, event_date, event_time, location, location_en, map_url, description, description_en FROM cms_events${visibility} ORDER BY event_date, id`).all(),
    db.prepare(`SELECT id, slug, name, name_en, description, description_en, website FROM cms_partners${visibility} ORDER BY sort_order, id`).all(),
    db.prepare(`SELECT id, slug, title, title_en FROM cms_pages${visibility} ORDER BY slug`).all(),
    db.prepare(`SELECT b.page_id, b.position, b.block_type, b.heading_zh, b.heading_en, b.heading_level, b.alignment, b.text_zh, b.text_en, b.dynamic_type FROM cms_page_blocks b JOIN cms_pages p ON p.id = b.page_id WHERE ${pageVisibility} ORDER BY b.page_id, b.position`).all(),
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


const PAGE_KEYS = new Set(["home", "about", "events", "booking"]);
const DYNAMIC_BLOCKS = new Set(["members", "calendar", "events_upcoming", "events_past", "booking_contact", "events_recent", "calendar_compact"]);
const PAGE_READ_ROLES = new Set(["super_admin", "content_admin", "editor", "reviewer"]);
const PAGE_EDIT_ROLES = new Set(["super_admin", "content_admin", "editor"]);
const PAGE_REVIEW_ROLES = new Set(["super_admin", "content_admin", "reviewer"]);

function pageTransition(user, status, action) {
  if (action === "submit" && ["draft", "rejected"].includes(status) && PAGE_EDIT_ROLES.has(user.role)) return "submitted";
  if (action === "approve" && status === "submitted" && PAGE_REVIEW_ROLES.has(user.role)) return "approved";
  if (action === "reject" && status === "submitted" && PAGE_REVIEW_ROLES.has(user.role)) return "rejected";
  if (action === "publish" && status === "approved" && ["super_admin", "content_admin"].includes(user.role)) return "published";
  if (action === "archive" && status === "published" && ["super_admin", "content_admin"].includes(user.role)) return "archived";
  return null;
}

function normalizePageBlocks(blocks) {
  if (!Array.isArray(blocks) || blocks.length > 40) return null;
  const normalized = [];
  for (const block of blocks) {
    if (!block || typeof block !== "object" || Array.isArray(block)) return null;
    const allowed = new Set(["block_type", "heading_zh", "heading_en", "heading_level", "alignment", "text_zh", "text_en", "dynamic_type"]);
    if (Object.keys(block).some((key) => !allowed.has(key))) return null;
    const blockType = block.block_type;
    if (!["section_heading", "text", "dynamic"].includes(blockType)) return null;
    const value = {};
    for (const key of ["heading_zh", "heading_en", "text_zh", "text_en", "dynamic_type"]) {
      const item = block[key] === undefined ? "" : block[key];
      if (typeof item !== "string" || item.length > 5000) return null;
      value[key] = item;
    }
    value.heading_level = block.heading_level === undefined ? 2 : block.heading_level;
    if (![2, 3].includes(value.heading_level)) return null;
    value.alignment = block.alignment === undefined ? "left" : block.alignment;
    if (!["left", "center", "right"].includes(value.alignment)) return null;
    value.block_type = blockType;
    if (blockType === "section_heading" && (!value.heading_zh.trim() || value.dynamic_type || value.text_zh || value.text_en)) return null;
    if (blockType === "text" && (value.dynamic_type || value.heading_zh || value.heading_en || (!value.text_zh.trim() && !value.text_en.trim()))) return null;
    if (blockType === "dynamic" && (!DYNAMIC_BLOCKS.has(value.dynamic_type) || value.heading_zh || value.heading_en || value.text_zh || value.text_en)) return null;
    normalized.push(value);
  }
  return normalized;
}

async function listPages(db) {
  const [pages, blocks] = await Promise.all([
    db.prepare("SELECT id, slug, title, title_en, status, updated_at FROM cms_pages ORDER BY slug").all(),
    db.prepare("SELECT page_id, position, block_type, heading_zh, heading_en, heading_level, alignment, text_zh, text_en, dynamic_type FROM cms_page_blocks ORDER BY page_id, position").all(),
  ]);
  const byPage = new Map();
  for (const block of blocks.results) {
    const { page_id, ...item } = block;
    if (!byPage.has(page_id)) byPage.set(page_id, []);
    byPage.get(page_id).push(item);
  }
  return json({ items: pages.results.map((page) => ({ ...page, blocks: byPage.get(page.id) || [] })) });
}

async function readPageAudit(db, page) {
  const result = await db.prepare("SELECT a.id, a.action, a.from_status, a.to_status, a.note, a.created_at, u.email AS actor_email FROM cms_page_audit_log a JOIN cms_users u ON u.id = a.actor_user_id WHERE a.page_id = ? ORDER BY a.id DESC LIMIT 100").bind(page.id).all();
  return json({ items: result.results });
}

async function updatePage(request, db, user, slug) {
  if (!PAGE_EDIT_ROLES.has(user.role)) return json({ error: "forbidden" }, 403);
  if (!PAGE_KEYS.has(slug)) return json({ error: "not_found" }, 404);
  const page = await db.prepare("SELECT id, status, revision FROM cms_pages WHERE slug = ? LIMIT 1").bind(slug).first();
  if (!page) return json({ error: "not_found" }, 404);
  if (!["draft", "rejected"].includes(page.status)) return json({ error: "page_locked_for_editing" }, 409);
  const parsed = await readJson(request, 32768);
  if (parsed.error) return json({ error: parsed.error }, parsed.error === "payload_too_large" ? 413 : 400);
  const body = parsed.value;
  if (Object.keys(body).some((key) => !["title", "title_en", "blocks"].includes(key)) || Object.keys(body).length === 0) return json({ error: "invalid_fields" }, 400);
  const pageFields = [];
  const pageValues = [];
  for (const field of ["title", "title_en"]) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== "string" || body[field].length > 300 || (field === "title" && !body[field].trim())) return json({ error: "invalid_field_value", field }, 400);
      pageFields.push(field + " = ?");
      pageValues.push(body[field]);
    }
  }
  let blocks = null;
  if (body.blocks !== undefined) {
    blocks = normalizePageBlocks(body.blocks);
    if (!blocks) return json({ error: "invalid_blocks" }, 400);
  }
  pageFields.push("updated_at = CURRENT_TIMESTAMP", "revision = revision + 1");
  const statements = [
    db.prepare("UPDATE cms_pages SET " + pageFields.join(", ") + " WHERE id = ? AND status IN ('draft','rejected') AND revision = ?")
      .bind(...pageValues, page.id, page.revision),
  ];
  if (blocks !== null) {
    statements.push(db.prepare("DELETE FROM cms_page_blocks WHERE page_id = ? AND EXISTS (SELECT 1 FROM cms_pages WHERE id = ? AND status IN ('draft','rejected') AND revision = ?)").bind(page.id, page.id, page.revision + 1));
    blocks.forEach((block, position) => statements.push(db.prepare("INSERT INTO cms_page_blocks (page_id, position, block_type, heading_zh, heading_en, heading_level, alignment, text_zh, text_en, dynamic_type) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM cms_pages WHERE id = ? AND status IN ('draft','rejected') AND revision = ?)")
      .bind(page.id, position, block.block_type, block.heading_zh, block.heading_en, block.heading_level, block.alignment, block.text_zh, block.text_en, block.dynamic_type, page.id, page.revision + 1)));
  }
  statements.push(db.prepare("INSERT INTO cms_page_audit_log (actor_user_id, page_id, action, from_status, to_status, note) SELECT ?, ?, 'update', ?, ?, '' WHERE EXISTS (SELECT 1 FROM cms_pages WHERE id = ? AND status IN ('draft','rejected') AND revision = ?)")
    .bind(user.id, page.id, page.status, page.status, page.id, page.revision + 1));
  const results = await db.batch(statements);
  if (!results?.[0]?.meta || results[0].meta.changes !== 1) return json({ error: "state_conflict" }, 409);
  return json({ ok: true });
}

async function transitionPage(request, db, user, slug) {
  if (!PAGE_KEYS.has(slug)) return json({ error: "not_found" }, 404);
  const page = await db.prepare("SELECT id, status FROM cms_pages WHERE slug = ? LIMIT 1").bind(slug).first();
  if (!page) return json({ error: "not_found" }, 404);
  const parsed = await readJson(request, 2048);
  if (parsed.error) return json({ error: parsed.error }, parsed.error === "payload_too_large" ? 413 : 400);
  const body = parsed.value;
  if (Object.keys(body).some((key) => key !== "action" && key !== "note") || typeof body.action !== "string") return json({ error: "invalid_fields" }, 400);
  const note = body.note === undefined ? "" : body.note;
  if (typeof note !== "string" || note.length > 1000) return json({ error: "invalid_note" }, 400);
  const nextStatus = pageTransition(user, page.status, body.action);
  if (!nextStatus) return json({ error: "transition_forbidden" }, 403);
  const update = db.prepare("UPDATE cms_pages SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = ?")
    .bind(nextStatus, page.id, page.status);
  const audit = db.prepare("INSERT INTO cms_page_audit_log (actor_user_id, page_id, action, from_status, to_status, note) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1")
    .bind(user.id, page.id, body.action, page.status, nextStatus, note);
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
    const user = await resolveUser(request, ctx, env, env.DB);
    if (!user || user.active !== 1) return json({ error: "authentication_required" }, 401, headers);
    if (url.pathname === "/api/preview/content") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { allow: "GET" });
      if (!PAGE_READ_ROLES.has(user.role)) return json({ error: "forbidden" }, 403);
      return json(await publicContent(env.DB, true));
    }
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
    if (url.pathname === "/api/pages" && request.method === "GET") {
      if (!PAGE_READ_ROLES.has(user.role)) return json({ error: "forbidden" }, 403);
      return listPages(env.DB);
    }
    const pageAuditMatch = url.pathname.match(/^\/api\/pages\/([a-z-]+)\/audit$/);
    if (pageAuditMatch && request.method === "GET") {
      if (!PAGE_REVIEW_ROLES.has(user.role)) return json({ error: "forbidden" }, 403);
      if (!PAGE_KEYS.has(pageAuditMatch[1])) return json({ error: "not_found" }, 404);
      const page = await env.DB.prepare("SELECT id FROM cms_pages WHERE slug = ? LIMIT 1").bind(pageAuditMatch[1]).first();
      if (!page) return json({ error: "not_found" }, 404);
      return readPageAudit(env.DB, page);
    }
    const pageMatch = url.pathname.match(/^\/api\/pages\/([a-z-]+)(?:\/workflow)?$/);
    if (pageMatch && request.method === "PATCH" && !url.pathname.endsWith("/workflow")) {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return updatePage(request, env.DB, user, pageMatch[1]);
    }
    if (pageMatch && request.method === "POST" && url.pathname.endsWith("/workflow")) {
      if (!hasSameOrigin(request)) return json({ error: "cross_origin_forbidden" }, 403);
      return transitionPage(request, env.DB, user, pageMatch[1]);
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
    if (["GET", "HEAD"].includes(request.method)) return serveAdminAssets(request, env, ctx);
    return json({ error: "not_found" }, 404, headers);
  },
};
