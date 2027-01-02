const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const RAW_PUBLIC_BASE = "https://raw.githubusercontent.com/J-tour/j-tour.github.io/cms/zero-cost-worker-admin-prototype/public/";
const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
  [".ico", "image/x-icon"],
]);

export function resolvePublicAssetPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || decoded.includes("\\") || decoded.includes("\0")) return null;
  const segments = decoded.split("/");
  if (segments.some((segment) => segment === "." || segment === ".." || segment.startsWith("."))) return null;
  if (decoded === "/") return "/index.html";
  if (["/about", "/events", "/booking"].includes(decoded)) return decoded + "/index.html";
  if (decoded.endsWith("/")) return decoded + "index.html";
  return decoded;
}

export function contentTypeForPath(pathname) {
  const match = /\.[a-z0-9]+$/i.exec(pathname);
  return MIME_TYPES.get(match?.[0].toLowerCase()) || "application/octet-stream";
}

async function publicContent(db) {
  const [artists, events, partners, pages, blocks] = await Promise.all([
    db.prepare("SELECT id, slug, name, name_en, bio, bio_en, focus, label, accent FROM cms_artists WHERE status = 'published' ORDER BY sort_order, id").all(),
    db.prepare("SELECT id, slug, title, title_en, event_date, event_time, location, location_en, map_url, description, description_en FROM cms_events WHERE status = 'published' ORDER BY event_date, id").all(),
    db.prepare("SELECT id, slug, name, name_en, description, description_en, website FROM cms_partners WHERE status = 'published' ORDER BY sort_order, id").all(),
    db.prepare("SELECT id, slug, title, title_en FROM cms_pages WHERE status = 'published' ORDER BY slug").all(),
    db.prepare("SELECT b.page_id, b.position, b.block_type, b.heading_zh, b.heading_en, b.heading_level, b.alignment, b.text_zh, b.text_en, b.dynamic_type FROM cms_page_blocks b JOIN cms_pages p ON p.id = b.page_id WHERE p.status = 'published' ORDER BY b.page_id, b.position").all(),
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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

async function fetchPublicAsset(request, env, ctx) {
  const pathname = resolvePublicAssetPath(new URL(request.url).pathname);
  if (!pathname) return new Response("Bad Request", { status: 400 });
  const assetUrl = new URL(pathname.slice(1).split("/").map(encodeURIComponent).join("/"), RAW_PUBLIC_BASE);
  const cacheKey = new Request(new URL(pathname, request.url).href, { method: "GET" });
  const cache = globalThis.caches?.default;
  let upstream = cache ? await cache.match(cacheKey) : null;
  if (!upstream) {
    try {
      upstream = await fetch(assetUrl, { method: "GET", redirect: "follow" });
    } catch {
      upstream = null;
    }
    if ((!upstream || !upstream.ok) && env.ASSETS) {
      try { upstream = await env.ASSETS.fetch(new Request(request.url, { method: "GET" })); } catch { upstream = null; }
    }
    if (!upstream || !upstream.ok) return new Response("Not Found", { status: 404 });
    const headers = new Headers(upstream.headers);
    headers.set("content-type", contentTypeForPath(pathname));
    headers.set("cache-control", pathname.endsWith(".html") ? "public, max-age=30" : "public, max-age=300");
    headers.set("x-content-source", "github-preview-branch");
    const cached = new Response(upstream.body, { status: 200, headers });
    if (cache && ctx?.waitUntil) ctx.waitUntil(cache.put(cacheKey, cached.clone()));
    upstream = cached;
  }
  if (request.method === "HEAD") return new Response(null, { status: upstream.status, headers: upstream.headers });
  const response = new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
  if (contentTypeForPath(pathname).startsWith("text/html")) {
    return new HTMLRewriter()
      .on('meta[name="j-tour-cms-api"]', {
        element(element) {
          element.setAttribute("content", "/api/public/content");
        },
      })
      .transform(response);
  }
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/public/content") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!env.DB) return json({ error: "database_not_configured" }, 503);
      return json(await publicContent(env.DB));
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    if (!["GET", "HEAD"].includes(request.method)) return new Response("Method Not Allowed", { status: 405 });
    return fetchPublicAsset(request, env, ctx);
  },
};
