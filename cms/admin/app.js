const roleLabels = {
  super_admin: "最高管理員", content_admin: "內容管理員", editor: "編輯者",
  reviewer: "審核者", artist: "藝人", partner: "合作夥伴",
};
const manageableRoles = ["content_admin", "editor", "reviewer", "artist", "partner"];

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
    if (section === "events") return ["title", "title_en", "event_date", "event_time", "location", "location_en", "map_url", "description", "description_en"];
  }
  if (section === "artists" && currentUser?.role === "artist") return ["bio", "bio_en", "focus"];
  if (section === "partners" && currentUser?.role === "partner") return ["description", "description_en", "website"];
  return [];
}

const labels = {
  name: "藝人／夥伴名稱", name_en: "英文名稱", bio: "簡介", bio_en: "英文簡介",
  focus: "演出特色", description: "介紹", description_en: "英文介紹",
  website: "官方網站（HTTPS）", title: "活動名稱", title_en: "英文活動名稱",
  event_date: "活動日期", event_time: "活動時間", location: "地點", location_en: "英文地點",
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
  document.querySelector("#pages-nav")?.classList.remove("active");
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


const pageDynamicOptions = [
  ["members", "藝人成員"], ["calendar", "完整行事曆"], ["events_upcoming", "即將演出"],
  ["events_past", "過去演出"], ["booking_contact", "邀演聯絡"], ["events_recent", "近期活動"],
  ["calendar_compact", "精簡行事曆"],
];
function pageInput(labelText, value, multiline = false) {
  const label = node("label", "field");
  label.append(node("span", "", labelText));
  const control = multiline ? node("textarea") : node("input");
  control.value = value || "";
  if (multiline) control.rows = 3;
  label.append(control);
  return { label, control };
}
function pageSelect(options, selected) {
  const select = node("select");
  for (const pair of options) {
    const option = node("option", "", pair[1]);
    option.value = pair[0];
    option.selected = pair[0] === selected;
    select.append(option);
  }
  return select;
}
function renderPageEditor(page, card) {
  let blocks = (page.blocks || []).map((block) => ({ ...block }));
  const form = node("form", "edit-form page-editor");
  const title = pageInput("頁面標題", page.title);
  const titleEn = pageInput("英文標題", page.title_en);
  form.append(title.label, titleEn.label, node("h3", "", "頁面區塊"));
  const blockList = node("div", "page-block-list");
  form.append(blockList);
  function renderBlocks() {
    blockList.replaceChildren();
    blocks.forEach((block, index) => {
      const panel = node("section", "page-block");
      const top = node("div", "page-block-top");
      top.append(node("strong", "", "區塊 " + (index + 1)));
      const controls = node("div", "page-block-controls");
      for (const pair of [["上移", -1], ["下移", 1]]) {
        const move = node("button", "cancel", pair[0]);
        move.type = "button";
        move.disabled = index + pair[1] < 0 || index + pair[1] >= blocks.length;
        move.addEventListener("click", () => {
          [blocks[index], blocks[index + pair[1]]] = [blocks[index + pair[1]], blocks[index]];
          renderBlocks();
        });
        controls.append(move);
      }
      const remove = node("button", "cancel", "移除");
      remove.type = "button";
      remove.addEventListener("click", () => { blocks.splice(index, 1); renderBlocks(); });
      controls.append(remove);
      top.append(controls);
      panel.append(top);
      const type = pageSelect([["section_heading", "段落標題"], ["text", "文字內容"], ["dynamic", "動態內容"]], block.block_type);
      type.addEventListener("change", () => {
        blocks[index] = { block_type: type.value, heading_zh: "", heading_en: "", heading_level: 2, alignment: "left", text_zh: "", text_en: "", dynamic_type: type.value === "dynamic" ? "members" : "" };
        renderBlocks();
      });
      const typeLabel = node("label", "field");
      typeLabel.append(node("span", "", "區塊類型"), type);
      panel.append(typeLabel);
      if (block.block_type === "section_heading") {
        const zh = pageInput("中文標題", block.heading_zh);
        const en = pageInput("英文標題", block.heading_en);
        const level = pageSelect([["2", "H2（主要段落）"], ["3", "H3（次要段落）"]], String(block.heading_level || 2));
        level.addEventListener("change", () => { block.heading_level = Number(level.value); });
        const align = pageSelect([["left", "靠左"], ["center", "置中"], ["right", "靠右"]], block.alignment || "left");
        zh.control.addEventListener("input", () => { block.heading_zh = zh.control.value; });
        en.control.addEventListener("input", () => { block.heading_en = en.control.value; });
        align.addEventListener("change", () => { block.alignment = align.value; });
        const alignLabel = node("label", "field");
        alignLabel.append(node("span", "", "對齊方式"), align);
        const levelLabel = node("label", "field");
        levelLabel.append(node("span", "", "標題層級"), level);
        panel.append(zh.label, en.label, levelLabel, alignLabel);
      } else if (block.block_type === "text") {
        const zh = pageInput("中文文字（純文字）", block.text_zh, true);
        const en = pageInput("英文文字（純文字）", block.text_en, true);
        zh.control.addEventListener("input", () => { block.text_zh = zh.control.value; });
        en.control.addEventListener("input", () => { block.text_en = en.control.value; });
        panel.append(zh.label, en.label);
      } else {
        const dynamic = pageSelect(pageDynamicOptions, block.dynamic_type);
        dynamic.addEventListener("change", () => { block.dynamic_type = dynamic.value; });
        const dynamicLabel = node("label", "field");
        dynamicLabel.append(node("span", "", "動態內容來源"), dynamic);
        panel.append(dynamicLabel);
      }
      blockList.append(panel);
    });
  }
  renderBlocks();
  const addButtons = node("div", "form-actions");
  for (const pair of [["section_heading", "新增標題"], ["text", "新增文字"], ["dynamic", "新增動態區塊"]]) {
    const button = node("button", "cancel", pair[1]);
    button.type = "button";
    button.addEventListener("click", () => {
      blocks.push({ block_type: pair[0], heading_zh: "", heading_en: "", heading_level: 2, alignment: "left", text_zh: "", text_en: "", dynamic_type: pair[0] === "dynamic" ? "members" : "" });
      renderBlocks();
    });
    addButtons.append(button);
  }
  form.append(addButtons);
  const actions = node("div", "form-actions");
  const save = node("button", "save", "儲存頁面");
  save.type = "submit";
  const cancel = node("button", "cancel", "取消");
  cancel.type = "button";
  cancel.addEventListener("click", () => loadPages());
  actions.append(save, cancel);
  form.append(actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      await apiJson("/api/pages/" + page.slug, {
        method: "PATCH",
        body: JSON.stringify({ title: title.control.value, title_en: titleEn.control.value, blocks }),
      });
      await loadPages();
    } catch (error) {
      notice.textContent = error.message;
      save.disabled = false;
    }
  });
  card.replaceChildren(form);
}
async function loadPageAudit(page, card) {
  const panel = node("div", "audit-panel", "載入操作紀錄中…");
  card.append(panel);
  try {
    const data = await apiJson("/api/pages/" + page.slug + "/audit");
    panel.replaceChildren(node("h3", "", "頁面操作紀錄"));
    if (!data.items.length) panel.append(node("p", "", "尚無流程紀錄。"));
    for (const entry of data.items) panel.append(node("p", "audit-entry",
      entry.created_at + " · " + entry.actor_email + " · " + entry.action + "（" +
      (statusLabels[entry.from_status] || entry.from_status) + " → " +
      (statusLabels[entry.to_status] || entry.to_status) + "）" + (entry.note ? " · " + entry.note : "")));
  } catch (error) { panel.textContent = "操作紀錄讀取失敗：" + error.message; }
}
async function loadPages() {
  current = "pages";
  heading.textContent = "網站頁面";
  notice.textContent = "載入頁面中…";
  records.replaceChildren();
  document.querySelectorAll("[data-section]").forEach((button) => button.classList.remove("active"));
  document.querySelector("#pages-nav")?.classList.add("active");
  try {
    const data = await apiJson("/api/pages");
    notice.textContent = "共 " + data.items.length + " 個頁面";
    for (const page of data.items) {
      const card = node("article", "record page-record");
      card.append(node("h2", "", page.title), node("p", "user-meta", page.slug + " · " + (page.title_en || "")));
      const meta = node("div", "record-meta");
      meta.append(node("span", "status", statusLabels[page.status] || page.status));
      const role = currentUser?.role;
      if (["super_admin", "content_admin", "editor"].includes(role) && ["draft", "rejected"].includes(page.status)) {
        const edit = node("button", "edit", "編輯頁面");
        edit.type = "button";
        edit.addEventListener("click", () => renderPageEditor(page, card));
        meta.append(edit);
      }
      const actions = [];
      if (["draft", "rejected"].includes(page.status) && ["super_admin", "content_admin", "editor"].includes(role)) actions.push(["submit", "送交審核"]);
      if (page.status === "submitted" && ["super_admin", "content_admin", "reviewer"].includes(role)) actions.push(["approve", "核准"], ["reject", "退回修正"]);
      if (page.status === "approved" && ["super_admin", "content_admin"].includes(role)) actions.push(["publish", "發布"]);
      if (page.status === "published" && ["super_admin", "content_admin"].includes(role)) actions.push(["archive", "封存"]);
      for (const pair of actions) {
        const button = node("button", "workflow-action", pair[1]);
        button.type = "button";
        button.addEventListener("click", async () => {
          button.disabled = true;
          try {
            await apiJson("/api/pages/" + page.slug + "/workflow", { method: "POST", body: JSON.stringify({ action: pair[0] }) });
            await loadPages();
          } catch (error) { notice.textContent = error.message; button.disabled = false; }
        });
        meta.append(button);
      }
      if (["super_admin", "content_admin", "reviewer"].includes(role)) {
        const audit = node("button", "audit-toggle", "操作紀錄");
        audit.type = "button";
        audit.addEventListener("click", () => loadPageAudit(page, card));
        meta.append(audit);
      }
      meta.append(node("span", "user-meta", (page.blocks || []).length + " 個內容區塊"));
      card.append(meta);
      records.append(card);
    }
    if (!data.items.length) records.append(node("p", "empty", "尚無固定頁面紀錄。"));
  } catch (error) { notice.textContent = error.message; }
}
document.querySelectorAll("[data-section]").forEach((button) => button.addEventListener("click", () => load(button.dataset.section)));
document.querySelector("#pages-nav")?.addEventListener("click", loadPages);

