const escapeMarkup = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

function safePartnerUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

export function buildPartnerMarkup(partners) {
  if (!Array.isArray(partners)) return "";
  return partners.map((partner) => {
    const name = escapeMarkup(partner?.name || "");
    const description = partner?.description ? "<p>" + escapeMarkup(partner.description) + "</p>" : "";
    const url = safePartnerUrl(partner?.website || "");
    const link = url ? '<a href="' + escapeMarkup(url) + '" target="_blank" rel="noopener noreferrer">造訪合作夥伴 ↗</a>' : "";
    return '<article class="partner"><strong>' + name + '</strong><div class="partner-details">' + description + link + '</div></article>';
  }).join("");
}

export function validatePublicContent(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== 2) return false;
  if (!["artists", "events", "partners", "pages"].every((key) => Array.isArray(value[key]))) return false;
  const isString = (item) => typeof item === "string";
  if (!value.artists.every((item) => item && isString(item.slug) && isString(item.name) && isString(item.bio) && isString(item.bio_en))) return false;
  if (!value.events.every((item) => item && isString(item.slug) && isString(item.title) && /^\d{4}-\d{2}-\d{2}$/.test(item.event_date) && isString(item.event_time) && isString(item.location) && isString(item.map_url))) return false;
  if (!value.partners.every((item) => item && isString(item.slug) && isString(item.name) && isString(item.description) && isString(item.website))) return false;
  const pageSlugs = new Set(["home", "about", "events", "booking"]);
  const dynamicTypes = new Set(["members", "calendar", "events_upcoming", "events_past", "booking_contact", "events_recent", "calendar_compact"]);
  if (!value.pages.every((page) => page && Number.isInteger(page.id) && pageSlugs.has(page.slug) && isString(page.title) && isString(page.title_en) && Array.isArray(page.blocks) && page.blocks.every((block) => {
    if (!block || !Number.isInteger(block.position) || !["section_heading", "text", "dynamic"].includes(block.block_type)) return false;
    if (![block.heading_zh, block.heading_en, block.alignment, block.text_zh, block.text_en, block.dynamic_type].every(isString)) return false;
    if (!["left", "center", "right"].includes(block.alignment)) return false;
    if (block.block_type === "section_heading") return Boolean(block.heading_zh) && !block.dynamic_type && !block.text_zh && !block.text_en;
    if (block.block_type === "text") return !block.heading_zh && !block.heading_en && !block.dynamic_type && Boolean(block.text_zh || block.text_en);
    return dynamicTypes.has(block.dynamic_type) && !block.heading_zh && !block.heading_en && !block.text_zh && !block.text_en;
  }))) return false;
  return true;
}

export async function loadPublicContent({ apiUrl = "", fallbackUrl = "/data/content-fallback.v2.json", credentials = "omit", fetchImpl = fetch } = {}) {
  const request = async (url) => {
    const response = await fetchImpl(url, {
      headers: { accept: "application/json" },
      credentials,
      mode: "cors",
      cache: "no-cache",
    });
    if (!response.ok) throw new Error("content_unavailable");
    const data = await response.json();
    if (!validatePublicContent(data)) throw new Error("invalid_content_contract");
    return data;
  };
  if (apiUrl) {
    try { return await request(apiUrl); } catch { /* use the last-known-good static snapshot */ }
  }
  return request(fallbackUrl);
}
