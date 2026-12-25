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
let currentUser = null;

function node(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = String(content ?? "");
  return element;
}

function editableFields(section) {
  if (["super_admin", "content_admin", "editor"].includes(currentUser?.role)) {
    if (section === "artists") return ["name", "name_en", "bio", "bio_en", "focus"];
    if (section === "partners") return ["name", "name_en", "description", "description_en", "website"];
  }
  if (section === "artists" && currentUser?.role === "artist") return ["bio", "bio_en", "focus"];
  if (section === "partners" && currentUser?.role === "partner") return ["description", "description_en", "website"];
  return [];
}

const labels = {
  name: "藝人／夥伴名稱",
  name_en: "英文名稱",
  bio: "簡介",
  bio_en: "英文簡介",
  focus: "演出特色",
  description: "合作夥伴介紹",
  description_en: "英文介紹",
  website: "官方網站（HTTPS）",
};

function openEditor(item, card, section) {
  const fields = editableFields(section);
  const form = node("form", "edit-form");
  for (const field of fields) {
    const label = node("label", "field");
    label.append(node("span", "", labels[field]));
    const control = field === "website" ? node("input") : node("textarea");
    control.name = field;
    control.value = item[field] || "";
    if (field === "website") {
      control.type = "url";
      control.placeholder = "https://";
    } else {
      control.rows = field.startsWith("bio") || field.startsWith("description") ? 4 : 2;
    }
    label.append(control);
    form.append(label);
  }
  const actions = node("div", "form-actions");
  const save = node("button", "save", "儲存變更");
  save.type = "submit";
  const cancel = node("button", "cancel", "取消");
  cancel.type = "button";
  cancel.addEventListener("click", () => renderRecord(item, section));
  actions.append(save, cancel);
  form.append(actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    save.textContent = "儲存中…";
    const payload = Object.fromEntries(new FormData(form).entries());
    try {
      const response = await fetch(`/api/${section}/${item.id}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(response.status === 400 ? "欄位格式不正確，請檢查網站是否使用 HTTPS。" : `儲存失敗（${response.status}）`);
      await load(section);
    } catch (error) {
      notice.textContent = error.message;
      save.disabled = false;
      save.textContent = "重試儲存";
    }
  });
  card.replaceChildren(form);
}

function renderRecord(item, section) {
  const config = sections[section];
  const card = node("article", "record");
  const details = node("div");
  details.append(node("h2", "", item[config.name]));
  details.append(node("p", "", item[config.subtitle]));
  const meta = node("div", "record-meta");
  meta.append(node("span", "status", item.status || "已載入"));
  const fields = editableFields(section);
  if (fields.length) {
    const edit = node("button", "edit", "編輯");
    edit.type = "button";
    edit.addEventListener("click", () => openEditor(item, card, section));
    meta.append(edit);
  }
  card.append(details, meta);
  records.append(card);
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
      records.append(node("p", "empty", "目前沒有可顯示的資料，或此帳號尚未指派紀錄。"));
      return;
    }
    for (const item of items) renderRecord(item, section);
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
  currentUser = await response.json();
  identity.textContent = `${currentUser.email} · ${currentUser.role}`;
  await load();
} catch (error) {
  identity.textContent = "尚未登入";
  notice.textContent = error.message;
}
