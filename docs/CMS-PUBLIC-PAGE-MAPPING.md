# CMS 公開頁面與現有單頁網站對照

> 狀態：第一版對照規格；只適用於公開 API v2 的已發布頁面。草稿、退回及待審核頁面不會進入公開 Renderer。

> **更新（多頁版）**：前台現在有四個路由：`/`、`/about/`、`/events/`、`/booking/`，每個 CMS 頁面只填入自己的路由（`busker.js` 的 `applyCmsPage`）。
> - `home` 第一段文字填入首頁標語（`.tagline`），不再填入 `.hero .lead`。
> - `about` 發布後取代 `/about/` 的 `.about-copy`，並隱藏 `.cms-replaced` 區塊以免內容重複。
> - `events` 的日曆、即將演出與過去演出由活動資料直接產生，不使用頁面 blocks。
> - `booking` 發布後取代 `/booking/` 的 `.booking-fallback`；IG 聯絡區塊固定顯示。
>
> 下方為單頁版的原始規格，與上述不同處以本段為準。

## 原則

1. J-TOUR 現行網站是單頁式首頁，不是四個獨立路由。CMS 的 `home/about/events/booking` 是內容來源分組，不代表建立四個 URL。
2. CMS 頁面只有在 API v2 回傳且通過 schema 驗證時才覆蓋相對應的前台區域；未設定 API、請求失敗或 fallback 無 pages 時，保留現行靜態版面。
3. 所有文字以 DOM `textContent` 寫入，不解析或插入原始 HTML；外部地圖只允許 HTTPS 且不得帶帳密。
4. 未完成對照的區塊明確略過，不自行猜測圖片、聯絡資料或元件用途。

## 對照表

| WordPress page | CMS block | 現有網站位置 | Renderer 行為 |
|---|---|---|---|
| home | 第一個非空 text block | `.hero .lead` | 更新首頁導言；其餘首頁版位仍由現有單頁區段承接 |
| home | `events_recent` | `#events .events-grid` | 僅在 events 頁未提供分組時，顯示最近四筆活動 |
| home | `calendar_compact` | 無 | 暫不渲染；避免在沒有日曆元件時產生錯誤 UI |
| home | section headings / other text | 現有 `#about/#members/#events/#partners` | 作為內容盤點資料，不重複插入既有標題或文案 |
| about | section_heading / text | `#about .about-copy` | CMS 頁存在時以安全 DOM 區塊取代舊文案；中英文字保留換行 |
| about | `members` | `#members .member-grid` | 藝人資料仍由既有 artists renderer 載入，不重複建立第二份藝人清單 |
| events | `events_upcoming` / `events_past` | `#events .events-grid` | 依台灣日期分組顯示活動；每組標題由 Renderer 建立 |
| events | `calendar` | 無 | 暫不渲染；需先設計可及性與手機版日曆互動 |
| booking | section_heading / text | `#booking .cms-booking-content` | 建立服務、編制與流程內容；CMS 有內容時隱藏舊版靜態 fallback |
| booking | `booking_contact` | 同上 | 只顯示「聯絡方式待確認」；不猜測或公開未核實信箱 |

## WordPress Elementor page dry-run（來源盤點）

- `home`：13 個 typed blocks（6 text、5 headings、2 dynamic）；略過 3 個 image/gallery widgets，以及 1 個空白 `jtour-block`。
- `about`：16 個 typed blocks（9 text、6 headings、1 dynamic）；略過 2 個 image/gallery widgets。
- `events`：6 個 typed blocks（3 headings、3 dynamic）；無額外略過元件。
- `booking`：33 個 typed blocks（17 text、15 headings、1 dynamic）；略過 1 個 image/gallery widget。
- 合計 68 個候選 blocks；所有頁面均低於 40 blocks 上限，雙語結構盤點未發現不匹配。
- `sample-page` 不在固定頁面 allowlist，維持略過。此結果是 dry-run 候選資料，不是已匯入或已發布內容。

## 明確排除

- 首頁未具型別的 `jtour-block`：等待原始元件定義及人工確認。
- 圖片、輪播、圖庫：未完成二進位檔盤點、授權、替代文字及排序核驗。
- Elementor 原始 HTML/JSON：不進入公開前端；匯入檢查器只輸出純文字與區塊結構報告。
- Text Editor 內的 H1/H2 轉為 H2、H3–H6 轉為 H3；原始標題層級由 `heading_level` 欄位保存，後台可編輯，Renderer 依層級輸出語意標題。
- `sample-page`：不在固定 slug 白名單。
- `calendar` / `calendar_compact`：日曆 UI 尚未實作。
- booking contact 真實聯絡資訊：必須由管理團隊確認後才可發布。

## 發布與 fallback

- API URL meta 保持空白，直到另行核准部署。
- 靜態 fallback `content-fallback.v2.json` 目前 `pages: []`，因此現行首頁完全維持原有文案及版面。
- Renderer 不改變 API 權限；公開 API 仍只回傳已發布內容。
- 本規格不授權匯入 WordPress 頁面、不執行 D1 migration、不建立 Cloudflare 資源，也不改動 production DNS/deployment。
