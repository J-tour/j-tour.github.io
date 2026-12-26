import { test, expect } from "@playwright/test";

const previewContent = {
  version: 2,
  artists: [{
    slug: "preview-artist", name: "Preview Artist", bio: "藝人資料來自 CMS",
    bio_en: "Artist profile from CMS", label: "PREVIEW",
  }],
  events: [{
    slug: "preview-event", title: "Preview Event", title_en: "CMS Event",
    event_date: "2099-01-02", event_time: "19:30", location: "Hsinchu",
    map_url: "https://maps.example.test/preview",
  }],
  partners: [{
    slug: "preview-partner", name: "Preview Partner",
    description: "合作夥伴資料來自 CMS", website: "https://partner.example.test/",
  }],
  pages: [
    {
      id: 1, slug: "home", title: "首頁", title_en: "Home",
      blocks: [{
        position: 0, block_type: "text", heading_zh: "", heading_en: "",
        heading_level: 2, alignment: "left", text_zh: "首頁內容來自 CMS",
        text_en: "Homepage content from CMS", dynamic_type: "",
      }],
    },
    {
      id: 2, slug: "about", title: "關於我們", title_en: "About",
      blocks: [
        {
          position: 0, block_type: "section_heading", heading_zh: "關於測試",
          heading_en: "About test", heading_level: 2, alignment: "left",
          text_zh: "", text_en: "", dynamic_type: "",
        },
        {
          position: 1, block_type: "text", heading_zh: "", heading_en: "",
          heading_level: 2, alignment: "left", text_zh: "頁面區塊來自 CMS",
          text_en: "Page blocks from CMS", dynamic_type: "",
        },
      ],
    },
    {
      id: 3, slug: "events", title: "活動", title_en: "Events",
      blocks: [{
        position: 0, block_type: "dynamic", heading_zh: "", heading_en: "",
        heading_level: 2, alignment: "left", text_zh: "", text_en: "",
        dynamic_type: "events_upcoming",
      }],
    },
    {
      id: 4, slug: "booking", title: "邀演", title_en: "Booking",
      blocks: [
        {
          position: 0, block_type: "text", heading_zh: "", heading_en: "",
          heading_level: 2, alignment: "left", text_zh: "邀演內容來自 CMS",
          text_en: "Booking content from CMS", dynamic_type: "",
        },
        {
          position: 1, block_type: "dynamic", heading_zh: "", heading_en: "",
          heading_level: 2, alignment: "left", text_zh: "", text_en: "",
          dynamic_type: "booking_contact",
        },
      ],
    },
  ],
};

test("CMS storefront preview renders API artists, events, partners and typed page blocks", async ({ page }) => {
  await page.route("**/api/preview/content", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(previewContent),
  }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/site/");

  await expect(page.locator(".member")).toContainText("Preview Artist");
  await expect(page.locator(".member")).toContainText("藝人資料來自 CMS");
  await expect(page.locator(".event")).toContainText("Preview Event");
  await expect(page.locator(".partner")).toContainText("Preview Partner");
  await expect(page.locator(".partner-caption")).toContainText("合作夥伴資料來自 CMS");
  await expect(page.locator(".partner a")).toHaveAttribute("href", "https://partner.example.test/");
  await expect(page.locator(".about-copy")).toContainText("頁面區塊來自 CMS");
  await expect(page.locator(".booking .cms-booking-content")).toContainText("邀演內容來自 CMS");
  await expect(page.locator(".booking-fallback")).toBeHidden();
});
