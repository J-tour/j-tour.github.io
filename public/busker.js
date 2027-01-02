import { loadPublicContent } from "./content.js";
import { renderCmsPages } from "./page-renderer.js";

const root = document.documentElement;
const pageKey = document.body.dataset.page;
const siteUrl = (path) => new URL(path, import.meta.url).href;
const media = (file) => siteUrl("./assets/site/" + file);

// Photos are matched by name / show date because slugs differ between the CMS and the static snapshot.
const portraits = { "Dipsy": "member-dipsy.jpg", "家齊": "member-jiaqi.jpg", "Sean": "member-sean.jpg", "昊昊": "member-haohao.jpg", "Kian": "member-kian.jpg", "忻妍": "member-xinyan.jpg" };
const posters = { "2025-03-08": "poster-20250308.jpg", "2025-06-07": "poster-20250607.jpg", "2025-09-06": "poster-20250906.jpg", "2026-09-18": "poster-20260918.jpg" };
const partnerLogos = { "風城部屋": "partner-gisneyland.jpg" };
const defaultAccents = ["#8e80a8", "#a88b6a", "#7f9479", "#d4caa3", "#899db5", "#b99f9b"];
// Where each member's name sits on the ring around the photo: [below the photo?, position along the arc]
const nameArcs = [[true, "22%"], [true, "78%"], [false, "80%"], [false, "20%"], [false, "62%"], [true, "64%"]];

const ICON_DATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 9.5h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const ICON_PLACE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" fill="currentColor"/><circle cx="12" cy="10" r="2.4" fill="#fff"/></svg>';

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const safeExternalUrl = (value) => { try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : ""; } catch { return ""; } };
const bilingual = (zh, en) => en && en !== zh
  ? '<span class="zh">' + escapeHtml(zh) + '</span><span class="en" lang="en">' + escapeHtml(en) + '</span>'
  : escapeHtml(zh);
const isEnglish = () => root.classList.contains("lang-en");
const shortDate = (iso) => iso.split("-").map(Number).join("/");
// CMS records keep the original label ("9/18 18:00~20:00"); the date is shown separately.
const showTime = (value) => String(value || "").replace(/^\s*\d{1,2}\/\d{1,2}\s+/, "").replace("~", "–");
const taipeiToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const placeMarkup = (event) => {
  const text = bilingual(event.location, event.location_en);
  const map = safeExternalUrl(event.map_url);
  return map ? '<a href="' + escapeHtml(map) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>' : text;
};

function renderMembers(artists) {
  const grid = document.querySelector(".member-grid");
  if (!grid) return;
  if (!artists.length) { grid.textContent = "目前尚無已發布的表演者資料。"; return; }
  grid.innerHTML = artists.map((artist, index) => {
    const [below, offset] = nameArcs[index % nameArcs.length];
    const arc = below ? "M -6,150 A 156,156 0 0 0 306,150" : "M 4,150 A 146,146 0 0 1 296,150";
    const image = portraits[artist.name];
    return '<article class="member shape-' + (index % 6 + 1) + '"><div class="member-photo"><span class="blob-accent"></span><div class="blob">' +
      (image ? '<img src="' + media(image) + '" alt="' + escapeHtml(artist.name) + ' 的人物照片" loading="lazy">' : '') + '</div>' +
      '<svg class="member-name" viewBox="0 0 300 300" aria-hidden="true"><defs><path id="arc-' + index + '" d="' + arc + '"/></defs><text text-anchor="middle"><textPath href="#arc-' + index + '" startOffset="' + offset + '">' + escapeHtml(artist.label || artist.name) + '</textPath></text></svg></div>' +
      '<h3 class="visually-hidden">' + escapeHtml(artist.name) + '</h3><p class="member-bio">' + bilingual(artist.bio, artist.bio_en) + '</p></article>';
  }).join("");
  // Set through the DOM: the page's CSP blocks inline style attributes.
  grid.querySelectorAll(".member").forEach((card, index) => {
    card.style.setProperty("--accent", artists[index].accent || defaultAccents[index % defaultAccents.length]);
    if (artists[index].focus) card.style.setProperty("--focus", artists[index].focus);
  });
}

