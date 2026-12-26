import { buildPartnerMarkup, loadPublicContent } from "./content.js";
import { renderCmsPages } from "./page-renderer.js";

const MEDIA = "https://www.j-tour.org/wp-content/uploads/2026/12/";
const portraits = { "dipsy":"m-dipsy-900x900.jpg", "jia-qi":"m-jiaqi-900x900.jpg", "sean":"m-sean-900x900.jpg", "hao-hao":"m-haohao-900x900.jpg", "kian":"m-kian-900x900.jpg", "xin-yan":"m-xinyan-900x900.jpg" };
const eventPosters = { "voice-of-love-practice-i":"poster-1-trim.jpg", "voice-of-love-practice-ii":"poster-2-trim.jpg", "rainbow-landscape-concert":"20250906-彩虹地景音樂會-640x800.jpg", "hsinchu-rainbow-festival-prelude":"20260919-%E6%96%B0%E7%AB%B9%E5%BD%A9%E8%99%B9%E6%96%87%E5%8C%96%E7%A5%AD%E3%80%8C%E7%A7%BB%E8%B5%B7%E5%BD%8E%E6%96%B0%E7%AB%B9%E3%80%8D-600x800.jpg" };
const accents = ["#c7c8c8","#d9c8a9","#c4d0cb","#d6c4c4","#c4c9d8","#d0d0b9"];
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const safeExternalUrl = (value) => { try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; } };
const formatDate = (value) => { const parts = String(value || "").split("-"); return parts.length === 3 ? parts[1] + "." + parts[2] : ""; };
const apiUrl = document.querySelector('meta[name="j-tour-cms-api"]')?.content.trim() || "";
const memberRoot = document.querySelector(".member-grid");
const eventRoot = document.querySelector(".events-grid");
const partnerRoot = document.querySelector(".partner-grid");

function renderMembers(artists) {
  if (!memberRoot) return;
  if (!artists.length) { memberRoot.textContent = "目前尚無已發布的表演者資料。"; return; }
  memberRoot.innerHTML = artists.map((artist, index) => {
    const image = portraits[artist.slug];
    const imageMarkup = image ? '<div class="blob"><img src="' + MEDIA + image + '" alt="' + escapeHtml(artist.name) + ' 的人物照片" loading="lazy"></div>' : '<div class="blob" role="img" aria-label="' + escapeHtml(artist.name) + ' 肖像尚未提供"></div>';
    const label = artist.label || artist.name;
    const pathId = "member-arc-" + index;
    return '<article class="member shape-' + (index % 6 + 1) + '" style="--accent:' + accents[index % accents.length] + '">' +
      '<div class="member-photo"><span class="blob-accent" aria-hidden="true"></span>' + imageMarkup +
      '<svg class="member-name" viewBox="0 0 300 300" aria-hidden="true"><defs><path id="' + pathId + '" d="M 4,150 A 146,146 0 0 1 296,150"/></defs><text text-anchor="middle"><textPath href="#' + pathId + '" startOffset="50%">' + escapeHtml(label) + '</textPath></text></svg></div>' +
      '<h3>' + escapeHtml(artist.name) + '</h3><p class="member-bio">' + escapeHtml(artist.bio) +
      (artist.bio_en ? '<span class="member-bio-en">' + escapeHtml(artist.bio_en) + '</span>' : '') + '</p></article>';
  }).join("");
}

function renderPartners(partners) {
  if (!partnerRoot) return;
  if (!partners.length) { partnerRoot.textContent = "目前尚無已發布的合作夥伴資料。"; return; }
  partnerRoot.innerHTML = partners.map((partner) => {
    const url = safeExternalUrl(partner.website);
    const image = partner.slug === "風城部屋" ? MEDIA + "partner-gisneyland-300x113.jpg" : "";
    const content = image ? '<img src="' + image + '" alt="' + escapeHtml(partner.name) + ' 標誌" loading="lazy">' : '<span class="partner-name">' + escapeHtml(partner.name) + '</span>';
    const link = url ? '<a class="partner has-logo" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + content + '</a>' : '<span class="partner">' + content + '</span>';
    return '<li>' + link + (partner.description ? '<p class="partner-caption">' + escapeHtml(partner.description) + '</p>' : '') + '</li>';
  }).join("");
}

function renderEvents(events) {
  if (!eventRoot) return;
  const ordered = [...events].sort((a, b) => b.event_date.localeCompare(a.event_date));
  if (!ordered.length) { eventRoot.textContent = "目前尚無已發布的活動。"; return; }
  eventRoot.innerHTML = ordered.map((event) => {
    const date = formatDate(event.event_date);
    const map = safeExternalUrl(event.map_url);
    const location = map ? '<a href="' + escapeHtml(map) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(event.location || "查看地點") + '</a>' : escapeHtml(event.location || "");
    const poster = eventPosters[event.slug];
    const posterMarkup = poster ? '<img src="' + MEDIA + poster + '" alt="' + escapeHtml(event.title) + ' 活動海報" loading="lazy">' : '<span class="poster-placeholder">' + escapeHtml(date) + '<br><small>' + escapeHtml(event.event_date.slice(0,4)) + '</small></span>';
    return '<article class="event"><div class="event-poster">' + posterMarkup + '</div>' +
      '<h3 class="event-title">' + escapeHtml(event.title) + (event.title_en ? '<span class="event-title-en">' + escapeHtml(event.title_en) + '</span>' : '') + '</h3>' +
      '<ul class="event-meta"><li><span class="ico" aria-hidden="true">日</span><span>' + escapeHtml(event.event_time || "") + '　' + escapeHtml(event.event_date) + '</span></li>' +
      '<li><span class="ico" aria-hidden="true">⌖</span><span>' + location + '</span></li></ul></article>';
  }).join("");
}

try {
  const content = await loadPublicContent({ apiUrl, fallbackUrl: "./data/content-fallback.v2.json", credentials: "include" });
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
if (menu) menu.addEventListener("click", () => {
  const nav = document.querySelector("#navlinks");
  const open = nav.classList.toggle("open");
  menu.setAttribute("aria-expanded", String(open));
});
document.querySelectorAll("#navlinks a").forEach((anchor) => anchor.addEventListener("click", () => {
  document.querySelector("#navlinks").classList.remove("open");
  menu?.setAttribute("aria-expanded", "false");
}));
const year = document.querySelector("#year");
if (year) year.textContent = new Date().getFullYear();
const header = document.querySelector("#site-bar");
const syncHeader = () => header?.classList.toggle("is-solid", window.scrollY > 30);
window.addEventListener("scroll", syncHeader, { passive: true });
syncHeader();
