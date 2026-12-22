# J-TOUR 官方品牌網站

J-TOUR 是以街頭藝人為核心的品牌網站。本專案以原生 HTML、CSS 與 JavaScript 建置，內容聚焦品牌介紹、街頭藝人、活動消息及合作聯絡。

目前網站採多頁式架構，包含首頁、品牌介紹、街頭藝人、活動消息、街頭藝人指南及合作聯絡。藝人名錄、活動消息、正式聯絡方式、團隊介紹與服務細節，仍待品牌方提供正式資料後發布；不會使用虛構的藝人、活動或聯絡資訊填補。

## 網站與網域

- 正式主要網址：https://www.j-tour.org/
- j-tour.org：永久轉址至 www.j-tour.org
- j-tour.band：永久轉址至 www.j-tour.org
- 部署平台：Vercel（靜態網站與內建 CDN）
- 網域註冊商：Namecheap
- GitHub Actions：只負責 PR／main 的檢查、測試與建置；不再部署 GitHub Pages，避免多套部署流程覆蓋網站。
- public/ 是網站原始檔；npm run build 將其複製到 dist/，Vercel 部署 dist/。

正式網域 DNS 尚須依 Namecheap 現有紀錄驗收；未經核對，不應更動 Nameservers 或刪除既有 DNS 記錄。

## 開發方式

需求：Node.js 22、Python 3（僅本機預覽需要）。

    npm run dev
    npm run check
    npm test
    npm run build

- npm run dev：在 http://localhost:4173 啟動本機預覽。
- npm run check：檢查 JavaScript 語法。
- npm test：執行 Node.js 內建測試。
- npm run build：重新產生 dist/。

目前沒有第三方 npm 執行期依賴。

## 專案結構

- public/index.html：品牌首頁、SEO metadata 與主要內容。\n- public/about/：品牌理念與團隊介紹。\n- public/artists/：街頭藝人名錄（待正式藝人資料與授權）。\n- public/events/：活動消息與公告。\n- public/guide/：街頭藝人展演申請、場地與各縣市官方資源整理。\n- public/contact/：演出邀約、活動合作與一般聯絡。
- public/styles.css：桌面／行動版樣式、鍵盤焦點與減少動態效果支援。
- public/site.js：導覽選單與頁面互動。
- public/assets/：品牌識別與社群分享素材。
- public/robots.txt、public/sitemap.xml：搜尋引擎索引設定。
- public/404.html：品牌錯誤頁。
- tests/：前台安全、結構、資源與既有整合模組測試。
- vercel.json：靜態網站路由與安全回應標頭。
- .github/workflows/static.yml：CI 品質檢查，不負責正式部署。

舊 Shopify 商城模組目前不會由新版首頁載入；在確認是否完全退役前，保留既有測試與程式碼作為歷史實作，不應重新接回正式網站。

## 品牌內容上線前置

以下項目需要品牌方提供或確認：

1. 正式 Logo、品牌識別規範、主視覺及可公開使用的照片。
2. 品牌故事、團隊介紹、品牌定位與對外服務範圍。
3. 街頭藝人名錄：藝名、表演類型、簡介、照片、社群連結及公開授權。
4. 活動消息：活動名稱、日期、地點、主辦單位、報名或售票方式。
5. 合作聯絡：正式電子郵件、社群帳號、合作流程及回覆時間。
6. 是否要提供街頭藝人申請、場地、法規等外部資源；如要提供，需逐一核對官方來源、有效性及更新日期。

任何涉及個人資料、肖像或作品的內容，發布前都應取得適當授權。活動、服務、合作夥伴及聯絡資訊以品牌方確認的正式資料為準。

## 品質與上線流程

1. 在功能分支建立變更，透過 Pull Request 合併至 main。
2. GitHub Actions 必須通過 JavaScript 檢查、測試、建置及輸出檔案驗證。
3. Vercel Preview 必須完成桌面／手機版、導覽、404、SEO、安全標頭與網域轉址驗收。
4. 品牌內容與素材完成確認後，才進行正式上線。
5. 正式部署後檢查 HTTPS、canonical、301／308 轉址、robots、sitemap 及主要頁面。
6. DNS 變更前先備份 Namecheap 現有記錄；Cloudflare 目前不是上線必要條件，先使用 Vercel CDN。

## 安全原則

- 靜態網站不蒐集付款資料、帳號密碼或顧客個資。
- 不把私密 API token、管理員憑證或 DNS 憑證提交到 Git。
- Preview 部署維持 Vercel 團隊登入保護；正式網域才對公眾開放。
- Vercel 部署使用 HTTPS 與安全回應標頭。
- GitHub Actions 不再部署 GitHub Pages，正式環境只保留單一部署來源。