try {
  const response = await fetch("/api/me", { credentials: "same-origin" });
  if (!response.ok) throw new Error("登入未完成或帳號尚未啟用。");
  currentUser = await response.json();
  identity.textContent = `${currentUser.email} · ${roleLabels[currentUser.role] || currentUser.role}`;
  const adminNav = document.querySelector("#users-nav");
  if (adminNav) adminNav.hidden = currentUser.role !== "super_admin";
  const adminLabel = document.querySelector("#admin-menu-label");
  if (adminLabel) adminLabel.hidden = currentUser.role !== "super_admin";
  const pagesNav = document.querySelector("#pages-nav");
  if (pagesNav) pagesNav.hidden = !["super_admin", "content_admin", "editor", "reviewer"].includes(currentUser.role);
  await load();
} catch (error) {
  identity.textContent = "尚未登入";
  notice.textContent = error.message;
}



async function apiJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { accept: "application/json", ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `操作失敗（${response.status}）`);
  return data;
}

function roleSelect(selected, disabled = false) {
  const select = node("select", "role-select");
  const availableRoles = selected === "super_admin" ? ["super_admin", ...manageableRoles] : manageableRoles;
  for (const role of availableRoles) {
    const option = node("option", "", roleLabels[role]);
    option.value = role;
    option.selected = role === selected;
    select.append(option);
  }
  select.disabled = disabled;
  return select;
}

