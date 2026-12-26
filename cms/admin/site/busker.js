import { buildPartnerMarkup, loadPublicContent } from "./content.js";
import { renderCmsPages } from "./page-renderer.js";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const safeExternalUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "#";
  } catch { return "#"; }
};
const formatDate = (value) => {
  const parts = String(value || "").split("-");
  return parts.length === 3 ? parts[1] + "." + parts[2] : "";
};

const apiUrl = document.querySelector('meta[name="j-tour-cms-api"]')?.content.trim() || "";
const memberRoot = document.querySelector(".member-grid");
const eventRoot = document.querySelector(".events-grid");
const partnerRoot = document.querySelector(".partner-grid");

function renderMembers(artists) {
  if (!memberRoot) return;
  if (!artists.length) {
    memberRoot.textContent = "目前尚無已發布的表演者資料。";
    return;
  }
  memberRoot.innerHTML = artists.map((artist) => {
    const initial = artist.name.trim().charAt(0);
    const label = artist.label || artist.name.toUpperCase();
    return '<article class="member"><div class="portrait" aria-label="' + escapeHtml(artist.name) + ' 肖像圖片待補">' +
      escapeHtml(initial) + '</div><span class="label">' + escapeHtml(label) + '</span><h3>' +
      escapeHtml(artist.name) + '</h3><p>' + escapeHtml(artist.bio) + '</p><p class="en">' +
      escapeHtml(artist.bio_en) + '</p><div class="missing-note">原始肖像附件待補</div></article>';
  }).join("");
}

function renderPartners(partners) {
  if (!partnerRoot) return;
  if (!partners.length) {
    partnerRoot.textContent = "目前尚無已發布的合作夥伴資料。";
    return;
  }
  partnerRoot.innerHTML = buildPartnerMarkup(partners);
}

function renderEvents(events) {
  if (!eventRoot) return;
  const ordered = [...events].sort((a, b) => b.event_date.localeCompare(a.event_date));
  if (!ordered.length) {
    eventRoot.textContent = "目前尚無已發布的活動。";
    return;
  }
  eventRoot.innerHTML = ordered.map((event) => {
    const date = formatDate(event.event_date);
    const titleEn = event.title_en ? '<p>' + escapeHtml(event.title_en) + '</p>' : "";
    const place = event.location || "";
    const time = event.event_time || "";
    const map = safeExternalUrl(event.map_url);
    const mapLink = map === "#" ? "" : '<a href="' + escapeHtml(map) + '" target="_blank" rel="noopener noreferrer">查看地圖 ↗</a>';
    return '<article class="event"><div class="event-date">' + escapeHtml(date) +
      '<small>' + escapeHtml(event.event_date.slice(0, 4)) + '</small></div><div><h3>' +
      escapeHtml(event.title) + '</h3>' + titleEn + '<p>' + escapeHtml(time) + '　·　' +
      escapeHtml(place) + '</p>' + mapLink + '</div></article>';
  }).join("");
}

try {
  const content = await loadPublicContent({ apiUrl, fallbackUrl: "/site/data/content-fallback.v2.json", credentials: "include" });
  renderMembers(content.artists);
  renderEvents(content.events);
  renderPartners(content.partners);
  renderCmsPages({ pages: content.pages, events: content.events, document });
} catch {
  if (memberRoot) memberRoot.textContent = "目前無法載入表演者資料，請稍後再試。";
  if (eventRoot) eventRoot.textContent = "目前無法載入活動資料，請稍後再試。";
  if (partnerRoot) partnerRoot.textContent = "目前無法載入合作夥伴資料，請稍後再試。";
}

const menu = document.querySelector("#menu");
if (menu) {
  menu.addEventListener("click", () => {
    const nav = document.querySelector("#navlinks");
    const open = nav.classList.toggle("open");
    menu.setAttribute("aria-expanded", String(open));
  });
}
document.querySelectorAll("#navlinks a").forEach((anchor) => anchor.addEventListener("click", () => {
  document.querySelector("#navlinks").classList.remove("open");
  menu?.setAttribute("aria-expanded", "false");
}));
const year = document.querySelector("#year");
if (year) year.textContent = new Date().getFullYear();