function renderPartners(partners) {
  const list = document.querySelector(".partner-grid");
  if (!list) return;
  if (!partners.length) { list.textContent = "目前尚無已發布的合作夥伴資料。"; return; }
  list.innerHTML = partners.map((partner) => {
    const url = safeExternalUrl(partner.website);
    const logo = partnerLogos[partner.name];
    const content = logo ? '<img src="' + media(logo) + '" alt="' + escapeHtml(partner.name) + '" loading="lazy">' : '<span class="partner-name">' + escapeHtml(partner.name) + '</span>';
    const className = 'partner' + (logo ? ' has-logo' : '');
    return '<li>' + (url ? '<a class="' + className + '" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + content + '</a>' : '<span class="' + className + '">' + content + '</span>') +
      (partner.description ? '<p class="partner-caption">' + bilingual(partner.description, partner.description_en) + '</p>' : '') + '</li>';
  }).join("");
}

function eventCard(event) {
  const poster = posters[event.event_date];
  return '<article class="event"><div class="event-poster">' +
    (poster ? '<img src="' + media(poster) + '" alt="' + escapeHtml(event.title) + ' 活動海報" loading="lazy">' : '<span class="poster-placeholder" aria-hidden="true">' + escapeHtml(shortDate(event.event_date)) + '</span>') + '</div>' +
    '<h3 class="event-title">' + bilingual(event.title, event.title_en) + '</h3><ul class="event-meta">' +
    '<li><span class="ico">' + ICON_DATE + '</span><span>' + escapeHtml(shortDate(event.event_date) + " " + showTime(event.event_time)) + '</span></li>' +
    '<li><span class="ico">' + ICON_PLACE + '</span><span>' + placeMarkup(event) + '</span></li></ul></article>';
}

function renderEvents(events) {
  const today = taipeiToday();
  const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
  const groups = {
    recent: sorted.slice(-3),
    upcoming: sorted.filter((event) => event.event_date >= today),
    past: sorted.filter((event) => event.event_date < today).reverse(),
  };
  document.querySelectorAll("[data-events]").forEach((grid) => {
    const list = groups[grid.dataset.events];
    grid.innerHTML = list.map(eventCard).join("");
    const section = grid.closest("[data-hide-empty]");
    if (section) section.hidden = !list.length;
    else if (!list.length) grid.textContent = "目前尚無已發布的活動。";
  });
}

function renderCalendar(events) {
  const wrap = document.querySelector("#calendar");
  if (!wrap) return;
  const [grid, title, listTitle, list] = [".cal-grid", ".cal-title", ".cal-list-title", ".cal-list"].map((selector) => wrap.querySelector(selector));
  const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
  const showDays = new Set(sorted.map((event) => event.event_date));
  const today = taipeiToday();
  let selected = today;
  let [year, month] = today.split("-").map(Number); // month is 1-12
  // Calendar days are handled in UTC so the visitor's time zone never shifts a date.
  const day = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
  const iso = (date) => date.toISOString().slice(0, 10);
  const format = (date, options) => new Intl.DateTimeFormat("en", { timeZone: "UTC", ...options }).format(date);

  const drawGrid = () => {
    const first = day(year, month, 1);
    title.textContent = isEnglish() ? format(first, { month: "long", year: "numeric" }) : year + " 年 " + month + " 月";
    const names = isEnglish() ? ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] : ["日", "一", "二", "三", "四", "五", "六"];
    let html = names.map((name) => '<span class="cal-dow">' + name + '</span>').join("");
    for (let i = 0; i < 42; i++) {
      const date = day(year, month, 1 - first.getUTCDay() + i);
      const key = iso(date);
      const classes = ["cal-day", date.getUTCMonth() + 1 !== month && "is-muted", key === today && "is-today", key === selected && "is-selected", showDays.has(key) && "has-event"].filter(Boolean).join(" ");
      html += '<button type="button" class="' + classes + '" data-date="' + key + '" aria-pressed="' + (key === selected) + '" aria-label="' + key + (showDays.has(key) ? (isEnglish() ? ", show day" : "，有演出") : "") + '">' + date.getUTCDate() + '</button>';
    }
    grid.innerHTML = html;
  };
  const drawList = () => {
    const [y, m, d] = selected.split("-").map(Number);
    listTitle.textContent = isEnglish() ? "Shows from " + format(day(y, m, d), { month: "short", day: "numeric", year: "numeric" }) : y + " 年 " + m + " 月 " + d + " 日起的演出";
    const after = sorted.filter((event) => event.event_date >= selected);
    list.innerHTML = after.length ? after.map((event) => {
      const [eventYear, eventMonth, eventDay] = event.event_date.split("-").map(Number);
      return '<li class="cal-item' + (event.event_date < today ? ' is-past' : '') + '"><div class="cal-date">' + eventMonth + '/' + eventDay + '<small>' + eventYear + '</small></div><div><h4>' +
        bilingual(event.title, event.title_en) + '</h4><p>' + escapeHtml(showTime(event.event_time)) + '</p><p>' + placeMarkup(event) + '</p></div></li>';
    }).join("") : '<li class="cal-empty">' + bilingual("這天之後還沒有公布的演出，追蹤 Instagram 掌握最新消息。", "No shows announced after this date yet. Follow us on Instagram for updates.") + '</li>';
  };
  const draw = () => { drawGrid(); drawList(); };
  const select = (key) => { selected = key; [year, month] = key.split("-").map(Number); draw(); };

  wrap.addEventListener("click", (event) => {
    const dayButton = event.target.closest(".cal-day");
    const step = event.target.closest(".cal-nav");
    if (dayButton) {
      select(dayButton.dataset.date);
      grid.querySelector('[data-date="' + selected + '"]').focus({ preventScroll: true });
    } else if (step) {
      const next = day(year, month + Number(step.dataset.step), 1);
      [year, month] = [next.getUTCFullYear(), next.getUTCMonth() + 1];
      drawGrid();
    } else if (event.target.closest(".cal-reset")) select(today);
  });
  document.addEventListener("jtour:lang", draw);
  draw();
}

