const $ = (selector) => document.querySelector(selector);
const groups = { api: $("#api-results"), pages: $("#page-results"), links: $("#link-results"), external: $("#external-results") };
let counts = { pass: 0, fail: 0, skip: 0 };
function add(group, status, title, detail = "") {
  counts[status]++;
  const row = document.createElement("article"); row.className = "qa-result " + status;
  const badge = document.createElement("span"); badge.className = "status"; badge.textContent = status === "pass" ? "PASS" : status === "fail" ? "FAIL" : "SKIP";
  const body = document.createElement("div"); const strong = document.createElement("strong"); strong.textContent = title; body.append(strong);
  if (detail) { const small = document.createElement("small"); small.textContent = detail; body.append(small); }
  row.append(badge, body); groups[group].append(row);
  $("#pass-count").textContent = counts.pass; $("#fail-count").textContent = counts.fail; $("#skip-count").textContent = counts.skip;
}
async function getJson(path) {
  const response = await fetch(path, { credentials: "same-origin", headers: { accept: "application/json" }, cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}
function safeExternal(value) {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
}
async function checkApi(path, label, options = {}) {
  try {
    const { response, data } = await getJson(path);
    if (response.ok) { add("api", "pass", label, path + " · HTTP " + response.status); return data; }
    if (options.optional && [403,404].includes(response.status)) { add("api", "skip", label, path + " · 依目前角色不開放（HTTP " + response.status + "）"); return null; }
    add("api", "fail", label, path + " · HTTP " + response.status + (data.error ? " · " + data.error : "")); return null;
  } catch (error) { add("api", "fail", label, path + " · " + error.message); return null; }
}
async function checkPage(path, label) {
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) { add("pages", "fail", label, path + " · HTTP " + response.status); return null; }
    const html = await response.text(); const doc = new DOMParser().parseFromString(html, "text/html");
    if (!doc.querySelector("main") && !doc.querySelector("#main")) { add("pages", "fail", label, "頁面缺少主要內容區域"); return null; }
    add("pages", "pass", label, path + " · HTTP " + response.status);
    return { doc, url: new URL(path, location.origin) };
  } catch (error) { add("pages", "fail", label, path + " · " + error.message); return null; }
}
async function checkLink(link, baseUrl, pageLabel) {
  const raw = link.getAttribute("href") || "";
  if (!raw || raw.startsWith("#") || /^(mailto:|tel:|javascript:)/i.test(raw)) {
    if (/^javascript:/i.test(raw)) add("links", "fail", pageLabel + " 存在 javascript: 連結", raw);
    return;
  }
  let url;
  try { url = new URL(raw, baseUrl); } catch { add("links", "fail", pageLabel + " 無效連結", raw); return; }
  if (url.origin !== location.origin) {
    if (!safeExternal(url.href)) add("external", "fail", pageLabel + " 不安全的外部連結", url.href);
    else add("external", "pass", pageLabel + " HTTPS 外部連結格式", url.href);
    return;
  }
  try {
    const response = await fetch(url.href, { method: "GET", credentials: "same-origin", redirect: "follow", cache: "no-store" });
    if (response.ok) add("links", "pass", pageLabel + " 內部連結", url.pathname + url.search + " · HTTP " + response.status);
    else add("links", "fail", pageLabel + " 內部連結失效", url.pathname + " · HTTP " + response.status);
  } catch (error) { add("links", "fail", pageLabel + " 內部連結無法讀取", url.pathname + " · " + error.message); }
}
async function run() {
  $("#run-tests").disabled = true;
  Object.values(groups).forEach((group) => group.replaceChildren());
  counts = { pass: 0, fail: 0, skip: 0 };
  ["pass-count","fail-count","skip-count"].forEach((id) => $("#" + id).textContent = "0");
  $("#qa-summary").textContent = "測試執行中…";
  const me = await checkApi("/api/me", "Cloudflare Access 身分與 CMS 角色");
  if (me) $("#qa-identity").textContent = (me.email || "已登入") + " · " + (me.role || "role unknown");
  await checkApi("/api/public/content", "公開前台資料 API（只讀）");
  await checkApi("/api/preview/content", "CMS 預覽資料 API", { optional: true });
  for (const [path,label] of [["/api/artists","藝人資料 API"],["/api/events","活動資料 API"],["/api/partners","合作夥伴 API"],["/api/pages","頁面與區塊 API"]]) await checkApi(path,label,{optional:path==="/api/pages"});
  if (me?.role === "super_admin") {
    await checkApi("/api/admin/users","管理員使用者 API");
    await checkApi("/api/admin/user-audit","管理員稽核 API");
  } else add("api","skip","管理員專屬 API","目前角色不是 super_admin，不執行此項。");
  const pagePaths = [["/","CMS 後台首頁"],["/site/","公開前台首頁"],["/site/about/","前台關於我們"],["/site/events/","前台活動行事曆"],["/site/booking/","前台邀演頁"]];
  const docs = [];
  for (const [path,label] of pagePaths) { const result = await checkPage(path,label); if (result) docs.push({ ...result,label }); }
  for (const item of docs) {
    const anchors = [...item.doc.querySelectorAll("a[href]")];
    const resources = [...item.doc.querySelectorAll('script[src],link[rel="stylesheet"][href],img[src]')];
    for (const link of anchors) await checkLink(link,item.url,item.label);
    for (const resource of resources) {
      const raw = resource.getAttribute("src") || resource.getAttribute("href");
      if (!raw) continue;
      const url = new URL(raw,item.url);
      if (url.origin !== location.origin) { if (!safeExternal(url.href)) add("links","fail",item.label + " 不安全的資源網址",url.href); continue; }
      try { const response = await fetch(url.href,{method:"GET",credentials:"same-origin",cache:"no-store"}); if (response.ok) add("links","pass",item.label + " 靜態資源",url.pathname+" · HTTP "+response.status); else add("links","fail",item.label+" 靜態資源失效",url.pathname+" · HTTP "+response.status); }
      catch(error) { add("links","fail",item.label+" 靜態資源無法讀取",url.pathname+" · "+error.message); }
    }
  }
  const publicData = await getJson("/api/public/content").then(x=>x.response.ok?x.data:null).catch(()=>null);
  if (publicData) {
    for (const record of [...(publicData.partners||[]),...(publicData.events||[])]) {
      const candidates = [record.website,record.map_url].filter(Boolean);
      for (const url of candidates) add("external",safeExternal(url)?"pass":"fail",(record.name||record.title||record.slug)+" 外部資料連結",url);
    }
  }
  $("#qa-summary").textContent = counts.fail ? "有 " + counts.fail + " 項失敗，請修正後重測。" : counts.skip ? "沒有失敗；另有 " + counts.skip + " 項受角色或環境限制而略過。" : "全部檢查通過。";
  $("#run-tests").disabled = false;
}
$("#run-tests").addEventListener("click",run);
run();