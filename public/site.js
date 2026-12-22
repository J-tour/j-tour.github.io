const toggle = document.querySelector("#menu-toggle");
const nav = document.querySelector("#main-nav");
toggle?.addEventListener("click", () => {
  const expanded = toggle.getAttribute("aria-expanded") === "true";
  toggle.setAttribute("aria-expanded", String(!expanded));
  toggle.setAttribute("aria-label", expanded ? "開啟導覽選單" : "關閉導覽選單");
  nav?.classList.toggle("is-open", !expanded);
});
nav?.addEventListener("click", event => {
  if (!event.target.closest("a")) return;
  nav.classList.remove("is-open");
  toggle?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-label", "開啟導覽選單");
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !nav?.classList.contains("is-open")) return;
  nav.classList.remove("is-open");
  toggle?.setAttribute("aria-expanded", "false");
  toggle?.setAttribute("aria-label", "開啟導覽選單");
  toggle?.focus();
});
const year = document.querySelector("#year");
if (year) year.textContent = String(new Date().getFullYear());

// Keep this page dependency-free; Vercel serves the built static artifact from dist/.
