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
    if (section === "events") return ["title", "title_en", "event_date", "location", "location_en", "map_url", "description", "description_en"];
  }
  if (section === "artists" && currentUser?.role === "artist") return ["bio", "bio_en", "focus"];
  if (section === "partners" && currentUser?.role === "partner") return ["description", "description_en", "website"];
  return [];
}

const labels = {
  name: "藝人／夥伴名稱", name_en: "英文名稱", bio: "簡介", bio_en: "英文簡介",
  focus: "演出特色", description: "介紹", description_en: "英文介紹",
  website: "官方網站（HTTPS）", title: "活動名稱", title_en: "英文活動名稱",
  event_date: "活動日期", location: "地點", location_en: "英文地點",
  map_url: "地圖連結（HTTPS）",
};
const statusLabels = {
  draft: "草稿", submitted: "待審核", approved: "審核通過", rejected: "退回修正",
  published: "已發布", archived: "已封存",
};

function actionButtons(item, section, container) {
  const role = currentUser?.role;
  const owner = String(item.owner_user_id) === String(currentUser?.id);
  const externalOwner = (section === "artists" && role === "artist") || (section === "partners" && role === "partner");
  const canSubmit = ["super_admin", "content_admin", "editor"].includes(role) || (externalOwner && owner);
  const canReview = ["super_admin", "content_admin", "reviewer"].includes(role);
  const canPublish = ["super_admin", "content_admin"].includes(role);
  const actions = [];
  if (["draft", "rejected"].includes(item.status) && canSubmit) actions.push(["submit", "送交審核"]);
  if (item.status === "submitted" && canReview) actions.push(["approve", "核准"], ["reject", "退回修正"]);
  if (item.status === "approved" && canPublish) actions.push(["publish", "發布"]);
  if (item.status === "published" && canPublish) actions.push(["archive", "封存"]);
  for (const [action, label] of actions) {
    const button = node("button", "workflow-action", label);
    button.type = "button";
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const response = await fetch(`/api/${section}/${item.id}/workflow`, {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ action }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || `流程操作失敗（${response.status}）`);
        await load(section);
      } catch (error) {
        notice.textContent = error.message;
        button.disabled = false;
      }
    });
    container.append(button);
  }
}

function openEditor(item, card, section) {
  const fields = editableFields(section);
  const form = node("form", "edit-form");
  for (const field of fields) {
    const label = node("label", "field");
    label.append(node("span", "", labels[field] || field));
    const control = field === "website" || field === "map_url" ? node("input") : node("textarea");
    control.name = field;
    control.value = item[field] || "";
    if (field === "website" || field === "map_url") {
      control.type = "url";
      control.placeholder = "https://";
    } else {
      control.rows = ["bio", "bio_en", "description", "description_en"].includes(field) ? 4 : 2;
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
        method: "PATCH", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error === "record_locked_for_editing" ? "此資料已送審或發布，不能直接修改。" : result.error || `儲存失敗（${response.status}）`);
      await load(section);
    } catch (error) {
      notice.textContent = error.message;
      save.disabled = false;
      save.textContent = "重試儲存";
    }
  });
  card.replaceChildren(form);
}

async function loadAudit(item, section, card) {
  let panel = card.querySelector(".audit-panel");
  if (panel) {
    panel.remove();
    return;
  }
  panel = node("div", "audit-panel", "載入操作紀錄中…");
  card.append(panel);
  try {
    const query = new URLSearchParams({ collection: section, record_id: String(item.id) });
    const response = await fetch(`/api/audit?${query}`, { credentials: "same-origin", headers: { accept: "application/json" } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `讀取失敗（${response.status}）`);
    panel.replaceChildren(node("h3", "", "操作紀錄"));
    if (!data.items.length) {
      panel.append(node("p", "", "尚無流程紀錄。"));
      return;
    }
    for (const entry of data.items) {
      const line = node("p", "audit-entry");
      const actionLabels = { submit: "送交審核", approve: "核准", reject: "退回修正", publish: "發布", archive: "封存" };
      line.textContent = `${entry.created_at} · ${entry.actor_email} · ${actionLabels[entry.action] || entry.action}（${statusLabels[entry.from_status] || entry.from_status} → ${statusLabels[entry.to_status] || entry.to_status}）${entry.note ? " · " + entry.note : ""}`;
      panel.append(line);
    }
  } catch (error) {
    panel.textContent = `操作紀錄讀取失敗：${error.message}`;
  }
}

function renderRecord(item, section) {
  const config = sections[section];
  const card = node("article", "record");
  const details = node("div");
  details.append(node("h2", "", item[config.name]));
  details.append(node("p", "", item[config.subtitle]));
  const meta = node("div", "record-meta");
  meta.append(node("span", "status", statusLabels[item.status] || "未知狀態"));
  const fields = editableFields(section);
  if (fields.length && ["draft", "rejected"].includes(item.status)) {
    const edit = node("button", "edit", "編輯");
    edit.type = "button";
    edit.addEventListener("click", () => openEditor(item, card, section));
    meta.append(edit);
  }
  actionButtons(item, section, meta);
  if (["super_admin", "content_admin", "reviewer"].includes(currentUser?.role)) {
    const audit = node("button", "audit-toggle", "操作紀錄");
    audit.type = "button";
    audit.addEventListener("click", () => loadAudit(item, section, card));
    meta.append(audit);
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
  document.querySelectorAll("[data-section]").forEach((button) => button.classList.toggle("active", button.dataset.section === section));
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

document.querySelectorAll("[data-section]").forEach((button) => button.addEventListener("click", () => load(button.dataset.section)));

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
