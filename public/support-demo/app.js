const $ = (selector) => document.querySelector(selector);
const state = { role: "supporter", currency: "TWD", basket: [], credentials: [
  { id: 1, name: "新竹市街頭藝人證", authority: "新竹市文化局", expiry: daysFromNow(12), status: "已核發", note: "示範：12 天後到期" },
  { id: 2, name: "臺北市街頭藝人證", authority: "臺北市文化局", expiry: daysFromNow(45), status: "已核發", note: "示範：45 天後到期" },
  { id: 3, name: "苗栗縣街頭藝人證", authority: "苗栗縣政府", expiry: daysFromNow(-8), status: "已核發", note: "示範：已逾期 8 天" }
] };
const tierData = {
  open: { name: "自由支持", amount: 500 },
  artist: { name: "指定藝人支持", amount: 1000 },
  pack: { name: "限定紀念包", amount: 1500 }
};
const rates = { TWD: 1, JPY: 4.65, USD: 0.031, EUR: 0.029, KRW: 42.2, HKD: 0.242 };
const currencyNames = { TWD: "NT$", JPY: "¥", USD: "$", EUR: "€", KRW: "₩", HKD: "HK$" };
function daysFromNow(days) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
function dayDiff(date) {
  const [year, month, day] = String(date).split("-").map(Number);
  if (!year || !month || !day) return Number.NaN;
  const expiry = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((expiry - today) / 86400000);
}
function formatMoney(twd) { const value = Math.round(twd * rates[state.currency]); return currencyNames[state.currency] + value.toLocaleString("en-US"); }
function toast(message) { const el=$("#toast"); el.textContent=message; el.classList.add("show"); window.setTimeout(()=>el.classList.remove("show"),2200); }
function renderBasket() {
  $("#basket-count").textContent = state.basket.length;
  $("#basket-items").innerHTML = state.basket.length ? state.basket.map((item,index)=>`<div class="basket-item"><span>${item.name}</span><span>${formatMoney(item.amount)} <button type="button" data-remove="${index}" aria-label="移除 ${item.name}">移除</button></span></div>`).join("") : '<p class="empty-state">目前還沒有選擇方案。<br>從左側挑選一份支持開始。</p>';
  $("#basket-total").textContent = formatMoney(state.basket.reduce((sum,item)=>sum+item.amount,0));
  $("#checkout-button").disabled = state.basket.length===0;
  document.querySelectorAll("[data-price]").forEach(el=>el.textContent=formatMoney(Number(el.dataset.price)));
}
function reminderFor(credential) {
  const days=dayDiff(credential.expiry);
  if (credential.status!=="已核發") return { label:credential.status, tone:"yellow", days };
  if (days<0) return { label:`逾期 ${Math.abs(days)} 天`, tone:"red", days };
  if (days<=7) return { label:`7 天內到期`, tone:"red", days };
  if (days<=14) return { label:`14 天內到期`, tone:"red", days };
  if (days<=30) return { label:`30 天內到期`, tone:"yellow", days };
  if (days<=60) return { label:`60 天內到期`, tone:"yellow", days };
  if (days<=90) return { label:`90 天內到期`, tone:"yellow", days };
  return { label:"有效", tone:"green", days };
}
function renderCredentials() {
  $("#credential-list").innerHTML=state.credentials.map(c=>{const r=reminderFor(c);return `<div class="credential-row"><div><b>${escapeHTML(c.name)}</b><small>${escapeHTML(c.authority||"未填寫核發機關")}・有效期限 ${c.expiry}</small></div><span class="status ${r.tone}">${r.label}</span></div>`}).join("");
  $("#admin-credentials").innerHTML=state.credentials.map(c=>{const r=reminderFor(c);return `<div class="admin-row"><span class="initial">證</span><div><b>${escapeHTML(c.name)}</b><small>林小舞・${c.expiry}</small></div><span class="status ${r.tone}">${r.label}</span></div>`}).join("");
  $("#admin-expiring").textContent=state.credentials.filter(c=>reminderFor(c).tone!=="green").length;
}
function escapeHTML(value) { return String(value).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
const permissions = {
 supporter: { sections:["support"], copy:"支持者僅能瀏覽支持方案及管理自己的支持清單。" },
 artist: { sections:["artist"], copy:"藝人可查看及更新自己的個人資料與憑證；不能查看其他藝人或財務資料。" },
 operations: { sections:["artist","admin"], copy:"營運人員可檢視藝人憑證、處理提醒及履約工作；不可執行財務撥款。" },
 finance: { sections:["admin"], copy:"財務管理員可查看支持交易、退款與待分配帳務；不應任意讀取完整憑證文件。" },
 super: { sections:["support","artist","admin"], copy:"最高管理員可檢視所有示範模組與權限設定。正式系統仍須採最小權限及完整稽核紀錄。" }
};
function setRole(role) {
  state.role=role; const allowed=permissions[role].sections;
  document.querySelectorAll("[data-section]").forEach(section=>{section.hidden=!allowed.includes(section.dataset.section);});
  document.querySelectorAll("[data-nav]").forEach(link=>{link.hidden=!allowed.includes(link.dataset.nav);});
  document.querySelectorAll("[data-access]").forEach(el=>{el.hidden=!el.dataset.access.split(" ").includes(role);});
  $("#permission-copy").textContent=permissions[role].copy;
  const first=allowed[0]; if(first) location.hash=first;
  toast("已切換測試身分");
}
document.addEventListener("click",event=>{
  const add=event.target.closest(".add-tier");
  if(add){const tier=tierData[add.dataset.id];if(tier){state.basket.push({...tier});renderBasket();toast("已加入支持清單");}}
  const remove=event.target.closest("[data-remove]");
  if(remove){state.basket.splice(Number(remove.dataset.remove),1);renderBasket();}
});
$("#currency-select").addEventListener("change",event=>{state.currency=event.target.value;renderBasket();});
$("#checkout-button").addEventListener("click",()=>{$("#checkout-result").textContent="示範流程完成：此步驟沒有建立訂單或進行付款。";toast("模擬確認完成，未收款");});
$("#role-select").addEventListener("change",event=>setRole(event.target.value));
$("#add-credential").addEventListener("click",()=>{$("#credential-form").hidden=false;$("#credential-form-title").textContent="新增憑證";$("#credential-form").scrollIntoView({behavior:"smooth",block:"center"});});
$("#close-credential").addEventListener("click",()=>$("#credential-form").hidden=true);
$("#edit-profile").addEventListener("click",()=>toast("個人資料編輯流程列入下一版原型"));
$("#credential-form").addEventListener("submit",event=>{
  event.preventDefault();
  const credential={id:Date.now(),name:$("#cred-name").value.trim(),authority:$("#cred-authority").value.trim(),expiry:$("#cred-expiry").value,status:$("#cred-status").value,note:$("#cred-note").value.trim()};
  if(!credential.name||!credential.expiry)return;
  state.credentials.push(credential);renderCredentials();event.target.reset();event.target.hidden=true;$("#credential-feedback").textContent="示範憑證已儲存於本頁記憶體。";toast("已新增示範憑證");
});
$("#role-select").value="supporter";
renderBasket();renderCredentials();setRole("supporter");
