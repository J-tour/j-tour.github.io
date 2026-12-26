import { test, expect } from "@playwright/test";

const users = [
  { id: 1, email: "admin@example.test", role: "super_admin", active: 1, created_at: "2026-12-26" },
  { id: 2, email: "editor@example.test", role: "editor", active: 1, created_at: "2026-12-26" },
];
const userAudit = [{
  action: "provision", subject_email: "editor@example.test", to_role: "editor",
  actor_email: "admin@example.test", created_at: "2026-12-26T10:00:00Z",
}];

async function mockApi(page, role = "super_admin") {
  const me = { id: role === "super_admin" ? 1 : 2, email: role === "super_admin" ? users[0].email : users[1].email, role };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let body = {};
    let status = 200;
    if (url.pathname === "/api/me") body = me;
    else if (url.pathname === "/api/artists") body = { items: [
      { id: 10, name: "Preview Artist", bio: "測試資料", status: "draft", owner_user_id: 2 },
      { id: 11, name: "Submitted Artist", bio: "待審核", status: "submitted", owner_user_id: 2 },
    ] };
    else if (url.pathname === "/api/admin/users") body = { items: users };
    else if (url.pathname === "/api/admin/user-audit") body = { items: userAudit };
    else if (url.pathname === "/api/audit") body = { items: [{
      action: "submit", from_status: "draft", to_status: "submitted",
      actor_email: "artist@example.test", created_at: "2026-12-26T09:00:00Z", note: "",
    }] };
    else { status = 404; body = { error: "not_found" }; }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
}

test("Super Admin can inspect roles, self-protection and user audit without changing accounts", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator("#identity")).toContainText("最高管理員");
  await expect(page.locator("#users-nav")).toBeVisible();
  await page.locator("#users-nav").click();
  await expect(page.locator("#heading")).toHaveText("使用者管理");
  for (const label of ["最高管理員", "內容管理員", "編輯者", "審核者", "藝人", "合作夥伴"]) {
    await expect(page.locator(".user-create-form select option")).toContainText(label);
  }
  const selfRow = page.locator(".user-row").filter({ hasText: "admin@example.test" });
  await expect(selfRow.locator("select")).toBeDisabled();
  await expect(selfRow.locator('input[type="checkbox"]')).toBeDisabled();
  await expect(selfRow.getByRole("button", { name: "儲存" })).toBeDisabled();
  await expect(page.locator(".user-audit-entry")).toContainText("editor@example.test");
  await expect(page.locator(".user-audit-entry")).toContainText("建立為「編輯者」");
});

test("Editor can submit drafts but cannot review, publish, view user administration or audit", async ({ page }) => {
  await mockApi(page, "editor");
  await page.goto("/");
  await expect(page.locator("#users-nav")).toBeHidden();
  const draft = page.locator(".record").filter({ hasText: "Preview Artist" });
  await expect(draft.getByRole("button", { name: "編輯" })).toBeVisible();
  await expect(draft.getByRole("button", { name: "送交審核" })).toBeVisible();
  const submitted = page.locator(".record").filter({ hasText: "Submitted Artist" });
  await expect(submitted.getByRole("button", { name: "編輯" })).toHaveCount(0);
  await expect(submitted.getByRole("button", { name: "核准" })).toHaveCount(0);
  await expect(submitted.getByRole("button", { name: "退回修正" })).toHaveCount(0);
  await expect(submitted.getByRole("button", { name: "操作紀錄" })).toHaveCount(0);
});

test("Reviewer can inspect audit and review submitted records but cannot edit or publish", async ({ page }) => {
  await mockApi(page, "reviewer");
  await page.goto("/");
  const draft = page.locator(".record").filter({ hasText: "Preview Artist" });
  await expect(draft.getByRole("button", { name: "編輯" })).toHaveCount(0);
  const submitted = page.locator(".record").filter({ hasText: "Submitted Artist" });
  await expect(submitted.getByRole("button", { name: "核准" })).toBeVisible();
  await expect(submitted.getByRole("button", { name: "退回修正" })).toBeVisible();
  await expect(submitted.getByRole("button", { name: "發布" })).toHaveCount(0);
  await submitted.getByRole("button", { name: "操作紀錄" }).click();
  await expect(submitted.locator(".audit-panel")).toContainText("草稿 → 待審核");
});