function applyCmsPage(content) {
  // Each CMS page fills only its own route.
  const pages = content.pages.filter((page) => page.slug === pageKey);
  const { plan } = renderCmsPages({ pages, events: content.events, document });
  const tagline = document.querySelector(".tagline");
  if (pageKey === "home" && plan.homeIntro && tagline) tagline.innerHTML = bilingual(plan.homeIntro, plan.homeIntroEn);
  if (pageKey === "about" && plan.hasAboutPage) document.querySelectorAll(".cms-replaced").forEach((element) => { element.hidden = true; });
}

function setLanguage(language) {
  root.classList.toggle("lang-en", language === "en");
  root.lang = language === "en" ? "en" : "zh-Hant";
  document.querySelectorAll(".lang-switch button").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.lang === language)));
  document.dispatchEvent(new Event("jtour:lang"));
}
document.querySelectorAll(".lang-switch button").forEach((button) => button.addEventListener("click", () => {
  setLanguage(button.dataset.lang);
  try { localStorage.setItem("jtour-lang", button.dataset.lang); } catch { /* choice lasts for this page only */ }
}));
setLanguage(isEnglish() ? "en" : "zh");

const bar = document.querySelector("#site-bar");
const menu = document.querySelector("#menu");
const setMenu = (open) => { bar.classList.toggle("is-open", open); menu.setAttribute("aria-expanded", String(open)); };
menu.addEventListener("click", () => setMenu(!bar.classList.contains("is-open")));
document.querySelectorAll("#navlinks a").forEach((link) => link.addEventListener("click", () => setMenu(false)));
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && bar.classList.contains("is-open")) { setMenu(false); menu.focus(); } });

const cover = document.querySelector(".hero, .page-banner");
const syncBar = () => bar.classList.toggle("is-solid", window.scrollY > cover.offsetHeight - 80);
window.addEventListener("scroll", syncBar, { passive: true });
syncBar();
document.querySelector("#year").textContent = taipeiToday().slice(0, 4);

const gallery = document.querySelector(".gallery");
if (gallery) {
  document.querySelectorAll(".gallery-nav").forEach((button) => button.addEventListener("click", () => {
    const step = gallery.children[1].offsetLeft - gallery.children[0].offsetLeft;
    const atEnd = gallery.scrollLeft + gallery.clientWidth >= gallery.scrollWidth - 4;
    const direction = Number(button.dataset.step);
    if (direction > 0 && atEnd) gallery.scrollTo({ left: 0 });
    else if (direction < 0 && gallery.scrollLeft < 4) gallery.scrollTo({ left: gallery.scrollWidth });
    else gallery.scrollBy({ left: direction * step });
  }));
  const lightbox = document.createElement("dialog");
  lightbox.className = "lightbox";
  lightbox.innerHTML = '<button type="button" aria-label="關閉 Close">×</button><img alt="">';
  lightbox.addEventListener("click", () => lightbox.close());
  document.body.append(lightbox);
  gallery.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    event.preventDefault();
    lightbox.querySelector("img").src = link.href;
    lightbox.querySelector("img").alt = link.querySelector("img").alt;
    lightbox.showModal();
  });
}

const reveals = document.querySelectorAll(".reveal");
const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
  if (entry.isIntersecting) { entry.target.classList.add("is-in"); observer.unobserve(entry.target); }
}), { threshold: 0.1 });
reveals.forEach((element) => observer.observe(element));

try {
  const apiUrl = document.querySelector('meta[name="j-tour-cms-api"]')?.content.trim() || "";
  const content = await loadPublicContent({ apiUrl, fallbackUrl: siteUrl("./data/content-fallback.v2.json"), credentials: "include" });
  renderMembers(content.artists);
  renderEvents(content.events);
  renderCalendar(content.events);
  renderPartners(content.partners);
  applyCmsPage(content);
} catch {
  document.querySelectorAll(".member-grid, .partner-grid, [data-events]").forEach((element) => { element.textContent = "目前無法載入資料，請稍後再試。"; });
}
