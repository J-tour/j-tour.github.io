const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/public/content") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!env.DB) return json({ error: "database_not_configured" }, 503);
      return json(await publicContent(env.DB));
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    if (!env.ASSETS) return json({ error: "assets_not_configured" }, 503);
    const response = await env.ASSETS.fetch(request);
    const isPage = response.headers.get("content-type")?.includes("text/html");
    if (!isPage || !response.ok) return response;
    return new HTMLRewriter()
      .on('meta[name="j-tour-cms-api"]', {
        element(element) {
          element.setAttribute("content", "/api/public/content");
        },
      })
      .transform(response);
  },
};
