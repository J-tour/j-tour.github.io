const PAGE_KEYS = new Set(["home", "about", "events", "booking"]);
const TEXT_BLOCKS = new Set(["text", "section_heading"]);
const DYNAMIC_BLOCKS = new Set(["members", "calendar", "events_upcoming", "events_past", "booking_contact", "events_recent", "calendar_compact"]);

export function planPageRendering(pages) {
  const bySlug = new Map((Array.isArray(pages) ? pages : [])
    .filter((page) => page && PAGE_KEYS.has(page.slug) && Array.isArray(page.blocks))
    .map((page) => [page.slug, page]));
  const home = bySlug.get("home");
  const about = bySlug.get("about");
  const events = bySlug.get("events");
  const booking = bySlug.get("booking");
  const homeIntro = home?.blocks.find((block) => block?.block_type === "text" && (block.text_zh?.trim() || block.text_en?.trim()));
  const aboutBlocks = about?.blocks.filter((block) => block && TEXT_BLOCKS.has(block.block_type)) || [];
  return {
    homeIntro: homeIntro?.text_zh || "",
    homeIntroEn: homeIntro?.text_en || "",
    aboutBlocks,
    hasAboutPage: aboutBlocks.length > 0,
    showMembers: Boolean(about?.blocks.some((block) => block?.block_type === "dynamic" && block.dynamic_type === "members")),
    eventGroups: events?.blocks.filter((block) => block?.block_type === "dynamic" && ["events_upcoming", "events_past"].includes(block.dynamic_type)).map((block) => block.dynamic_type) || [],
    hasEventsPage: Boolean(events),
    bookingBlocks: booking?.blocks.filter((block) => block && TEXT_BLOCKS.has(block.block_type)) || [],
    bookingContact: Boolean(booking?.blocks.some((block) => block?.block_type === "dynamic" && block.dynamic_type === "booking_contact")),
    recentEventsFallback: !events && Boolean(home?.blocks.some((block) => block?.block_type === "dynamic" && block.dynamic_type === "events_recent")),
  };
}

function taipeiToday(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function appendTextBlock(document, parent, block) {
  if (block.block_type === "section_heading") {
    const level = Number(block.heading_level) === 2 ? 2 : 3;
    const heading = document.createElement("h" + level);
    heading.className = "cms-section-heading";
    heading.textContent = block.heading_zh || "";
    if (block.heading_en) {
      const english = document.createElement("span");
      english.className = "cms-section-heading-en";
      english.textContent = block.heading_en;
      heading.append(document.createTextNode(" "), english);
    }
    parent.append(heading);
    return;
  }
  const paragraph = document.createElement("p");
  paragraph.className = "cms-text-block";
  paragraph.textContent = [block.text_zh, block.text_en].filter(Boolean).join("\\n\\n");
  parent.append(paragraph);
}

function safeMapUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function appendEvent(document, parent, event) {
  const article = document.createElement("article");
  article.className = "event";
  const date = document.createElement("div");
  date.className = "event-date";
  date.textContent = String(event.event_date || "").slice(5).replace("-", ".");
  const year = document.createElement("small");
  year.textContent = String(event.event_date || "").slice(0, 4);
  date.append(year);
  const detail = document.createElement("div");
  const title = document.createElement("h3");
  title.textContent = event.title || "";
  detail.append(title);
  if (event.title_en) {
    const english = document.createElement("p");
    english.textContent = event.title_en;
    detail.append(english);
  }
  const meta = document.createElement("p");
  meta.textContent = [event.event_time, event.location].filter(Boolean).join(" · ");
  detail.append(meta);
  const mapUrl = safeMapUrl(event.map_url);
  if (mapUrl) {
    const link = document.createElement("a");
    link.href = mapUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "查看地圖 ↗";
    detail.append(link);
  }
  article.append(date, detail);
  parent.append(article);
}

function renderEventGroups(document, root, events, groupTypes, today) {
  const sorted = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
  const fragment = document.createDocumentFragment();
  for (const type of groupTypes) {
    const isUpcoming = type === "events_upcoming";
    const selected = sorted.filter((event) => isUpcoming ? event.event_date >= today : event.event_date < today);
    const section = document.createElement("section");
    section.className = "cms-event-group";
    const heading = document.createElement("h3");
    heading.className = "cms-section-heading";
    heading.textContent = isUpcoming ? "即將演出" : "過去演出";
    section.append(heading);
    if (!selected.length) {
      const empty = document.createElement("p");
      empty.textContent = isUpcoming ? "目前沒有已發布的近期活動。" : "目前沒有已發布的過往活動。";
      section.append(empty);
    } else {
      for (const event of selected) appendEvent(document, section, event);
    }
    fragment.append(section);
  }
  root.replaceChildren(fragment);
}

export function renderCmsPages({ pages, events = [], document, today = taipeiToday() }) {
  const plan = planPageRendering(pages);
  if (!document) return { plan, rendered: false };
  const heroIntro = document.querySelector(".hero .lead");
  if (heroIntro && plan.homeIntro) heroIntro.textContent = plan.homeIntro;
  const heroIntroEn = document.querySelector(".hero .hero-en");
  if (heroIntroEn && plan.homeIntroEn) heroIntroEn.textContent = plan.homeIntroEn;

  const aboutRoot = document.querySelector(".about-copy");
  if (aboutRoot && plan.hasAboutPage) {
    const fragment = document.createDocumentFragment();
    for (const block of plan.aboutBlocks) appendTextBlock(document, fragment, block);
    aboutRoot.replaceChildren(fragment);
  }

  const eventRoot = document.querySelector(".events-grid");
  if (eventRoot && plan.eventGroups.length) renderEventGroups(document, eventRoot, events, plan.eventGroups, today);
  else if (eventRoot && plan.recentEventsFallback) {
    const recent = [...events].sort((a, b) => b.event_date.localeCompare(a.event_date)).slice(0, 4);
    eventRoot.replaceChildren();
    for (const event of recent) appendEvent(document, eventRoot, event);
  }

  const bookingRoot = document.querySelector(".booking .wrap");
  const bookingFallback = document.querySelector(".booking-fallback");
  if (bookingRoot && plan.bookingBlocks.length) {
    const mount = document.createElement("div");
    mount.className = "cms-booking-content";
    const fragment = document.createDocumentFragment();
    for (const block of plan.bookingBlocks) appendTextBlock(document, fragment, block);
    if (plan.bookingContact) {
      const contact = document.createElement("p");
      contact.className = "cms-contact-pending";
      contact.textContent = "邀演聯絡方式待管理團隊確認後公布。";
      fragment.append(contact);
    }
    mount.append(fragment);
    const existing = bookingRoot.querySelector(".cms-booking-content");
    if (existing) existing.replaceWith(mount);
    else bookingRoot.append(mount);
    if (bookingFallback) bookingFallback.hidden = true;
  }
  return { plan, rendered: true };
}
