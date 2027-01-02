import { test, expect } from "@playwright/test";

const routes = ["/site/", "/site/about/", "/site/events/", "/site/booking/"];

for (const route of routes) {
  test(`source-theme assets load on ${route}`, async ({ page }) => {
    const failedLocalAssets = [];
    const fontRequests = new Set();

    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.origin !== "http://127.0.0.1:4173") return;
      if (/\.(?:css|js|jpe?g|png|webp|woff2)(?:\?|$)/i.test(url.pathname) && response.status() >= 400) {
        failedLocalAssets.push(`${response.status()} ${url.pathname}`);
      }
      if (url.pathname.endsWith(".woff2")) fontRequests.add(url.pathname);
    });

    await page.goto(route, { waitUntil: "networkidle" });

    const images = await page.locator("img").evaluateAll(async (elements) => {
      await Promise.all(elements.map(async (image) => {
        image.loading = "eager";
        try { await image.decode(); } catch { /* reported below */ }
      }));
      return elements
        .filter((image) => Boolean(image.getAttribute("src")?.trim()))
        .map((image) => ({
          src: image.getAttribute("src"),
          loaded: image.complete && image.naturalWidth > 0,
        }));
    });

    expect(images.length, `${route} should contain page imagery`).toBeGreaterThan(0);
    expect(images.filter((image) => !image.loaded), JSON.stringify(images)).toEqual([]);

    const fontState = await page.evaluate(async () => {
      await document.fonts.ready;
      return {
        genWanMin: document.fonts.check('16px "GenWanMin TW"'),
        marcellus: document.fonts.check('16px "Marcellus"'),
      };
    });
    expect(fontState.genWanMin, "GenWanMin should be available").toBeTruthy();
    expect(fontState.marcellus, "Marcellus should be available").toBeTruthy();
    expect([...fontRequests].some((path) => path.includes("GenWanMin2TW-"))).toBeTruthy();
    expect([...fontRequests].some((path) => path.endsWith("/Marcellus.woff2"))).toBeTruthy();
    expect(failedLocalAssets).toEqual([]);
  });
}

test("mobile storefront keeps navigation usable without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/site/", { waitUntil: "networkidle" });

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.body).toBeLessThanOrEqual(dimensions.viewport + 1);

  const menu = page.locator("#menu");
  await expect(menu).toBeVisible();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#navlinks")).toBeVisible();
});