async function loadUsers() {
  current = "users";
  heading.textContent = "使用者管理";
  notice.textContent = "載入使用者與稽核紀錄中…";
  records.replaceChildren();
  document.querySelectorAll("[data-section]").forEach((button) => button.classList.remove("active"));
  document.querySelector("#users-nav")?.classList.add("active");
  try {
    const [userData, auditData] = await Promise.all([
      apiJson("/api/admin/users"),
      apiJson("/api/admin/user-audit"),
    ]);
    notice.textContent = `共 ${userData.items.length} 個帳號 · 顯示最近 ${auditData.items.length} 筆管理紀錄`;

    const createPanel = node("section", "admin-panel");
    createPanel.append(node("h2", "", "新增使用者"));
    const form = node("form", "user-create-form");
    const emailLabel = node("label", "field");
    emailLabel.append(node("span", "", "電子郵件"));
    const email = node("input");
    email.type = "email";
    email.name = "email";
    email.required = true;
    email.maxLength = 254;
    email.autocomplete = "off";
    email.placeholder = "name@example.com";
    emailLabel.append(email);
    const roleLabel = node("label", "field");
    roleLabel.append(node("span", "", "初始角色"));
    const role = roleSelect("artist");
    role.name = "role";
    roleLabel.append(role);
    const submit = node("button", "save", "建立帳號");
    submit.type = "submit";
    form.append(emailLabel, roleLabel, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      submit.disabled = true;
      try {
        await apiJson("/api/admin/users", { method: "POST", body: JSON.stringify({ email: email.value.trim(), role: role.value }) });
        await loadUsers();
      } catch (error) {
        notice.textContent = error.message;
        submit.disabled = false;
      }
    });
    createPanel.append(form, node("p", "help-text", "帳號須先由 Cloudflare Access 授權；此處只建立 CMS 角色，不會寄送邀請或建立登入憑證。"));
    records.append(createPanel);

    const userPanel = node("section", "admin-panel");
    userPanel.append(node("h2", "", "現有帳號"));
    if (!userData.items.length) userPanel.append(node("p", "empty", "尚無已建立的帳號。"));
    for (const user of userData.items) {
      const row = node("article", "user-row");
      const identityBlock = node("div", "user-identity");
      identityBlock.append(node("strong", "", user.email));
      identityBlock.append(node("span", "user-meta", `#${user.id} · 建立於 ${user.created_at}`));
      const controls = node("div", "user-controls");
      const isSelf = Number(user.id) === Number(currentUser.id);
      const select = roleSelect(user.role, isSelf);
      const activeLabel = node("label", "active-control");
      const active = node("input");
      active.type = "checkbox";
      active.checked = user.active === 1;
      active.disabled = isSelf;
      activeLabel.append(active, node("span", "", active.checked ? "啟用" : "已停用"));
      active.addEventListener("change", () => { activeLabel.lastChild.textContent = active.checked ? "啟用" : "已停用"; });
      const save = node("button", "save", "儲存");
      save.type = "button";
      save.disabled = isSelf;
      save.addEventListener("click", async () => {
        save.disabled = true;
        try {
          await apiJson(`/api/admin/users/${user.id}`, {
            method: "PATCH",
            body: JSON.stringify({ role: select.value, active: active.checked }),
          });
          await loadUsers();
        } catch (error) {
          notice.textContent = error.message;
          save.disabled = false;
        }
      });
      controls.append(select, activeLabel, save);
      if (isSelf) controls.append(node("span", "help-text", "目前登入帳號不可自行修改"));
      row.append(identityBlock, controls);
      userPanel.append(row);
    }
    records.append(userPanel);

    const auditPanel = node("section", "admin-panel");
    auditPanel.append(node("h2", "", "使用者管理稽核紀錄"));
    if (!auditData.items.length) auditPanel.append(node("p", "empty", "尚無管理紀錄。"));
    const actionNames = { provision: "建立帳號", update: "修改帳號" };
    for (const entry of auditData.items) {
      const line = node("div", "user-audit-entry");
      const detail = entry.action === "provision"
        ? `建立為「${roleLabels[entry.to_role] || entry.to_role}」`
        : `角色 ${roleLabels[entry.from_role] || entry.from_role} → ${roleLabels[entry.to_role] || entry.to_role}；狀態 ${entry.from_active ? "啟用" : "停用"} → ${entry.to_active ? "啟用" : "停用"}`;
      line.append(node("strong", "", `${actionNames[entry.action] || entry.action} · ${entry.subject_email}`));
      line.append(node("span", "user-meta", `${entry.created_at} · 操作者 ${entry.actor_email} · ${detail}`));
      auditPanel.append(line);
    }
    records.append(auditPanel);
  } catch (error) {
    notice.textContent = error.message;
    records.append(node("p", "empty", "無法載入使用者管理資料。"));
  }
}

document.querySelector("#users-nav")?.addEventListener("click", loadUsers);
