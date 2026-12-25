const sections = {
  artists: { title: "藝人資料", endpoint: "/api/artists", name: "name", subtitle: "bio" },
  events: { title: "演出活動", endpoint: "/api/events", name: "title", subtitle: "event_date" },
  partners: { title: "合作夥伴", endpoint: "/api/partners", name: "name", subtitle: "description" },
};
const identity = document.querySelector("#identity");
const heading = document.querySelector("#heading");
const notice = document.querySelector("#notice");
const records = document.querySelector("#records");
let current = "artists";

function text(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

async function load(section = current) {
  current = section;
  const config = sections[section];
  heading.textContent = config.title;
  notice.textContent = "載入中…";
  records.replaceChildren();
  document.querySelectorAll("[data-section]").forEach((button) => {
    button.classList.toggle("active", button.dataset.section === section);
  });
  try {
    const response = await fetch(config.endpoint, { credentials: "same-origin", headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(response.status === 401 ? "請先完成 Cloudflare Access 登入。" : `讀取失敗（${response.status}）`);
    const data = await response.json();
    const items = data.items || [];
    notice.textContent = `共 ${items.length} 筆資料`;
    if (!items.length) {
      records.innerHTML = '<p class="empty">目前沒有可顯示的資料，或此帳號尚未指派紀錄。</p>';
      return;
    }
    records.innerHTML = items.map((item) => `<article class="record"><div><h2>${text(item[config.name])}</h2><p>${text(item[config.subtitle])}</p></div><span class="status">${text(item.status || "已載入")}</span></article>`).join("");
  } catch (error) {
    notice.textContent = error.message;
  }
}

document.querySelectorAll("[data-section]").forEach((button) => {
  button.addEventListener("click", () => load(button.dataset.section));
});

try {
  const response = await fetch("/api/me", { credentials: "same-origin" });
  if (!response.ok) throw new Error("登入未完成或帳號尚未啟用。");
  const user = await response.json();
  identity.textContent = `${user.email} · ${user.role}`;
  await load();
} catch (error) {
  identity.textContent = "尚未登入";
  notice.textContent = error.message;
}
