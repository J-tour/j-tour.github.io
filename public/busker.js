const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const safeExternalUrl=value=>{try{const url=new URL(value);return url.protocol==="https:"?url.href:"#";}catch{return "#";}};
const members=[
{name:"Dipsy",label:"DIPSY",initial:"D",bio:"絕世美聲，擅長透過溫暖的聲線感動人心，傳遞正念，療癒群眾。",en:"A breathtaking voice. His warm tone moves hearts, spreads positivity and heals the crowd."},
{name:"家齊",label:"家齊",initial:"齊",bio:"頂尖的撥弦樂器演奏家，彈指之間通透的音色行雲流水。",en:"A top-notch string player. Clear, flowing tones glide from his fingertips."},
{name:"Sean",label:"SEAN",initial:"S",bio:"彈唱俏皮地遊走在嘻哈與抒情樂間，總能在模進中帶來弦外之音。",en:"Playful vocals and guitar wandering between hip-hop and ballads, always finding the notes between the lines."},
{name:"昊昊",label:"昊昊",initial:"昊",bio:"浪漫知性的全方位音樂人，縝密地計算下個音符的降落點。",en:"A romantic, thoughtful all-round musician who carefully works out where the next note will land."},
{name:"Kian",label:"KIAN",initial:"K",bio:"真摯的吟遊詩人，訴說著都會、城市、田野間市井小民大大小小的故事。",en:"A sincere troubadour, telling the big and small stories of everyday people in the city and the countryside."},
{name:"忻妍",label:"忻妍",initial:"妍",bio:"清新脫俗的鄰家女生，撥弦、鍵盤、唱作俱佳，與原聲樂器最合拍。",en:"The fresh girl next door. Strings, keys, singing and songwriting, and most at home with acoustic instruments."}
];
const events=[
{date:"03.08",year:"2025",title:"【愛的發聲練習 Ⅰ】",en:"Voice of Love Practice I",time:"15:00–17:00",place:"新竹市東門圓環地下入口處",map:"https://www.google.com/maps/search/?api=1&query=%E6%96%B0%E7%AB%B9%E5%B8%82%E6%9D%B1%E9%96%80%E5%9C%93%E7%92%B0"},
{date:"06.07",year:"2025",title:"【愛的發聲練習 Ⅱ】",en:"Voice of Love Practice II",time:"14:00–16:00",place:"桃園市中壢區大時鐘廣場",map:"https://www.google.com/maps/search/?api=1&query=%E4%B8%AD%E5%A3%A2%E5%A4%A7%E6%99%82%E9%90%98%E5%BB%A3%E5%A0%B4"},
{date:"09.06",year:"2025",title:"彩虹地景音樂會",en:"",time:"18:00–20:00",place:"新竹東門城地下道階梯",map:"https://maps.app.goo.gl/zVjwByPwd1fX9mLi8"},
{date:"09.18",year:"2026",title:"新竹彩虹文化祭前導活動",en:"Straight Outta Hsinchu LGBTQ+ Festival Prelude Event",time:"18:00–20:00",place:"新竹市東門圓環內廣場（迎曦門）",map:"https://maps.app.goo.gl/zVjwByPwd1fX9mLi8"}
];
events.sort((a,b)=>Number(b.year+b.date.replace(".",""))-Number(a.year+a.date.replace(".","")));
const memberRoot=document.querySelector(".member-grid");
memberRoot.innerHTML=members.map(m=>`<article class="member"><div class="portrait" aria-label="${escapeHtml(m.name)} 肖像圖片待補">${escapeHtml(m.initial)}</div><span class="label">${escapeHtml(m.label)}</span><h3>${escapeHtml(m.name)}</h3><p>${escapeHtml(m.bio)}</p><p class="en">${escapeHtml(m.en)}</p><div class="missing-note">原始肖像附件待補</div></article>`).join("");
document.querySelector(".events-grid").innerHTML=events.map(e=>`<article class="event"><div class="event-date">${escapeHtml(e.date)}<small>${escapeHtml(e.year)}</small></div><div><h3>${escapeHtml(e.title)}</h3>${e.en?`<p>${escapeHtml(e.en)}</p>`:""}<p>${escapeHtml(e.time)}　·　${escapeHtml(e.place)}</p><a href="${escapeHtml(safeExternalUrl(e.map))}" target="_blank" rel="noopener noreferrer">查看地圖 ↗</a></div></article>`).join("");
const menu=document.querySelector("#menu");
menu.addEventListener("click",()=>{const nav=document.querySelector("#navlinks");const open=nav.classList.toggle("open");menu.setAttribute("aria-expanded",String(open));});
document.querySelectorAll("#navlinks a").forEach(a=>a.addEventListener("click",()=>{document.querySelector("#navlinks").classList.remove("open");menu.setAttribute("aria-expanded","false");}));
document.querySelector("#year").textContent=new Date().getFullYear();
