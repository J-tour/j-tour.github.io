import { test, expect } from "@playwright/test";

test("editor record edit round-trips through PATCH and a fresh collection read", async ({ page }) => {
  let artist = {
    id: 41, name: "測試藝人", name_en: "Test Artist", bio: "舊簡介",
    bio_en: "Old bio", focus: "", status: "draft", owner_user_id: 2,
  };
  const calls = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ method: request.method(), path: url.pathname, body: request.postDataJSON?.() });
    if (url.pathname === "/api/me" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: 2, email: "editor@example.test", role: "editor" }) });
    }
    if (url.pathname === "/api/artists" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [artist] }) });
    }
    if (url.pathname === "/api/artists/41" && request.method() === "PATCH") {
      artist = { ...artist, ...request.postDataJSON() };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ item: artist }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });

  await page.goto("/");
  const record = page.locator(".record").filter({ hasText: "測試藝人" });
  await expect(record).toContainText("舊簡介");
  await record.getByRole("button", { name: "編輯" }).click();
  await page.locator('textarea[name="bio"]').fill("更新後簡介");
  await page.locator(".edit-form").getByRole("button", { name: "儲存變更" }).click();

  await expect(page.locator(".record").filter({ hasText: "測試藝人" })).toContainText("更新後簡介");
  expect(calls.some((call) => call.method === "PATCH" && call.path === "/api/artists/41" && call.body.bio === "更新後簡介")).toBe(true);
  expect(calls.filter((call) => call.method === "GET" && call.path === "/api/artists").length).toBeGreaterThanOrEqual(2);
});

test("editor page typed-block edit round-trips through PATCH and a fresh page read", async ({ page }) => {
  let pageRecord = {
    id: 1, slug: "home", title: "首頁", title_en: "Home", status: "draft",
    blocks: [{
      position: 0, block_type: "text", heading_zh: "", heading_en: "",
      heading_level: 2, alignment: "left", text_zh: "原始首頁文字",
      text_en: "Original homepage text", dynamic_type: "",
    }],
  };
  const calls = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    calls.push({ method: request.method(), path: url.pathname, body: request.postDataJSON?.() });
    if (url.pathname === "/api/me" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: 2, email: "editor@example.test", role: "editor" }) });
    }
    if (url.pathname === "/api/artists" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    }
    if (url.pathname === "/api/pages" && request.method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [pageRecord] }) });
    }
    if (url.pathname === "/api/pages/home" && request.method() === "PATCH") {
      const update = request.postDataJSON();
      pageRecord = { ...pageRecord, ...update };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ page: pageRecord }) });
    }
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found" }) });
  });

  await page.goto("/");
  await page.locator("#pages-nav").click();
  const pageCard = page.locator(".page-record").filter({ hasText: "首頁" });
  await pageCard.getByRole("button", { name: "編輯頁面" }).click();
  await page.locator(".page-editor > label input").first().fill("首頁更新");
  await page.locator(".page-block textarea").first().fill("更新後的 typed block");
  await page.locator(".page-editor").getByRole("button", { name: "儲存頁面" }).click();

  await expect(page.locator(".page-record").filter({ hasText: "首頁更新" })).toBeVisible();
  expect(calls.some((call) => call.method === "PATCH" && call.path === "/api/pages/home" && call.body.blocks[0].text_zh === "更新後的 typed block")).toBe(true);
  await page.locator(".page-record").filter({ hasText: "首頁更新" }).getByRole("button", { name: "編輯頁面" }).click();
  await expect(page.locator(".page-editor > label input").first()).toHaveValue("首頁更新");
  await expect(page.locator(".page-block textarea").first()).toHaveValue("更新後的 typed block");
  expect(calls.filter((call) => call.method === "GET" && call.path === "/api/pages").length).toBeGreaterThanOrEqual(2);
});
