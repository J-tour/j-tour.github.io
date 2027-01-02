import { test, expect } from "@playwright/test";

const content = {
  version: 2,
  artists: [{ id: 1, slug: "qa-artist", name: "QA Artist", name_en: "", bio: "", bio_en: "", focus: "", label: "", accent: "" }],
  events: [{ id: 2, slug: "qa-event", title: "QA Event", title_en: "", event_date: "2099-01-02", event_time: "19:00", location: "Hsinchu", location_en: "", map_url: "https://maps.example.test/", description: "", description_en: "" }],
  partners: [{ id: 3, slug: "qa-partner", name: "QA Partner", name_en: "", description: "Partner", description_en: "", website: "https://partner.example.test/" }],
  pages: [],
};

async function mockReadOnlyCmsApi(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/api/me") return route.fulfill({ json: { id: 1, email: "qa@example.test", role: "super_admin" } });
    if (path === "/api/public/content" || path === "/api/preview/content") return route.fulfill({ json: content });
    if (path === "/api/admin/users" || path === "/api/admin/user-audit" || path === "/api/artists" || path === "/api/events" || path === "/api/partners" || path === "/api/pages") {
      return route.fulfill({ json: { items: [] } });
    }
    return route.fulfill({ status: 404, json: { error: "not_found" } });
  });
}

test("admin navigation links connect to QA and storefront preview", async ({ page }) => {
  await mockReadOnlyCmsApi(page);
  await page.goto("/");
  await expect(page.locator(".brand")).toContainText("J-TOUR");
  await expect(page.locator('a[href="/site/"]')).toHaveAttribute("target", "_blank");
  await expect(page.locator('a[href="/qa/"]')).toBeVisible();
  await page.goto("/site/");
  await expect(page.locator("#navlinks a[href='./about/']")).toBeVisible();
  await expect(page.locator("#navlinks a[href='./events/']")).toBeVisible();
  await expect(page.locator("#navlinks a[href='./booking/']")).toBeVisible();
});

test("all storefront routes and same-origin links resolve without broken local assets", async ({ page, request }) => {
  await mockReadOnlyCmsApi(page);
  const broken = [];
  for (const path of ["/site/", "/site/about/", "/site/events/", "/site/booking/"]) {
    const response = await request.get(path);
    expect(response.ok(), path + " should return 2xx").toBeTruthy();
    const html = await response.text();
    const hrefs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
    for (const href of hrefs) {
      if (!href || href.startsWith("#") || /^(https?:|mailto:|tel:|data:)/i.test(href)) continue;
      const target = new URL(href, "http://127.0.0.1:4173" + path);
      if (target.origin !== "http://127.0.0.1:4173") continue;
      const result = await request.get(target.pathname + target.search);
      if (!result.ok()) broken.push(path + " -> " + href + " (" + result.status() + ")");
    }
  }
  expect(broken).toEqual([]);
});

test("authenticated QA page reports API, page and link checks without performing writes", async ({ page }) => {
  await mockReadOnlyCmsApi(page);
  const mutations = [];
  page.on("request", (request) => {
    if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method())) mutations.push(request.method() + " " + request.url());
  });
  await page.goto("/qa/");
  await expect(page.locator("#qa-identity")).toContainText("super_admin");
  await expect(page.locator("#qa-summary")).toContainText("全部檢查通過", { timeout: 15000 });
  await expect(page.locator("#fail-count")).toHaveText("0");
  expect(mutations).toEqual([]);
  await expect(page.locator("#api-results")).toContainText("公開前台資料 API");
  await expect(page.locator("#page-results")).toContainText("前台邀演頁");
  await page.locator("#run-tests").click();
  await expect(page.locator("#qa-summary")).toContainText("全部檢查通過", { timeout: 15000 });
});
